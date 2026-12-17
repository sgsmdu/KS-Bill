import { RolePermissions } from '../types/directory';
import {
  AddonId,
  DerivedAddOnStatus,
  StoreAddOnHistoryEntry,
  StoreAddOnRecord,
  StoreRecord,
} from '../types/platform';
import {
  addDaysToDateStr,
  addYearsToDateStr,
  computeDaysLeft,
  isLicenceUsableForNewBills,
  toIsoDateOnly,
} from './licenceLogic';
import { generateUuid } from './money';

export type AddOnDurationPreset = '+30d' | '+1y' | 'custom';

export function deriveAddOnStatus(
  endDate: string,
  referenceDate: Date | string = new Date(),
): DerivedAddOnStatus {
  const daysLeft = computeDaysLeft(endDate, referenceDate);
  if (daysLeft === null) return 'Active';
  if (daysLeft < 0) return 'Expired';
  if (daysLeft <= 7) return 'Expiring';
  return 'Active';
}

export function computeAddOnEndDate(
  startDate: string,
  preset: AddOnDurationPreset,
  customEndDate?: string,
): string {
  if (preset === '+30d') {
    return addDaysToDateStr(startDate, 30);
  }
  if (preset === '+1y') {
    return addYearsToDateStr(startDate, 1);
  }
  const trimmed = (customEndDate || '').trim();
  if (!trimmed) {
    throw new Error('Custom end date is required.');
  }
  if (trimmed < startDate) {
    throw new Error('End date cannot be earlier than start date.');
  }
  return trimmed;
}

export function computeAddOnRenewalBaseDate(
  currentEndDate: string | null | undefined,
  referenceDate: Date | string = new Date(),
): string {
  const today =
    typeof referenceDate === 'string'
      ? referenceDate
      : toIsoDateOnly(referenceDate);
  if (!currentEndDate) return today;
  const daysLeft = computeDaysLeft(currentEndDate, referenceDate);
  // Active (including expiring today or future): extend from current endDate; else from today
  if (daysLeft !== null && daysLeft >= 0) {
    return currentEndDate;
  }
  return today;
}

export function buildDefaultStoreAddOns(
  enabledAddons: AddonId[],
  startDate: string,
  endDate: string,
  changedBy: string,
): StoreAddOnRecord[] {
  const nowIso = new Date().toISOString();
  return enabledAddons.map((addOnId) => ({
    addOnId,
    amountInr: 0,
    startDate,
    endDate,
    status: deriveAddOnStatus(endDate, startDate),
    history: [
      {
        id: generateUuid(),
        addOnId,
        action: 'enabled',
        amountInr: 0,
        startDate,
        endDate,
        changedBy,
        changedAt: nowIso,
        note: 'Initial store configuration',
      },
    ],
  }));
}

export function syncStoreAddOnStatuses(
  addOns: StoreAddOnRecord[],
  referenceDate: Date | string = new Date(),
): StoreAddOnRecord[] {
  return addOns.map((a) => ({
    ...a,
    status: deriveAddOnStatus(a.endDate, referenceDate),
  }));
}

export interface EnableOrRenewAddOnInput {
  addOnId: AddonId;
  amountInr: number;
  startDate: string;
  preset: AddOnDurationPreset;
  customEndDate?: string;
  changedBy: string;
  note?: string;
  referenceDate?: Date | string;
}

/**
 * Enables or renews a per-store add-on, writes a history entry, and enforces the
 * "Partner + Money Flow" bundle rule:
 * - Enabling/renewing `partner_money_flow` auto-enables `money_flow` and raises
 *   `money_flow`'s endDate to at least `partner_money_flow`'s endDate.
 */
export function enableOrRenewStoreAddOn(
  store: StoreRecord,
  input: EnableOrRenewAddOnInput,
): {
  nextStore: StoreRecord;
  historyEntry: StoreAddOnHistoryEntry;
  bundledHistoryEntry?: StoreAddOnHistoryEntry;
} {
  if (!Number.isFinite(input.amountInr) || input.amountInr < 0) {
    throw new Error('Add-on amount must be 0 or greater.');
  }

  const refDate = input.referenceDate ?? new Date();
  const amount = Math.round(input.amountInr);
  const existing = store.addOns.find((a) => a.addOnId === input.addOnId);
  const isRenew = Boolean(existing);

  const effectiveStart = isRenew
    ? computeAddOnRenewalBaseDate(existing!.endDate, refDate)
    : input.startDate;
  const endDate = computeAddOnEndDate(effectiveStart, input.preset, input.customEndDate);

  const nowIso = new Date().toISOString();
  const historyEntry: StoreAddOnHistoryEntry = {
    id: generateUuid(),
    addOnId: input.addOnId,
    action: isRenew ? 'renewed' : 'enabled',
    amountInr: amount,
    startDate: isRenew ? input.startDate : effectiveStart,
    endDate,
    changedBy: input.changedBy,
    changedAt: nowIso,
    note: input.note,
  };

  let nextAddOns = [...store.addOns];
  const updatedRecord: StoreAddOnRecord = {
    addOnId: input.addOnId,
    amountInr: amount,
    startDate: existing ? existing.startDate : input.startDate,
    endDate,
    status: deriveAddOnStatus(endDate, refDate),
    history: [historyEntry, ...(existing?.history ?? [])],
  };

  if (existing) {
    nextAddOns = nextAddOns.map((a) =>
      a.addOnId === input.addOnId ? updatedRecord : a,
    );
  } else {
    nextAddOns.push(updatedRecord);
  }

  let bundledHistoryEntry: StoreAddOnHistoryEntry | undefined;

  // Bundle rule: Partner + Money Flow includes Money Flow and guarantees Money Flow endDate >= Partner endDate
  if (input.addOnId === 'partner_money_flow') {
    const existingMf = nextAddOns.find((a) => a.addOnId === 'money_flow');
    const targetMfEnd =
      existingMf && existingMf.endDate >= endDate ? existingMf.endDate : endDate;
    const mfStart = existingMf ? existingMf.startDate : input.startDate;
    if (!existingMf || existingMf.endDate < endDate) {
      bundledHistoryEntry = {
        id: generateUuid(),
        addOnId: 'money_flow',
        action: 'auto_bundled',
        amountInr: 0,
        startDate: mfStart,
        endDate: targetMfEnd,
        changedBy: input.changedBy,
        changedAt: nowIso,
        note: 'Included automatically via Partner + Money Flow bundle',
      };
      const nextMf: StoreAddOnRecord = {
        addOnId: 'money_flow',
        amountInr: existingMf?.amountInr ?? 0,
        startDate: mfStart,
        endDate: targetMfEnd,
        status: deriveAddOnStatus(targetMfEnd, refDate),
        history: [bundledHistoryEntry, ...(existingMf?.history ?? [])],
      };
      if (existingMf) {
        nextAddOns = nextAddOns.map((a) => (a.addOnId === 'money_flow' ? nextMf : a));
      } else {
        nextAddOns.push(nextMf);
      }
    }
  }

  const nextEnabledAddons = Array.from(
    new Set([
      ...store.enabledAddons,
      ...nextAddOns.map((a) => a.addOnId),
    ]),
  );

  return {
    nextStore: {
      ...store,
      addOns: syncStoreAddOnStatuses(nextAddOns, refDate),
      enabledAddons: nextEnabledAddons,
      updatedAt: toIsoDateOnly(new Date()),
    },
    historyEntry,
    bundledHistoryEntry,
  };
}

/**
 * Removes/disables a store add-on. Partner + Money Flow cannot stay active without Money Flow,
 * so disabling `money_flow` also disables `partner_money_flow`.
 */
export function disableStoreAddOn(store: StoreRecord, addOnId: AddonId): StoreRecord {
  const removeIds = new Set<AddonId>([addOnId]);
  if (addOnId === 'money_flow') {
    removeIds.add('partner_money_flow');
  }
  return {
    ...store,
    addOns: store.addOns.filter((a) => !removeIds.has(a.addOnId)),
    enabledAddons: store.enabledAddons.filter((id) => !removeIds.has(id)),
    updatedAt: toIsoDateOnly(new Date()),
  };
}

export interface AddOnAccessResult {
  enabled: boolean;
  writable: boolean;
  status: DerivedAddOnStatus | 'Disabled' | 'BaseLicenceExpired';
  reason?: string;
}

export function isStoreAddOnWritable(
  store: StoreRecord | null,
  addOnId: AddonId,
  referenceDate: Date | string = new Date(),
): AddOnAccessResult {
  if (!store) {
    return {
      enabled: false,
      writable: false,
      status: 'Disabled',
      reason: 'Store not found.',
    };
  }
  const hasRecord = store.addOns.find((a) => a.addOnId === addOnId);
  const enabled = Boolean(hasRecord) || store.enabledAddons.includes(addOnId);
  if (!enabled) {
    return {
      enabled: false,
      writable: false,
      status: 'Disabled',
      reason: `Add-on "${addOnId}" is not enabled for this store.`,
    };
  }

  // Partner cannot be active without Money Flow
  if (addOnId === 'partner_money_flow') {
    const mfAccess = isStoreAddOnWritable(store, 'money_flow', referenceDate);
    if (!mfAccess.enabled || mfAccess.status === 'Expired') {
      return {
        enabled: true,
        writable: false,
        status: 'Expired',
        reason: 'Partner + Money Flow requires an active Money Flow add-on.',
      };
    }
  }

  // If the base licence is expired/suspended, ALL add-ons block new entries (read-only)
  if (!isLicenceUsableForNewBills(store.licence, referenceDate)) {
    return {
      enabled: true,
      writable: false,
      status: 'BaseLicenceExpired',
      reason: 'Base licence expired or suspended — module is read-only (view/export only).',
    };
  }

  if (hasRecord) {
    const derived = deriveAddOnStatus(hasRecord.endDate, referenceDate);
    if (derived === 'Expired') {
      return {
        enabled: true,
        writable: false,
        status: 'Expired',
        reason: 'Add-on expired — module is read-only (existing data remains viewable and exportable).',
      };
    }
    return {
      enabled: true,
      writable: true,
      status: derived,
    };
  }

  return {
    enabled: true,
    writable: true,
    status: 'Active',
  };
}

export function getEffectiveModulePermissions(
  basePermissions: RolePermissions,
  store: StoreRecord | null,
  addOnId: AddonId,
  referenceDate: Date | string = new Date(),
): RolePermissions {
  const access = isStoreAddOnWritable(store, addOnId, referenceDate);
  if (access.writable) return basePermissions;
  return {
    ...basePermissions,
    canAdd: false,
    canEdit: false,
    canDeactivate: false,
    canChangeOpeningBalance: false,
    canChangeCreditLimit: false,
    canEditBankDetails: false,
    canLinkUnlink: false,
  };
}
