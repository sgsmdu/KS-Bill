import { AdminSettingsStore, BusinessInvoiceConfig } from '../types/adminSettings';
import { CompletedBill, HeldBill } from '../types/billing';
import {
  AuditLogEntry,
  CustomerLedgerEntry,
  CustomerRecord,
  VendorLedgerEntry,
  VendorRecord,
} from '../types/directory';
import {
  ManagedProduct,
  OfflineOcrQueueItem,
  PhysicalStockCountRecord,
  PurchaseBill,
  StockMovement,
} from '../types/inventory';
import { MoneyFlowBusinessBucket } from '../types/moneyFlow';
import { PartnerBusinessBucket } from '../types/partner';
import { PlatformRole, StoreRecord } from '../types/platform';
import { StorageLike } from '../services/platformStore';
import { downloadPdfBlob } from './invoicePdf';

export const BUSINESS_BACKUP_SCHEMA = 'ks-billing-business-backup-v1' as const;
export const LAST_BACKUP_TS_KEY_PREFIX = 'ks_billing_last_backup_ts_v1';

export interface KsBusinessBackupPayload {
  schema: typeof BUSINESS_BACKUP_SCHEMA;
  schemaVersion: 1;
  exportedAt: string;
  storeId: string;
  storeName: string;
  businessId: string;
  businessName: string;
  gstType: 'with_gst' | 'without_gst';
  data: {
    invoiceCounter: number;
    settings?: BusinessInvoiceConfig;
    items: ManagedProduct[];
    movements: StockMovement[];
    invoices: CompletedBill[];
    heldBills: HeldBill[];
    physicalCounts: PhysicalStockCountRecord[];
    purchaseBills: PurchaseBill[];
    vendors: VendorRecord[];
    vendorLedger: VendorLedgerEntry[];
    offlineOcrQueue: OfflineOcrQueueItem[];
    customers: CustomerRecord[];
    customerLedger: CustomerLedgerEntry[];
    auditLogs: AuditLogEntry[];
    moneyFlow?: MoneyFlowBusinessBucket;
    partner?: PartnerBusinessBucket;
  };
}

export interface BusinessBackupStateInput {
  store: StoreRecord;
  businessId: string;
  invoiceCounter: number;
  settings?: BusinessInvoiceConfig;
  items: ManagedProduct[];
  movements: StockMovement[];
  invoices: CompletedBill[];
  heldBills: HeldBill[];
  physicalCounts: PhysicalStockCountRecord[];
  purchaseBills: PurchaseBill[];
  vendors: VendorRecord[];
  vendorLedger: VendorLedgerEntry[];
  offlineOcrQueue: OfflineOcrQueueItem[];
  customers: CustomerRecord[];
  customerLedger: CustomerLedgerEntry[];
  auditLogs: AuditLogEntry[];
  moneyFlow?: MoneyFlowBusinessBucket;
  partner?: PartnerBusinessBucket;
}

export interface BackupInspectionResult {
  valid: boolean;
  error?: string;
  payload?: KsBusinessBackupPayload;
  exportedAtMs?: number;
  currentLatestIso: string | null;
  currentLatestMs: number | null;
  isOlderThanCurrent: boolean;
  warningMessage?: string;
  summary?: {
    itemCount: number;
    invoiceCount: number;
    purchaseBillCount: number;
    customerCount: number;
    vendorCount: number;
  };
}

function parseValidTimestampMs(raw: string | undefined | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // Require explicit YYYY-MM-DD prefix so human strings like "Today, 11:20 AM" do not spoof future/past dates
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

export function loadRecordedBackupTimestamp(
  businessId: string,
  storage?: StorageLike,
): string | null {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(`${LAST_BACKUP_TS_KEY_PREFIX}:${businessId}`);
    return parseValidTimestampMs(raw) !== null ? raw! : null;
  } catch {
    return null;
  }
}

export function recordBackupTimestamp(
  businessId: string,
  isoTimestamp: string,
  storage?: StorageLike,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (parseValidTimestampMs(isoTimestamp) !== null) {
      store?.setItem(`${LAST_BACKUP_TS_KEY_PREFIX}:${businessId}`, isoTimestamp);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export function getLatestBusinessDataTimestamp(
  input: Pick<
    BusinessBackupStateInput,
    | 'businessId'
    | 'settings'
    | 'items'
    | 'movements'
    | 'invoices'
    | 'purchaseBills'
    | 'customers'
    | 'vendors'
    | 'auditLogs'
  >,
  storage?: StorageLike,
): { latestIso: string | null; latestMs: number | null } {
  const candidates: string[] = [];

  const recorded = loadRecordedBackupTimestamp(input.businessId, storage);
  if (recorded) candidates.push(recorded);
  if (input.settings?.updatedAt) candidates.push(input.settings.updatedAt);

  for (const inv of input.invoices) {
    if (inv.createdAt) candidates.push(inv.createdAt);
    if (inv.cancelledAt) candidates.push(inv.cancelledAt);
  }
  for (const item of input.items) {
    if (item.updatedAt) candidates.push(item.updatedAt);
    if (item.createdAt) candidates.push(item.createdAt);
  }
  for (const m of input.movements) {
    if (m.timestamp) candidates.push(m.timestamp);
  }
  for (const pb of input.purchaseBills) {
    if (pb.updatedAt) candidates.push(pb.updatedAt);
    if (pb.createdAt) candidates.push(pb.createdAt);
  }
  for (const c of input.customers) {
    if (c.updatedAt) candidates.push(c.updatedAt);
    if (c.createdAt) candidates.push(c.createdAt);
  }
  for (const v of input.vendors) {
    if (v.updatedAt) candidates.push(v.updatedAt);
    if (v.createdAt) candidates.push(v.createdAt);
  }
  for (const a of input.auditLogs) {
    if (a.timestamp) candidates.push(a.timestamp);
  }

  let latestMs: number | null = null;
  let latestIso: string | null = null;
  for (const ts of candidates) {
    const ms = parseValidTimestampMs(ts);
    if (ms !== null && (latestMs === null || ms > latestMs)) {
      latestMs = ms;
      latestIso = new Date(ms).toISOString();
    }
  }
  return { latestIso, latestMs };
}

function scopeToBusiness<T extends { businessId?: string }>(
  rows: T[],
  businessId: string,
): T[] {
  return rows
    .filter((r) => !r.businessId || r.businessId === businessId)
    .map((r) => ({ ...r, businessId }));
}

export function createBusinessJsonBackup(
  input: BusinessBackupStateInput,
  options?: { exportedAt?: string; storage?: StorageLike; recordTimestamp?: boolean },
): { payload: KsBusinessBackupPayload; jsonText: string } {
  const unit =
    input.store.businessUnits.find((b) => b.businessId === input.businessId) ??
    input.store.businessUnits[0];
  const businessName = input.settings?.businessName || unit?.name || input.businessId;
  const gstType = unit?.gstType ?? 'without_gst';
  const exportedAt = options?.exportedAt || new Date().toISOString();

  const payload: KsBusinessBackupPayload = {
    schema: BUSINESS_BACKUP_SCHEMA,
    schemaVersion: 1,
    exportedAt,
    storeId: input.store.id,
    storeName: input.store.companyName,
    businessId: input.businessId,
    businessName,
    gstType,
    data: {
      invoiceCounter: input.invoiceCounter,
      settings: input.settings
        ? { ...input.settings, businessId: input.businessId }
        : undefined,
      items: scopeToBusiness(input.items, input.businessId),
      movements: scopeToBusiness(input.movements, input.businessId),
      invoices: scopeToBusiness(input.invoices, input.businessId),
      heldBills: scopeToBusiness(input.heldBills, input.businessId),
      physicalCounts: scopeToBusiness(input.physicalCounts, input.businessId),
      purchaseBills: scopeToBusiness(input.purchaseBills, input.businessId),
      vendors: scopeToBusiness(input.vendors, input.businessId),
      vendorLedger: scopeToBusiness(input.vendorLedger, input.businessId),
      offlineOcrQueue: scopeToBusiness(input.offlineOcrQueue, input.businessId),
      customers: scopeToBusiness(input.customers, input.businessId),
      customerLedger: scopeToBusiness(input.customerLedger, input.businessId),
      auditLogs: input.auditLogs.map((a) => ({ ...a })),
      moneyFlow: input.moneyFlow
        ? { ...input.moneyFlow, businessId: input.businessId }
        : undefined,
      partner: input.partner
        ? { ...input.partner, businessId: input.businessId }
        : undefined,
    },
  };

  if (options?.recordTimestamp !== false) {
    recordBackupTimestamp(input.businessId, exportedAt, options?.storage);
  }

  return {
    payload,
    jsonText: JSON.stringify(payload, null, 2),
  };
}

export function inspectBusinessBackupJson(params: {
  jsonText: string;
  activeStoreId: string;
  activeBusinessId: string;
  activeBusinessName: string;
  currentState: Pick<
    BusinessBackupStateInput,
    | 'businessId'
    | 'settings'
    | 'items'
    | 'movements'
    | 'invoices'
    | 'purchaseBills'
    | 'customers'
    | 'vendors'
    | 'auditLogs'
  >;
  storage?: StorageLike;
}): BackupInspectionResult {
  const { latestIso, latestMs } = getLatestBusinessDataTimestamp(
    params.currentState,
    params.storage,
  );

  let parsed: Partial<KsBusinessBackupPayload>;
  try {
    parsed = JSON.parse(params.jsonText) as Partial<KsBusinessBackupPayload>;
  } catch {
    return {
      valid: false,
      error: 'Invalid JSON file. Could not parse backup contents.',
      currentLatestIso: latestIso,
      currentLatestMs: latestMs,
      isOlderThanCurrent: false,
    };
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.schema !== BUSINESS_BACKUP_SCHEMA ||
    parsed.schemaVersion !== 1 ||
    !parsed.data ||
    typeof parsed.data !== 'object'
  ) {
    return {
      valid: false,
      error: 'Unsupported or corrupted backup file schema (expected KS Billing business backup v1).',
      currentLatestIso: latestIso,
      currentLatestMs: latestMs,
      isOlderThanCurrent: false,
    };
  }

  const exportedAtMs = parseValidTimestampMs(parsed.exportedAt);
  if (exportedAtMs === null || !parsed.exportedAt) {
    return {
      valid: false,
      error: 'Backup file is missing a valid exportedAt timestamp.',
      currentLatestIso: latestIso,
      currentLatestMs: latestMs,
      isOlderThanCurrent: false,
    };
  }

  if (
    !Array.isArray(parsed.data.items) ||
    !Array.isArray(parsed.data.invoices) ||
    !Array.isArray(parsed.data.customers) ||
    !Array.isArray(parsed.data.vendors)
  ) {
    return {
      valid: false,
      error: 'Backup file is missing required business entity lists (items, invoices, customers, vendors).',
      currentLatestIso: latestIso,
      currentLatestMs: latestMs,
      isOlderThanCurrent: false,
    };
  }

  if (parsed.businessId !== params.activeBusinessId) {
    return {
      valid: false,
      error: `Cross-business restore blocked: backup belongs to "${parsed.businessName || parsed.businessId}" (${parsed.businessId}), not active "${params.activeBusinessName}" (${params.activeBusinessId}).`,
      currentLatestIso: latestIso,
      currentLatestMs: latestMs,
      isOlderThanCurrent: false,
    };
  }

  if (parsed.storeId && params.activeStoreId && parsed.storeId !== params.activeStoreId) {
    return {
      valid: false,
      error: `Store mismatch: backup belongs to store "${parsed.storeId}", not active store "${params.activeStoreId}".`,
      currentLatestIso: latestIso,
      currentLatestMs: latestMs,
      isOlderThanCurrent: false,
    };
  }

  const payload = parsed as KsBusinessBackupPayload;
  const isOlderThanCurrent = latestMs !== null && exportedAtMs < latestMs;
  const warningMessage = isOlderThanCurrent
    ? `This backup is older than current/latest data (Backup: ${payload.exportedAt}, Current latest: ${latestIso}). Confirm explicit override if you still want to overwrite newer work.`
    : undefined;

  return {
    valid: true,
    payload,
    exportedAtMs,
    currentLatestIso: latestIso,
    currentLatestMs: latestMs,
    isOlderThanCurrent,
    warningMessage,
    summary: {
      itemCount: payload.data.items.length,
      invoiceCount: payload.data.invoices.length,
      purchaseBillCount: Array.isArray(payload.data.purchaseBills)
        ? payload.data.purchaseBills.length
        : 0,
      customerCount: payload.data.customers.length,
      vendorCount: payload.data.vendors.length,
    },
  };
}

export interface RestoreBackupDependencies {
  activeStoreId: string;
  activeBusinessId: string;
  activeBusinessName: string;
  actorRole: PlatformRole;
  currentState: BusinessBackupStateInput;
  allowOlderOverride?: boolean;
  storage?: StorageLike;
  applyRestoredData: (payload: KsBusinessBackupPayload) => void;
}

export function restoreBusinessBackupFromJson(
  jsonText: string,
  deps: RestoreBackupDependencies,
): {
  restored: boolean;
  requiresOverride?: boolean;
  inspection: BackupInspectionResult;
} {
  if (deps.actorRole === 'cashier' || deps.actorRole === 'owner') {
    throw new Error('Only Shop Admin can restore database backups.');
  }

  const inspection = inspectBusinessBackupJson({
    jsonText,
    activeStoreId: deps.activeStoreId,
    activeBusinessId: deps.activeBusinessId,
    activeBusinessName: deps.activeBusinessName,
    currentState: deps.currentState,
    storage: deps.storage,
  });

  if (!inspection.valid || !inspection.payload) {
    throw new Error(inspection.error || 'Invalid backup file.');
  }

  if (inspection.isOlderThanCurrent && !deps.allowOlderOverride) {
    return {
      restored: false,
      requiresOverride: true,
      inspection,
    };
  }

  const bizId = deps.activeBusinessId;
  const raw = inspection.payload;
  const normalizedPayload: KsBusinessBackupPayload = {
    ...raw,
    businessId: bizId,
    data: {
      invoiceCounter: Number.isFinite(raw.data.invoiceCounter)
        ? Math.max(1, raw.data.invoiceCounter)
        : 1,
      settings: raw.data.settings ? { ...raw.data.settings, businessId: bizId } : undefined,
      items: scopeToBusiness(raw.data.items, bizId),
      movements: scopeToBusiness(raw.data.movements ?? [], bizId),
      invoices: scopeToBusiness(raw.data.invoices, bizId),
      heldBills: scopeToBusiness(raw.data.heldBills ?? [], bizId),
      physicalCounts: scopeToBusiness(raw.data.physicalCounts ?? [], bizId),
      purchaseBills: scopeToBusiness(raw.data.purchaseBills ?? [], bizId),
      vendors: scopeToBusiness(raw.data.vendors, bizId),
      vendorLedger: scopeToBusiness(raw.data.vendorLedger ?? [], bizId),
      offlineOcrQueue: scopeToBusiness(raw.data.offlineOcrQueue ?? [], bizId),
      customers: scopeToBusiness(raw.data.customers, bizId),
      customerLedger: scopeToBusiness(raw.data.customerLedger ?? [], bizId),
      auditLogs: raw.data.auditLogs ?? [],
      moneyFlow: raw.data.moneyFlow ? { ...raw.data.moneyFlow, businessId: bizId } : undefined,
      partner: raw.data.partner ? { ...raw.data.partner, businessId: bizId } : undefined,
    },
  };

  deps.applyRestoredData(normalizedPayload);
  recordBackupTimestamp(bizId, normalizedPayload.exportedAt, deps.storage);

  return {
    restored: true,
    inspection,
  };
}

function escapeCsvCell(value: string | number | boolean | undefined | null): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function makeCsv(headers: string[], rows: (string | number | boolean | undefined | null)[][]): string {
  return [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');
}

export function generateBusinessSpreadsheetCsvs(params: {
  businessId: string;
  businessName: string;
  invoices: CompletedBill[];
  items: ManagedProduct[];
  customers: CustomerRecord[];
  vendors: VendorRecord[];
}): {
  invoicesCsv: string;
  itemsCsv: string;
  partiesCsv: string;
} {
  const bizInvoices = scopeToBusiness(params.invoices, params.businessId);
  const bizItems = scopeToBusiness(params.items, params.businessId);
  const bizCustomers = scopeToBusiness(params.customers, params.businessId);
  const bizVendors = scopeToBusiness(params.vendors, params.businessId);

  const invoicesCsv = makeCsv(
    [
      'Business ID',
      'Business Name',
      'Invoice Number',
      'Date',
      'Status',
      'Mode',
      'Payment Method',
      'Customer',
      'Phone',
      'Item Count',
      'Subtotal',
      'Tax Total',
      'Grand Total',
      'Note',
    ],
    bizInvoices.map((inv) => [
      params.businessId,
      params.businessName,
      inv.invoiceNumber,
      inv.createdAt,
      inv.status ?? 'Confirmed',
      inv.modeUsed,
      inv.paymentMethod,
      inv.customer?.name ?? 'Cash Bill',
      inv.customer?.phone ?? '',
      inv.summary.itemCount,
      inv.summary.subtotal,
      inv.summary.taxTotal,
      inv.summary.grandTotal,
      inv.note ?? '',
    ]),
  );

  const itemsCsv = makeCsv(
    [
      'Business ID',
      'Business Name',
      'Product ID',
      'Name',
      'SKU',
      'Barcode',
      'Shortcut',
      'Category',
      'Purchase Price',
      'Sale Price',
      'Tax Rate %',
      'Stock Qty',
      'Unit',
      'Min Stock',
      'Status',
    ],
    bizItems.map((it) => [
      params.businessId,
      params.businessName,
      it.id,
      it.name,
      it.sku,
      it.barcode,
      it.shortcutCode,
      it.categoryId,
      it.purchasePrice,
      it.price,
      it.taxRate,
      it.stock,
      it.unit,
      it.minStock,
      it.status,
    ]),
  );

  const partiesCsv = makeCsv(
    [
      'Business ID',
      'Business Name',
      'Role',
      'Name',
      'Phone',
      'GSTIN',
      'Type',
      'Opening Balance',
      'Status',
    ],
    [
      ...bizCustomers.map((c) => [
        params.businessId,
        params.businessName,
        'Customer',
        c.name,
        c.phone,
        c.gstin ?? '',
        c.customerType,
        c.openingBalance,
        c.status,
      ]),
      ...bizVendors.map((v) => [
        params.businessId,
        params.businessName,
        'Vendor',
        v.name,
        v.phone,
        v.gstin ?? '',
        v.vendorType,
        v.openingBalance,
        v.status,
      ]),
    ],
  );

  return { invoicesCsv, itemsCsv, partiesCsv };
}

export function downloadTextExportFile(
  fileName: string,
  content: string,
  mimeType: string,
): void {
  if (typeof document === 'undefined') return;
  const prefix = mimeType.includes('csv') ? '\uFEFF' : '';
  const blob = new Blob([prefix + content], { type: mimeType });
  downloadPdfBlob(blob, fileName);
}

/**
 * Helper to apply restored business settings cleanly into AdminSettingsStore without disturbing sibling businesses.
 */
export function mergeRestoredBusinessSettings(
  adminStore: AdminSettingsStore,
  businessId: string,
  restoredSettings?: BusinessInvoiceConfig,
): AdminSettingsStore {
  if (!restoredSettings) return adminStore;
  return {
    ...adminStore,
    businesses: {
      ...adminStore.businesses,
      [businessId]: {
        ...restoredSettings,
        businessId,
      },
    },
  };
}
