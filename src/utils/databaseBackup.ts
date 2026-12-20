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
export const BACKUP_AUDIT_LOG_KEY_PREFIX = 'ks_billing_backup_audit_v1';

export type BackupAuditAction =
  | 'backup_export_json'
  | 'backup_export_csv'
  | 'backup_restore'
  | 'gst_export'
  | 'tally_export'
  | 'eway_export';

export interface BackupExportRestoreAuditEntry {
  id: string;
  businessId: string;
  action: BackupAuditAction;
  who: string;
  actorRole: PlatformRole;
  when: string;
  scope: string;
  checksumSha256?: string;
}

export interface KsBusinessBackupPayload {
  schema: typeof BUSINESS_BACKUP_SCHEMA;
  schemaVersion: 1;
  exportedAt: string;
  checksumAlgorithm: 'SHA-256';
  checksumSha256: string;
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
  checksumVerified?: boolean;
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
    movementCount: number;
    customerLedgerCount: number;
    vendorLedgerCount: number;
  };
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/**
 * Deterministic, synchronous FIPS 180-4 SHA-256 hex digest (works offline in browser & Node).
 */
export function computeSha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((val) => val.toString(16).padStart(8, '0'))
    .join('');
}

export function computeBackupPayloadChecksum(
  payload: Omit<KsBusinessBackupPayload, 'checksumAlgorithm' | 'checksumSha256'>,
): string {
  return computeSha256Hex(
    JSON.stringify({
      schema: payload.schema,
      schemaVersion: payload.schemaVersion,
      exportedAt: payload.exportedAt,
      storeId: payload.storeId,
      storeName: payload.storeName,
      businessId: payload.businessId,
      businessName: payload.businessName,
      gstType: payload.gstType,
      data: payload.data,
    }),
  );
}

export function loadBackupAuditLogs(
  businessId: string,
  storage?: StorageLike,
): BackupExportRestoreAuditEntry[] {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(`${BACKUP_AUDIT_LOG_KEY_PREFIX}:${businessId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((e): e is BackupExportRestoreAuditEntry => Boolean(e && e.businessId === businessId))
      : [];
  } catch {
    return [];
  }
}

export function appendBackupAuditLog(
  entry: Omit<BackupExportRestoreAuditEntry, 'id' | 'when'> & { when?: string },
  storage?: StorageLike,
): BackupExportRestoreAuditEntry {
  const fullEntry: BackupExportRestoreAuditEntry = {
    id: `bk-aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    businessId: entry.businessId,
    action: entry.action,
    who: entry.who.trim() || entry.actorRole,
    actorRole: entry.actorRole,
    when: entry.when ?? new Date().toISOString(),
    scope: entry.scope,
    checksumSha256: entry.checksumSha256,
  };
  try {
    const existing = loadBackupAuditLogs(entry.businessId, storage);
    const next = [fullEntry, ...existing].slice(0, 100);
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(`${BACKUP_AUDIT_LOG_KEY_PREFIX}:${entry.businessId}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return fullEntry;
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
  options?: {
    exportedAt?: string;
    storage?: StorageLike;
    recordTimestamp?: boolean;
    actorName?: string;
    actorRole?: PlatformRole;
  },
): { payload: KsBusinessBackupPayload; jsonText: string } {
  const unit =
    input.store.businessUnits.find((b) => b.businessId === input.businessId) ??
    input.store.businessUnits[0];
  const businessName = input.settings?.businessName || unit?.name || input.businessId;
  const gstType = unit?.gstType ?? 'without_gst';
  const exportedAt = options?.exportedAt || new Date().toISOString();

  const unsignedPayload: Omit<
    KsBusinessBackupPayload,
    'checksumAlgorithm' | 'checksumSha256'
  > = {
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

  const checksumSha256 = computeBackupPayloadChecksum(unsignedPayload);
  const payload: KsBusinessBackupPayload = {
    ...unsignedPayload,
    checksumAlgorithm: 'SHA-256',
    checksumSha256,
  };

  if (options?.recordTimestamp !== false) {
    recordBackupTimestamp(input.businessId, exportedAt, options?.storage);
    appendBackupAuditLog(
      {
        businessId: input.businessId,
        action: 'backup_export_json',
        who: options?.actorName || options?.actorRole || 'Shop Admin',
        actorRole: options?.actorRole ?? 'admin',
        when: exportedAt,
        scope: `JSON Backup: ${businessName} (${payload.data.items.length} items, ${payload.data.invoices.length} invoices, ${payload.data.customers.length} customers, ${payload.data.vendors.length} vendors)`,
        checksumSha256,
      },
      options?.storage,
    );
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
  const expectedChecksum = computeBackupPayloadChecksum({
    schema: payload.schema,
    schemaVersion: payload.schemaVersion,
    exportedAt: payload.exportedAt,
    storeId: payload.storeId,
    storeName: payload.storeName,
    businessId: payload.businessId,
    businessName: payload.businessName,
    gstType: payload.gstType,
    data: payload.data,
  });
  if (!payload.checksumSha256 || payload.checksumSha256 !== expectedChecksum) {
    return {
      valid: false,
      checksumVerified: false,
      error:
        'Backup checksum verification failed (SHA-256 mismatch or missing checksum). File may be corrupted or modified.',
      currentLatestIso: latestIso,
      currentLatestMs: latestMs,
      isOlderThanCurrent: false,
    };
  }

  const isOlderThanCurrent = latestMs !== null && exportedAtMs < latestMs;
  const warningMessage = isOlderThanCurrent
    ? `This backup is older than current/latest data (Backup: ${payload.exportedAt}, Current latest: ${latestIso}). Confirm explicit override if you still want to overwrite newer work.`
    : undefined;

  return {
    valid: true,
    checksumVerified: true,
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
      movementCount: Array.isArray(payload.data.movements)
        ? payload.data.movements.length
        : 0,
      customerLedgerCount: Array.isArray(payload.data.customerLedger)
        ? payload.data.customerLedger.length
        : 0,
      vendorLedgerCount: Array.isArray(payload.data.vendorLedger)
        ? payload.data.vendorLedger.length
        : 0,
    },
  };
}

export interface RestoreBackupDependencies {
  activeStoreId: string;
  activeBusinessId: string;
  activeBusinessName: string;
  actorName?: string;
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
  appendBackupAuditLog(
    {
      businessId: bizId,
      action: 'backup_restore',
      who: deps.actorName || deps.actorRole,
      actorRole: deps.actorRole,
      scope: `Restore (${deps.allowOlderOverride ? 'override older' : 'verified'}): ${normalizedPayload.businessName} (${normalizedPayload.data.items.length} items, ${normalizedPayload.data.invoices.length} invoices, ${normalizedPayload.data.customers.length} customers, ${normalizedPayload.data.vendors.length} vendors)`,
      checksumSha256: normalizedPayload.checksumSha256,
    },
    deps.storage,
  );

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
  actorName?: string;
  actorRole?: PlatformRole;
  recordAudit?: boolean;
  storage?: StorageLike;
}): {
  invoicesCsv: string;
  itemsCsv: string;
  partiesCsv: string;
} {
  const bizInvoices = scopeToBusiness(params.invoices, params.businessId);
  const bizItems = scopeToBusiness(params.items, params.businessId);
  const bizCustomers = scopeToBusiness(params.customers, params.businessId);
  const bizVendors = scopeToBusiness(params.vendors, params.businessId);
  if (params.recordAudit) {
    appendBackupAuditLog(
      {
        businessId: params.businessId,
        action: 'backup_export_csv',
        who: params.actorName || params.actorRole || 'Shop Admin',
        actorRole: params.actorRole ?? 'admin',
        scope: `CSV Export: ${params.businessName} (${bizInvoices.length} invoices, ${bizItems.length} items, ${bizCustomers.length + bizVendors.length} parties)`,
      },
      params.storage,
    );
  }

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
