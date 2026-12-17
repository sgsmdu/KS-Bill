import {
  createInitialAuditLogs,
  createInitialCustomerLedger,
  createInitialCustomerRecords,
} from '../data/sampleModules';
import { createInitialPlatformState, isAddonCompleted } from '../data/platformSeed';
import { AdminSettingsStore, BusinessInvoiceConfig } from '../types/adminSettings';
import { BillingMode } from '../types/billing';
import {
  AuditLogEntry,
  CustomerLedgerEntry,
  CustomerRecord,
} from '../types/directory';
import {
  AddonId,
  BillAuditEntry,
  BusinessAccessScope,
  LicenceMode,
  PlatformState,
  SaleRecord,
  StoreBusinessUnit,
  StoreRecord,
  StoreTemplateSelection,
  StoreUser,
} from '../types/platform';
import { createBusinessConfig } from '../utils/adminSettings';
import {
  applyLicenceChange,
  buildLicenceAndHistoryEntry,
  canAssignStoreUser,
  isTrialAllowedForOwner,
  normalizeEmail,
  normalizePhoneDigits,
  recordTrialUsed,
  toIsoDateOnly,
} from '../utils/licenceLogic';
import { generateUuid } from '../utils/money';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const PLATFORM_STATE_STORAGE_KEY = 'ks_billing_platform_state_v1';
export const PROTOTYPE_SESSION_STORAGE_KEY = 'ks_billing_prototype_session_v1';
export const BUSINESS_DIRECTORY_BUCKET_KEY = 'ks_billing_business_dir_v1';

export interface BusinessDirectoryBucket {
  customers: CustomerRecord[];
  customerLedger: CustomerLedgerEntry[];
  auditLogs: AuditLogEntry[];
}

export function loadPlatformState(storage?: StorageLike): PlatformState {
  const defaults = createInitialPlatformState();
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(PLATFORM_STATE_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PlatformState>;
    if (!parsed || !Array.isArray(parsed.stores) || parsed.stores.length === 0) {
      return defaults;
    }
    const superAdminEmails =
      Array.isArray(parsed.superAdminEmails) && parsed.superAdminEmails.length > 0
        ? parsed.superAdminEmails.slice(0, 2).map(normalizeEmail).filter(Boolean)
        : defaults.superAdminEmails;
    const hasInternal = parsed.stores.some((s) => s.isInternalCompanyStore);
    const internalFallback = defaults.stores.find((s) => s.isInternalCompanyStore);
    const stores = hasInternal || !internalFallback
      ? parsed.stores
      : [internalFallback, ...parsed.stores];
    return {
      superAdminEmails: superAdminEmails.length > 0 ? superAdminEmails : defaults.superAdminEmails,
      stores,
      sales: Array.isArray(parsed.sales) ? parsed.sales : defaults.sales,
      trialUsed: parsed.trialUsed ?? defaults.trialUsed,
      billAuditLogs: Array.isArray(parsed.billAuditLogs) ? parsed.billAuditLogs : [],
    };
  } catch {
    return defaults;
  }
}

export function savePlatformState(state: PlatformState, storage?: StorageLike): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(PLATFORM_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore restricted storage mode errors
  }
}

export function loadBusinessDirectoryBucket(
  businessId: string,
  storage?: StorageLike,
): BusinessDirectoryBucket {
  const isDefaultSeededBiz = businessId === 'biz-ks-electronics';
  const fallback: BusinessDirectoryBucket = isDefaultSeededBiz
    ? {
        customers: createInitialCustomerRecords().map((c) => ({ ...c, businessId })),
        customerLedger: createInitialCustomerLedger().map((e) => ({ ...e, businessId })),
        auditLogs: createInitialAuditLogs(),
      }
    : {
        customers: [],
        customerLedger: [],
        auditLogs: [],
      };
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(`${BUSINESS_DIRECTORY_BUCKET_KEY}:${businessId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<BusinessDirectoryBucket>;
    return {
      customers: Array.isArray(parsed.customers)
        ? parsed.customers.filter((c) => !c.businessId || c.businessId === businessId).map((c) => ({ ...c, businessId }))
        : fallback.customers,
      customerLedger: Array.isArray(parsed.customerLedger)
        ? parsed.customerLedger.filter((e) => !e.businessId || e.businessId === businessId).map((e) => ({ ...e, businessId }))
        : fallback.customerLedger,
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : fallback.auditLogs,
    };
  } catch {
    return fallback;
  }
}

export function saveBusinessDirectoryBucket(
  businessId: string,
  bucket: BusinessDirectoryBucket,
  storage?: StorageLike,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const scoped: BusinessDirectoryBucket = {
      customers: bucket.customers.map((c) => ({ ...c, businessId })),
      customerLedger: bucket.customerLedger.map((e) => ({ ...e, businessId })),
      auditLogs: bucket.auditLogs,
    };
    store?.setItem(`${BUSINESS_DIRECTORY_BUCKET_KEY}:${businessId}`, JSON.stringify(scoped));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildBusinessConfigsForStore(
  store: StoreRecord,
  existingAdminStore: AdminSettingsStore,
): Record<string, BusinessInvoiceConfig> {
  const nextBusinesses: Record<string, BusinessInvoiceConfig> = {
    ...existingAdminStore.businesses,
  };
  for (const unit of store.businessUnits) {
    const prev = nextBusinesses[unit.businessId];
    const base =
      prev ??
      createBusinessConfig(unit.businessId, {
        businessName: unit.name,
        businessNameTamil: unit.name,
        businessTagline: `${store.shopType} · ${unit.gstType === 'with_gst' ? 'With GST' : 'Without GST'}`,
        logoText: unit.name.slice(0, 2).toUpperCase() || 'KS',
        fullAddress: '',
        shortAddress: '',
        phone: store.ownerPhone,
        whatsappNumber: store.ownerPhone,
        gstin: unit.gstin || '',
        registrationDetails: '',
        defaultFormat: store.templateSelection.format,
        presetType: store.presetType,
        isDemoBusiness: Boolean(store.isInternalCompanyStore),
      });

    const hasRecipesAddon = store.enabledAddons.includes('recipes_portions');
    nextBusinesses[unit.businessId] = {
      ...base,
      businessId: unit.businessId,
      businessName: unit.name,
      defaultFormat: store.templateSelection.format,
      defaultLanguage: store.templateSelection.language,
      customerShareFormat: store.templateSelection.sharePdfStyle,
      featureFlags: {
        ...base.featureFlags,
        presetType: store.presetType,
        enableRawMaterials: hasRecipesAddon && (store.presetType === 'restaurant' || base.featureFlags.enableRawMaterials),
        enableRecipes: hasRecipesAddon && (store.presetType === 'restaurant' || base.featureFlags.enableRecipes),
        enablePortionVariants: hasRecipesAddon && (store.presetType === 'restaurant' || base.featureFlags.enablePortionVariants),
        voiceGeminiFallbackEnabled: store.enabledAddons.includes('voice_billing')
          ? base.featureFlags.voiceGeminiFallbackEnabled
          : false,
      },
      templates: {
        ...base.templates,
        a4: {
          ...base.templates.a4,
          shopName: unit.name,
          showGstin: unit.gstType === 'with_gst',
          gstin: unit.gstType === 'with_gst' ? (unit.gstin ?? base.templates.a4.gstin) : '',
        },
        thermal80: {
          ...base.templates.thermal80,
          shopName: unit.name,
          showGstin: unit.gstType === 'with_gst',
          gstin: unit.gstType === 'with_gst' ? (unit.gstin ?? base.templates.thermal80.gstin) : '',
        },
        thermal58: {
          ...base.templates.thermal58,
          shopName: unit.name,
          showGstin: unit.gstType === 'with_gst',
          gstin: unit.gstType === 'with_gst' ? (unit.gstin ?? base.templates.thermal58.gstin) : '',
        },
      },
      updatedAt: new Date().toISOString(),
    };
  }
  return nextBusinesses;
}

export interface NewShopWizardInput {
  companyName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  shopType: string;
  fieldPack: string;
  presetType: StoreRecord['presetType'];
  planMode: LicenceMode;
  startDate: string;
  amountInr?: number | null;
  complimentaryReason?: string;
  complimentaryEndDate?: string | null;
  complimentaryNoExpiry?: boolean;
  paymentReference?: string;
  businessUnits: {
    name: string;
    gstType: 'with_gst' | 'without_gst';
    gstin?: string;
  }[];
  enabledAddons: AddonId[];
  allowedBillingModes: BillingMode[];
  templateSelection: StoreTemplateSelection;
  users: {
    name: string;
    email: string;
    role: 'admin' | 'cashier';
    businessAccess: BusinessAccessScope;
  }[];
  extraUserLimit?: number;
  createdByEmail: string;
}

export function createStoreFromWizard(
  state: PlatformState,
  input: NewShopWizardInput,
): { nextState: PlatformState; createdStore: StoreRecord } {
  const companyName = input.companyName.trim();
  const ownerEmail = normalizeEmail(input.ownerEmail);
  const ownerPhone = normalizePhoneDigits(input.ownerPhone);
  if (!companyName) throw new Error('Company name is required.');
  if (!ownerEmail || !ownerEmail.includes('@')) throw new Error('Valid owner Gmail is required.');
  if (input.businessUnits.length === 0 || !input.businessUnits[0].name.trim()) {
    throw new Error('At least one business name is required.');
  }
  if (input.allowedBillingModes.length === 0) {
    throw new Error('Select at least one billing mode.');
  }

  if (input.planMode === 'trial') {
    const trialCheck = isTrialAllowedForOwner(state.trialUsed, ownerEmail, ownerPhone);
    if (!trialCheck.allowed) {
      throw new Error(trialCheck.reason);
    }
  }

  const sanitizedAddons = input.enabledAddons.filter(isAddonCompleted);
  const storeId = `store-${generateUuid().slice(0, 8)}`;
  const existingOwnerStore = state.stores.find(
    (s) => !s.isInternalCompanyStore && normalizeEmail(s.ownerEmail) === ownerEmail,
  );
  const ownerGroupId =
    existingOwnerStore?.ownerGroupId || `owner-${ownerEmail.replace(/[^a-z0-9]/g, '-')}`;

  const businessUnits: StoreBusinessUnit[] = input.businessUnits.slice(0, 2).map((u, idx) => ({
    slot: (idx === 0 ? 1 : 2) as 1 | 2,
    businessId: `biz-${storeId}-${idx + 1}`,
    name: u.name.trim(),
    gstType: u.gstType,
    gstin: u.gstType === 'with_gst' ? (u.gstin || '').trim().toUpperCase() : undefined,
  }));

  const licBuilt = buildLicenceAndHistoryEntry({
    storeId,
    mode: input.planMode,
    startDate: input.startDate || toIsoDateOnly(new Date()),
    endDate: input.complimentaryEndDate ?? undefined,
    noExpiry: input.complimentaryNoExpiry,
    amountInr: input.amountInr,
    complimentaryReason: input.complimentaryReason,
    paymentReference: input.paymentReference,
    changedBy: input.createdByEmail,
    note: 'Created via New Shop Wizard',
  });

  const baseUsers: StoreUser[] = [];
  const tempStoreForSeats: StoreRecord = {
    id: storeId,
    companyName,
    ownerGroupId,
    ownerName: input.ownerName.trim() || companyName,
    ownerEmail,
    ownerPhone,
    shopType: input.shopType.trim() || 'Retail',
    fieldPack: input.fieldPack.trim() || 'Standard POS',
    presetType: input.presetType,
    businessUnits,
    enabledAddons: sanitizedAddons,
    allowedBillingModes: input.allowedBillingModes,
    templateSelection: input.templateSelection,
    users: baseUsers,
    extraUserLimit: Math.max(0, input.extraUserLimit ?? 0),
    licence: {
      ...licBuilt.nextFields,
      history: [licBuilt.historyEntry],
    },
    createdAt: input.startDate,
    updatedAt: toIsoDateOnly(new Date()),
  };

  for (const u of input.users) {
    const email = normalizeEmail(u.email);
    if (!email) continue;
    const cand: StoreUser = {
      id: `usr-${generateUuid().slice(0, 8)}`,
      name: u.name.trim() || email.split('@')[0],
      email,
      role: u.role,
      businessAccess: businessUnits.length < 2 ? 'business_1' : u.businessAccess,
      isExtraAddon: false,
      active: true,
    };
    const check = canAssignStoreUser(tempStoreForSeats, cand);
    if (!check.allowed) {
      throw new Error(check.reason || 'Seat limit reached.');
    }
    tempStoreForSeats.users.push({ ...cand, isExtraAddon: check.isExtraAddon });
  }

  // Ensure owner email can sign in as admin if no explicit user used ownerEmail
  if (
    !tempStoreForSeats.users.some((u) => normalizeEmail(u.email) === ownerEmail) &&
    tempStoreForSeats.users.filter((u) => u.role === 'admin' && u.active).length === 0
  ) {
    tempStoreForSeats.users.unshift({
      id: `usr-${generateUuid().slice(0, 8)}`,
      name: input.ownerName.trim() || companyName,
      email: ownerEmail,
      role: 'admin',
      businessAccess: 'both',
      isExtraAddon: false,
      active: true,
    });
  }

  const nextTrialUsed =
    input.planMode === 'trial'
      ? recordTrialUsed(state.trialUsed, ownerEmail, ownerPhone)
      : state.trialUsed;

  const saleRecord: SaleRecord | null =
    licBuilt.nextFields.amountInr > 0
      ? {
          id: `sale-${generateUuid().slice(0, 8)}`,
          storeId,
          companyName,
          planMode: input.planMode,
          amountInr: licBuilt.nextFields.amountInr,
          status: 'Paid',
          paymentMode: 'UPI',
          date: input.startDate,
          reference: licBuilt.historyEntry.paymentReference,
          note: 'Initial licence activation',
        }
      : null;

  return {
    createdStore: tempStoreForSeats,
    nextState: {
      ...state,
      stores: [...state.stores, tempStoreForSeats],
      sales: saleRecord ? [saleRecord, ...state.sales] : state.sales,
      trialUsed: nextTrialUsed,
    },
  };
}

export function changeStoreLicenceInState(
  state: PlatformState,
  params: {
    storeId: string;
    mode: LicenceMode;
    startDate: string;
    endDate?: string | null;
    noExpiry?: boolean;
    amountInr?: number | null;
    complimentaryReason?: string;
    paymentReference?: string;
    changedBy: string;
    note?: string;
    recordSaleStatus?: 'Paid' | 'Pending';
    paymentMode?: SaleRecord['paymentMode'];
  },
): PlatformState {
  const target = state.stores.find((s) => s.id === params.storeId);
  if (!target) throw new Error(`Store not found: ${params.storeId}`);
  if (params.mode === 'trial' && target.licence.mode !== 'trial') {
    const check = isTrialAllowedForOwner(state.trialUsed, target.ownerEmail, target.ownerPhone);
    if (!check.allowed) throw new Error(check.reason);
  }

  const nextLicence = applyLicenceChange(target.licence, {
    storeId: target.id,
    mode: params.mode,
    startDate: params.startDate,
    endDate: params.endDate,
    noExpiry: params.noExpiry,
    amountInr: params.amountInr,
    complimentaryReason: params.complimentaryReason,
    paymentReference: params.paymentReference,
    changedBy: params.changedBy,
    note: params.note,
  });

  const nextTrialUsed =
    params.mode === 'trial'
      ? recordTrialUsed(state.trialUsed, target.ownerEmail, target.ownerPhone)
      : state.trialUsed;

  const latestHistory = nextLicence.history[0];
  const nextSale: SaleRecord | null =
    latestHistory && latestHistory.amountInr > 0
      ? {
          id: `sale-${generateUuid().slice(0, 8)}`,
          storeId: target.id,
          companyName: target.companyName,
          planMode: params.mode,
          amountInr: latestHistory.amountInr,
          status: params.recordSaleStatus ?? 'Paid',
          paymentMode: params.paymentMode ?? 'UPI',
          date: params.startDate,
          reference: latestHistory.paymentReference,
          note: params.note,
        }
      : null;

  return {
    ...state,
    stores: state.stores.map((s) =>
      s.id === target.id
        ? { ...s, licence: nextLicence, updatedAt: toIsoDateOnly(new Date()) }
        : s,
    ),
    sales: nextSale ? [nextSale, ...state.sales] : state.sales,
    trialUsed: nextTrialUsed,
  };
}

export function appendBillAuditLog(
  state: PlatformState,
  entry: BillAuditEntry,
): PlatformState {
  return {
    ...state,
    billAuditLogs: [entry, ...state.billAuditLogs],
  };
}
