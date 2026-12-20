import { BillingMode } from './billing';
import { BusinessPresetType, InvoiceFormat, InvoiceLanguage } from './adminSettings';

export type PlatformRole = 'super_admin' | 'owner' | 'admin' | 'cashier';

export type HashRoute = '#/console' | '#/owner' | '#/app';

export type LicenceMode = 'trial' | 'monthly' | 'yearly' | 'complimentary';

export type DerivedLicenceStatus = 'Trial' | 'Active' | 'Expiring' | 'Expired' | 'Suspended';

export type ComplimentaryReason = 'demo' | 'internal' | 'partner';

export type BusinessAccessScope =
  | 'business_1'
  | 'business_2'
  | 'business_3'
  | 'both'
  | 'all';

export type AddonId =
  | 'inventory_stock'
  | 'purchase_ocr'
  | 'customers_directory'
  | 'vendors_directory'
  | 'voice_billing'
  | 'recipes_portions'
  | 'reports_analytics'
  | 'extra_users'
  | 'extra_businesses'
  | 'money_flow'
  | 'partner_money_flow'
  | 'eway_bill'
  | 'gst_filing'
  | 'database_backup'
  | 'quotation'
  | 'loyalty_crm'
  | 'ecommerce_sync'
  | 'tally_export'
  | 'kot_scheduler';

export type AddonCatalogStatus = 'completed' | 'build_on_process';

export interface AddonCatalogItem {
  id: AddonId;
  name: string;
  description: string;
  category: 'Core Module' | 'POS & AI' | 'Team' | 'Upcoming';
  status: AddonCatalogStatus;
}

export type DerivedAddOnStatus = 'Active' | 'Expiring' | 'Expired';

export interface StoreAddOnHistoryEntry {
  id: string;
  addOnId: AddonId;
  action: 'enabled' | 'renewed' | 'auto_bundled' | 'disabled';
  amountInr: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  changedBy: string;
  changedAt: string; // ISO string
  note?: string;
}

export interface StoreAddOnRecord {
  addOnId: AddonId;
  amountInr: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: DerivedAddOnStatus;
  history: StoreAddOnHistoryEntry[];
}

export interface LicenceHistoryEntry {
  id: string;
  storeId: string;
  mode: LicenceMode;
  startDate: string; // YYYY-MM-DD
  endDate: string | null; // YYYY-MM-DD or null when noExpiry
  noExpiry: boolean;
  amountInr: number;
  paymentReference: string;
  changedBy: string;
  changedAt: string; // ISO string
  note?: string;
}

export interface LicenceConfig {
  mode: LicenceMode;
  startDate: string; // YYYY-MM-DD
  endDate: string | null; // YYYY-MM-DD or null when noExpiry
  noExpiry: boolean;
  amountInr: number;
  suspended: boolean;
  suspendedReason?: string;
  complimentaryReason?: ComplimentaryReason | string;
  history: LicenceHistoryEntry[];
}

export interface StoreBusinessUnit {
  slot: number;
  businessId: string;
  name: string;
  gstType: 'with_gst' | 'without_gst';
  gstin?: string;
}

export interface StoreUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'cashier';
  businessAccess: BusinessAccessScope;
  /** Per-user billing modes enabled by Shop Admin (empty/undefined = all 4 modes freely available) */
  allowedBillingModes?: BillingMode[];
  defaultBillingMode?: BillingMode;
  isExtraAddon: boolean;
  active: boolean;
}

export interface StoreTemplateSelection {
  format: InvoiceFormat;
  language: InvoiceLanguage;
  sharePdfStyle: 'a4' | 'thermal';
}

export interface StoreRecord {
  id: string;
  companyName: string;
  ownerGroupId: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  shopType: string;
  fieldPack: string;
  presetType: BusinessPresetType;
  isInternalCompanyStore?: boolean;
  businessUnits: StoreBusinessUnit[]; // Default 1-2 business names; 3rd+ requires Super Admin paid add-on
  extraBusinessLimit?: number; // Extra business names beyond default 2 (0 by default)
  enabledAddons: AddonId[];
  addOns: StoreAddOnRecord[];
  allowedBillingModes: BillingMode[];
  templateSelection: StoreTemplateSelection;
  users: StoreUser[];
  extraUserLimit: number;
  licence: LicenceConfig;
  createdAt: string;
  updatedAt: string;
}

export interface SaleRecord {
  id: string;
  storeId: string;
  companyName: string;
  itemKind?: 'licence' | 'addon';
  addOnId?: AddonId;
  planMode: LicenceMode | 'addon';
  amountInr: number;
  status: 'Paid' | 'Pending';
  paymentMode: 'UPI' | 'Bank Transfer' | 'Card' | 'Cash' | 'Complimentary' | 'Trial';
  date: string; // YYYY-MM-DD
  reference: string;
  note?: string;
}

export interface OwnerGroup {
  id: string;
  name: string;
  ownerEmails: string[]; // 1 or 2 owner Gmail IDs
  storeIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TrialUsedRegistry {
  emails: string[];
  phones: string[];
}

export interface BillAuditEntry {
  id: string;
  businessId: string;
  storeId: string;
  action: 'cancel_reissue';
  actorEmail: string;
  actorName: string;
  actorRole: PlatformRole;
  timestamp: string;
  reason: string;
  originalBillId: string;
  originalInvoiceNumber: string;
  reissuedBillId: string;
  reissuedInvoiceNumber: string;
  before: {
    invoiceNumber: string;
    grandTotal: number;
    paymentMethod: string;
    amountTendered: number;
    customerName: string;
    itemCount: number;
    items: { productId: string; name: string; qty: number; rate: number }[];
  };
  after: {
    invoiceNumber: string;
    grandTotal: number;
    paymentMethod: string;
    amountTendered: number;
    customerName: string;
    itemCount: number;
    items: { productId: string; name: string; qty: number; rate: number }[];
  };
}

export interface PlatformState {
  superAdminEmails: string[]; // 1 or 2 linked Gmail IDs
  ownerGroups: OwnerGroup[];
  stores: StoreRecord[];
  sales: SaleRecord[];
  trialUsed: TrialUsedRegistry;
  billAuditLogs: BillAuditEntry[];
}

export type AuthSessionSource = 'google' | 'test_email' | 'prototype';

export interface LinkedShopAccess {
  storeId: string;
  role: 'admin' | 'cashier';
  allowedBusinessIds: string[];
  storeUserId?: string;
}

export interface AuthSession {
  email: string;
  displayName: string;
  role: PlatformRole;
  authSource: AuthSessionSource;
  storeId: string | null; // active store for admin/cashier/super_admin billing
  ownerGroupId?: string;
  ownerStoreIds?: string[];
  allowedBusinessIds: string[]; // businessIds accessible to this user
  storeUserId?: string;
  linkedShopAccess?: LinkedShopAccess;
}

export type LoginResolution =
  | {
      authorized: true;
      session: AuthSession;
    }
  | {
      authorized: false;
      reason: 'NO_ACTIVE_LICENCE';
      email: string;
      message: string;
    };

export interface AuthzProvider {
  resolveLoginForGoogleEmail(
    email: string,
    state: PlatformState,
    options?: { displayName?: string; authSource?: AuthSessionSource },
  ): LoginResolution;
  canAccessRoute(session: AuthSession | null, route: HashRoute, state: PlatformState): boolean;
  canPerformBillAction(
    session: AuthSession | null,
    action: 'create_bill' | 'cancel_reissue_bill' | 'view_reports' | 'edit_shop_settings',
    store: StoreRecord | null,
  ): { allowed: boolean; reason?: string };
}
