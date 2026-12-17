import {
  ComplimentaryReason,
  DerivedLicenceStatus,
  LicenceConfig,
  LicenceHistoryEntry,
  LicenceMode,
  PlatformRole,
  StoreRecord,
  StoreUser,
  TrialUsedRegistry,
} from '../types/platform';
import { generateUuid } from './money';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/[^\d]/g, '').slice(-10);
}

export function toIsoDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseIsoDateOnly(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return new Date(dateStr);
  }
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function addDaysToDateStr(startDate: string, days: number): string {
  const d = parseIsoDateOnly(startDate);
  d.setDate(d.getDate() + days);
  return toIsoDateOnly(d);
}

export function addMonthsToDateStr(startDate: string, months: number): string {
  const d = parseIsoDateOnly(startDate);
  const origDay = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < origDay) {
    d.setDate(0);
  }
  return toIsoDateOnly(d);
}

export function addYearsToDateStr(startDate: string, years: number): string {
  const d = parseIsoDateOnly(startDate);
  d.setFullYear(d.getFullYear() + years);
  return toIsoDateOnly(d);
}

export function computeDaysLeft(
  endDate: string | null,
  referenceDate: Date | string = new Date(),
): number | null {
  if (!endDate) return null;
  const end = parseIsoDateOnly(endDate);
  const ref =
    typeof referenceDate === 'string'
      ? parseIsoDateOnly(referenceDate)
      : new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  return Math.round((end.getTime() - ref.getTime()) / MS_PER_DAY);
}

export function deriveLicenceStatus(
  licence: LicenceConfig,
  referenceDate: Date | string = new Date(),
): DerivedLicenceStatus {
  if (licence.suspended) return 'Suspended';
  if (licence.noExpiry) return 'Active';

  const daysLeft = computeDaysLeft(licence.endDate, referenceDate);
  if (daysLeft === null) return 'Active';
  if (daysLeft < 0) return 'Expired';

  if (licence.mode === 'trial') {
    // 7-day trial: full 7 days remaining displays as Trial; <=6 days remaining shows Expiring warning
    // while still belonging to the active trial bucket.
    return daysLeft >= 7 ? 'Trial' : 'Expiring';
  }
  if (licence.mode === 'yearly') {
    return daysLeft <= 30 ? 'Expiring' : 'Active';
  }
  // monthly or complimentary with explicit expiry
  return daysLeft <= 7 ? 'Expiring' : 'Active';
}

export function isLicenceUsableForNewBills(
  licence: LicenceConfig,
  referenceDate: Date | string = new Date(),
): boolean {
  const status = deriveLicenceStatus(licence, referenceDate);
  return status !== 'Expired' && status !== 'Suspended';
}

export function isTrialAllowedForOwner(
  registry: TrialUsedRegistry,
  ownerEmail: string,
  ownerPhone: string,
): { allowed: boolean; reason?: string } {
  const normEmail = normalizeEmail(ownerEmail);
  const normPhone = normalizePhoneDigits(ownerPhone);
  if (normEmail && registry.emails.includes(normEmail)) {
    return {
      allowed: false,
      reason: `A free 7-day trial was already used for email ${normEmail}.`,
    };
  }
  if (normPhone && normPhone.length >= 8 && registry.phones.includes(normPhone)) {
    return {
      allowed: false,
      reason: `A free 7-day trial was already used for phone ${normPhone}.`,
    };
  }
  return { allowed: true };
}

export function recordTrialUsed(
  registry: TrialUsedRegistry,
  ownerEmail: string,
  ownerPhone: string,
): TrialUsedRegistry {
  const normEmail = normalizeEmail(ownerEmail);
  const normPhone = normalizePhoneDigits(ownerPhone);
  return {
    emails: normEmail && !registry.emails.includes(normEmail)
      ? [...registry.emails, normEmail]
      : registry.emails,
    phones: normPhone && normPhone.length >= 8 && !registry.phones.includes(normPhone)
      ? [...registry.phones, normPhone]
      : registry.phones,
  };
}

export interface CreateLicenceChangeInput {
  storeId: string;
  mode: LicenceMode;
  startDate: string;
  endDate?: string | null;
  noExpiry?: boolean;
  amountInr?: number | null;
  complimentaryReason?: ComplimentaryReason | string;
  paymentReference?: string;
  changedBy: string;
  note?: string;
}

export function buildLicenceAndHistoryEntry(input: CreateLicenceChangeInput): {
  nextFields: Omit<LicenceConfig, 'history'>;
  historyEntry: LicenceHistoryEntry;
} {
  let endDate: string | null = input.endDate ?? null;
  let noExpiry = Boolean(input.noExpiry);
  let amountInr = 0;

  if (input.mode === 'trial') {
    noExpiry = false;
    endDate = addDaysToDateStr(input.startDate, 7);
    amountInr = 0;
  } else if (input.mode === 'monthly') {
    noExpiry = false;
    if (
      input.amountInr === undefined ||
      input.amountInr === null ||
      !Number.isFinite(input.amountInr) ||
      input.amountInr < 0
    ) {
      throw new Error('Monthly licence requires Super Admin to enter a valid price (>= 0 INR).');
    }
    amountInr = Math.round(input.amountInr);
    endDate = input.endDate || addMonthsToDateStr(input.startDate, 1);
  } else if (input.mode === 'yearly') {
    noExpiry = false;
    const price =
      input.amountInr === undefined || input.amountInr === null ? 3000 : input.amountInr;
    if (!Number.isFinite(price) || price < 0) {
      throw new Error('Yearly licence price must be 0 INR or greater.');
    }
    amountInr = Math.round(price);
    endDate = input.endDate || addYearsToDateStr(input.startDate, 1);
  } else if (input.mode === 'complimentary') {
    const reason = (input.complimentaryReason || '').trim();
    if (!reason) {
      throw new Error('Complimentary licence requires a reason (demo / internal / partner).');
    }
    amountInr =
      input.amountInr !== undefined &&
      input.amountInr !== null &&
      Number.isFinite(input.amountInr) &&
      input.amountInr >= 0
        ? Math.round(input.amountInr)
        : 0;
    if (noExpiry) {
      endDate = null;
    } else if (!endDate) {
      throw new Error('Complimentary licence must set an end date or choose No Expiry.');
    }
  }

  const nowIso = new Date().toISOString();
  const historyEntry: LicenceHistoryEntry = {
    id: generateUuid(),
    storeId: input.storeId,
    mode: input.mode,
    startDate: input.startDate,
    endDate,
    noExpiry,
    amountInr,
    paymentReference:
      (input.paymentReference || '').trim() ||
      (input.mode === 'trial' ? 'FREE-TRIAL' : input.mode === 'complimentary' ? 'COMPLIMENTARY' : `PAY-${Date.now().toString().slice(-6)}`),
    changedBy: input.changedBy,
    changedAt: nowIso,
    note: input.note,
  };

  return {
    nextFields: {
      mode: input.mode,
      startDate: input.startDate,
      endDate,
      noExpiry,
      amountInr,
      suspended: false,
      complimentaryReason:
        input.mode === 'complimentary' ? (input.complimentaryReason || '').trim() : undefined,
    },
    historyEntry,
  };
}

export function applyLicenceChange(
  current: LicenceConfig,
  input: CreateLicenceChangeInput,
): LicenceConfig {
  const { nextFields, historyEntry } = buildLicenceAndHistoryEntry(input);
  return {
    ...nextFields,
    history: [historyEntry, ...current.history],
  };
}

export function getStoreUserSeatSummary(store: StoreRecord): {
  activeAdmins: number;
  activeCashiers: number;
  freeAdminUsed: boolean;
  freeCashierUsed: boolean;
  extraUsersUsed: number;
  extraUserLimit: number;
  hasExtraUserAddon: boolean;
} {
  const activeUsers = store.users.filter((u) => u.active);
  const activeAdmins = activeUsers.filter((u) => u.role === 'admin').length;
  const activeCashiers = activeUsers.filter((u) => u.role === 'cashier').length;
  const extraAdmins = Math.max(0, activeAdmins - 1);
  const extraCashiers = Math.max(0, activeCashiers - 1);
  return {
    activeAdmins,
    activeCashiers,
    freeAdminUsed: activeAdmins >= 1,
    freeCashierUsed: activeCashiers >= 1,
    extraUsersUsed: extraAdmins + extraCashiers,
    extraUserLimit: store.extraUserLimit,
    hasExtraUserAddon: store.enabledAddons.includes('extra_users'),
  };
}

export function canAssignStoreUser(
  store: StoreRecord,
  candidate: Pick<StoreUser, 'id' | 'role' | 'active'>,
): { allowed: boolean; isExtraAddon: boolean; reason?: string } {
  if (!candidate.active) {
    return { allowed: true, isExtraAddon: false };
  }
  const otherActive = store.users.filter((u) => u.active && u.id !== candidate.id);
  const adminCount = otherActive.filter((u) => u.role === 'admin').length + (candidate.role === 'admin' ? 1 : 0);
  const cashierCount = otherActive.filter((u) => u.role === 'cashier').length + (candidate.role === 'cashier' ? 1 : 0);

  const needsExtraSeat =
    (candidate.role === 'admin' && adminCount > 1) ||
    (candidate.role === 'cashier' && cashierCount > 1);

  if (!needsExtraSeat) {
    return { allowed: true, isExtraAddon: false };
  }

  const totalExtra = Math.max(0, adminCount - 1) + Math.max(0, cashierCount - 1);
  if (!store.enabledAddons.includes('extra_users')) {
    return {
      allowed: false,
      isExtraAddon: true,
      reason: 'Included free seats (1 Admin + 1 Cashier) are full. Enable the Extra Users paid add-on first.',
    };
  }
  if (totalExtra > store.extraUserLimit) {
    return {
      allowed: false,
      isExtraAddon: true,
      reason: `Extra user limit (${store.extraUserLimit}) reached for ${store.companyName}.`,
    };
  }
  return { allowed: true, isExtraAddon: true };
}

export const DEFAULT_BUSINESS_NAME_LIMIT = 2;

export const EXTRA_BUSINESS_UPSELL_MESSAGE =
  'Additional business names require a KS Billing add-on. Contact KS Billing to enable.';

export function getStoreBusinessLimitSummary(store: StoreRecord): {
  used: number;
  baseLimit: number;
  extraBusinessLimit: number;
  totalAllowed: number;
  hasExtraBusinessAddon: boolean;
} {
  const extraBusinessLimit = Math.max(0, store.extraBusinessLimit ?? 0);
  return {
    used: store.businessUnits.length,
    baseLimit: DEFAULT_BUSINESS_NAME_LIMIT,
    extraBusinessLimit,
    totalAllowed: DEFAULT_BUSINESS_NAME_LIMIT + extraBusinessLimit,
    hasExtraBusinessAddon:
      extraBusinessLimit > 0 || store.enabledAddons.includes('extra_businesses'),
  };
}

export function canAddBusinessUnitForStore(
  store: StoreRecord,
  actorRole: PlatformRole,
): { allowed: boolean; isExtraAddon: boolean; reason?: string } {
  const currentCount = store.businessUnits.length;
  const extraLimit = Math.max(0, store.extraBusinessLimit ?? 0);
  const totalAllowed = DEFAULT_BUSINESS_NAME_LIMIT + extraLimit;

  if (actorRole !== 'super_admin') {
    return {
      allowed: false,
      isExtraAddon: true,
      reason: EXTRA_BUSINESS_UPSELL_MESSAGE,
    };
  }

  if (currentCount < DEFAULT_BUSINESS_NAME_LIMIT) {
    return { allowed: true, isExtraAddon: false };
  }

  if (currentCount >= totalAllowed) {
    return {
      allowed: false,
      isExtraAddon: true,
      reason:
        extraLimit === 0
          ? EXTRA_BUSINESS_UPSELL_MESSAGE
          : `Additional business name limit (${totalAllowed}) reached for ${store.companyName}. Increase Extra Business Limit to add another.`,
    };
  }

  return { allowed: true, isExtraAddon: true };
}

export function getAllowedBusinessIdsForUser(
  store: StoreRecord,
  user: Pick<StoreUser, 'businessAccess'> | null,
): string[] {
  const allIds = store.businessUnits.map((b) => b.businessId);
  if (!user || user.businessAccess === 'both' || user.businessAccess === 'all') return allIds;
  const match = user.businessAccess.match(/^business_(\d+)$/);
  if (match) {
    const slotNum = parseInt(match[1], 10);
    const found =
      store.businessUnits.find((b) => b.slot === slotNum) ?? store.businessUnits[slotNum - 1];
    return found ? [found.businessId] : allIds.slice(0, 1);
  }
  return allIds;
}
