import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createInitialPlatformState } from '../data/platformSeed';
import { MemoryStorage } from '../repositories/localBillingRepository';
import { CompletedBill } from '../types/billing';
import { CustomerRecord, VendorRecord } from '../types/directory';
import { ManagedProduct } from '../types/inventory';
import { createDefaultAdminSettings } from './adminSettings';
import {
  BUSINESS_BACKUP_SCHEMA,
  BusinessBackupStateInput,
  KsBusinessBackupPayload,
  computeSha256Hex,
  createBusinessJsonBackup,
  generateBusinessSpreadsheetCsvs,
  inspectBusinessBackupJson,
  loadBackupAuditLogs,
  loadRecordedBackupTimestamp,
  mergeRestoredBusinessSettings,
  restoreBusinessBackupFromJson,
} from './databaseBackup';

function makeProduct(businessId: string, id: string, name: string, updatedAt: string): ManagedProduct {
  return {
    id,
    businessId,
    plu: '1',
    shortcutCode: 'ITM',
    sku: `SKU-${id}`,
    barcode: '',
    name,
    shortName: name,
    tamilName: '',
    categoryId: 'accessories',
    price: 250,
    taxRate: 18,
    unit: 'pcs',
    stock: 20,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
    purchasePrice: 180,
    minStock: 2,
    brand: '',
    rackNumber: '',
    marginType: 'percent',
    marginValue: 25,
    gstMode: 'exclusive',
    description: '',
    status: 'active',
    createdAt: updatedAt,
    updatedAt,
  };
}

function makeInvoice(businessId: string, invNo: string, createdAt: string): CompletedBill {
  return {
    id: `bill-${invNo}`,
    businessId,
    invoiceNumber: invNo,
    createdAt,
    customer: { id: 'c1', name: 'Walk-in', phone: '', type: 'Cash Bill' },
    items: [],
    summary: {
      itemCount: 1,
      totalQty: 1,
      subtotal: 250,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: 250,
      taxTotal: 0,
      rawGrandTotal: 250,
      roundOff: 0,
      grandTotal: 250,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: false,
    paymentMethod: 'Cash',
    amountTendered: 250,
    changeDue: 0,
    note: '',
    modeUsed: 'normal',
    status: 'Confirmed',
  };
}

function makeCustomer(businessId: string, id: string, name: string, ts: string): CustomerRecord {
  return {
    id,
    businessId,
    role: 'customer',
    name,
    phone: '9840011223',
    openingBalance: 0,
    status: 'active',
    customerType: 'Retail',
    creditLimit: 5000,
    preferredLanguage: 'English',
    whatsappOptIn: true,
    createdAt: ts,
    createdBy: 'Admin',
    updatedAt: ts,
    updatedBy: 'Admin',
  };
}

function makeVendor(businessId: string, id: string, name: string, ts: string): VendorRecord {
  return {
    id,
    businessId,
    role: 'vendor',
    name,
    phone: '9840044556',
    openingBalance: 0,
    status: 'active',
    vendorType: 'GST',
    creditPeriodDays: 15,
    createdAt: ts,
    createdBy: 'Admin',
    updatedAt: ts,
    updatedBy: 'Admin',
  };
}

function makeBackupInput(params: {
  businessId: string;
  ts: string;
  items?: ManagedProduct[];
  invoices?: CompletedBill[];
  customers?: CustomerRecord[];
  vendors?: VendorRecord[];
}): BusinessBackupStateInput {
  const seed = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));
  const store = seed.stores.find((s) => s.id === 'store-murugan-ent')!;
  const adminSettings = createDefaultAdminSettings();
  const bizSettings = {
    ...Object.values(adminSettings.businesses)[0],
    businessId: params.businessId,
    businessName:
      params.businessId === 'biz-ks-electronics'
        ? 'KS Electronics & Systems'
        : 'KS Retail & Supermart',
    updatedAt: params.ts,
  };

  return {
    store,
    businessId: params.businessId,
    invoiceCounter: 10,
    settings: bizSettings,
    items: params.items ?? [makeProduct(params.businessId, 'itm-1', 'USB Keyboard', params.ts)],
    movements: [],
    invoices: params.invoices ?? [makeInvoice(params.businessId, 'INV-100', params.ts)],
    heldBills: [],
    physicalCounts: [],
    purchaseBills: [],
    vendors: params.vendors ?? [makeVendor(params.businessId, 'v-1', 'Vendor One', params.ts)],
    vendorLedger: [],
    offlineOcrQueue: [],
    customers:
      params.customers ?? [makeCustomer(params.businessId, 'c-1', 'Customer One', params.ts)],
    customerLedger: [],
    auditLogs: [],
  };
}

test('JSON + CSV/Excel export includes schema, timestamp, storeId and strictly isolates With-GST vs Without-GST businesses', () => {
  const mem = new MemoryStorage();
  const bizGst = 'biz-ks-electronics';
  const bizNonGst = 'biz-ks-supermart';
  const ts = '2026-12-17T10:00:00.000Z';

  // Intentionally include foreign business records in memory arrays to confirm export filters them out
  const input = makeBackupInput({
    businessId: bizGst,
    ts,
    items: [
      makeProduct(bizGst, 'p-gst', 'GST Router', ts),
      makeProduct(bizNonGst, 'p-nongst', 'Non-GST Soap', ts),
    ],
    invoices: [
      makeInvoice(bizGst, 'GST-001', ts),
      makeInvoice(bizNonGst, 'NONGST-001', ts),
    ],
    customers: [
      makeCustomer(bizGst, 'c-gst', 'GST Buyer', ts),
      makeCustomer(bizNonGst, 'c-nongst', 'Counter Buyer', ts),
    ],
    vendors: [
      makeVendor(bizGst, 'v-gst', 'GST Supplier', ts),
      makeVendor(bizNonGst, 'v-nongst', 'Counter Supplier', ts),
    ],
  });

  const { payload, jsonText } = createBusinessJsonBackup(input, {
    exportedAt: ts,
    storage: mem,
  });

  assert.equal(payload.schema, BUSINESS_BACKUP_SCHEMA);
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.exportedAt, ts);
  assert.equal(payload.storeId, 'store-murugan-ent');
  assert.equal(payload.businessId, bizGst);
  assert.equal(payload.data.items.length, 1);
  assert.equal(payload.data.items[0].name, 'GST Router');
  assert.equal(payload.data.invoices.length, 1);
  assert.equal(payload.data.invoices[0].invoiceNumber, 'GST-001');
  assert.equal(payload.data.customers.length, 1);
  assert.equal(payload.data.vendors.length, 1);
  assert.equal(loadRecordedBackupTimestamp(bizGst, mem), ts);

  const csvs = generateBusinessSpreadsheetCsvs({
    businessId: bizGst,
    businessName: 'KS Electronics & Systems',
    invoices: input.invoices,
    items: input.items,
    customers: input.customers,
    vendors: input.vendors,
  });
  assert.match(csvs.invoicesCsv, /GST-001/);
  assert.doesNotMatch(csvs.invoicesCsv, /NONGST-001/);
  assert.match(csvs.itemsCsv, /GST Router/);
  assert.doesNotMatch(csvs.itemsCsv, /Non-GST Soap/);
  assert.match(csvs.partiesCsv, /GST Buyer/);
  assert.doesNotMatch(csvs.partiesCsv, /Counter Buyer/);

  // Attempting to restore GST backup while Without-GST business is active must fail cleanly
  const nonGstCurrent = makeBackupInput({ businessId: bizNonGst, ts: '2026-12-17T08:00:00.000Z' });
  const crossCheck = inspectBusinessBackupJson({
    jsonText,
    activeStoreId: nonGstCurrent.store.id,
    activeBusinessId: bizNonGst,
    activeBusinessName: 'KS Retail & Supermart',
    currentState: nonGstCurrent,
    storage: mem,
  });
  assert.equal(crossCheck.valid, false);
  assert.match(crossCheck.error || '', /Cross-business restore blocked/i);
});

test('Restore allows a newer/latest backup timestamp and rejects Cashier restore', () => {
  const mem = new MemoryStorage();
  const bizId = 'biz-ks-electronics';

  const currentInput = makeBackupInput({
    businessId: bizId,
    ts: '2026-12-17T09:00:00.000Z',
  });
  const newerInput = makeBackupInput({
    businessId: bizId,
    ts: '2026-12-17T18:30:00.000Z',
    items: [makeProduct(bizId, 'itm-new', 'Latest SSD Drive', '2026-12-17T18:30:00.000Z')],
  });

  // Generate backup JSON without writing newer timestamp into mem yet
  const { jsonText: newerJson } = createBusinessJsonBackup(newerInput, {
    exportedAt: '2026-12-17T18:30:00.000Z',
    recordTimestamp: false,
  });

  // Cashier cannot restore
  assert.throws(
    () =>
      restoreBusinessBackupFromJson(newerJson, {
        activeStoreId: currentInput.store.id,
        activeBusinessId: bizId,
        activeBusinessName: 'KS Electronics & Systems',
        actorRole: 'cashier',
        currentState: currentInput,
        storage: mem,
        applyRestoredData: () => {},
      }),
    /Only Shop Admin/i,
  );

  // Admin restores newer backup smoothly
  const captured: KsBusinessBackupPayload[] = [];
  const res = restoreBusinessBackupFromJson(newerJson, {
    activeStoreId: currentInput.store.id,
    activeBusinessId: bizId,
    activeBusinessName: 'KS Electronics & Systems',
    actorRole: 'admin',
    currentState: currentInput,
    storage: mem,
    applyRestoredData: (p) => {
      captured.push(p);
    },
  });

  assert.equal(res.restored, true);
  assert.equal(res.inspection.isOlderThanCurrent, false);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].data.items[0].name, 'Latest SSD Drive');

  const mergedAdmin = mergeRestoredBusinessSettings(
    createDefaultAdminSettings(),
    bizId,
    captured[0].data.settings,
  );
  assert.equal(mergedAdmin.businesses[bizId].businessName, 'KS Electronics & Systems');
});

test('Restore warns and blocks an older backup timestamp unless explicitly overridden, and handles corrupted JSON safely', () => {
  const mem = new MemoryStorage();
  const bizId = 'biz-ks-electronics';

  const currentLatestState = makeBackupInput({
    businessId: bizId,
    ts: '2026-12-17T22:00:00.000Z',
  });
  const staleInput = makeBackupInput({
    businessId: bizId,
    ts: '2026-12-17T11:00:00.000Z',
    items: [makeProduct(bizId, 'itm-old', 'Older Keyboard', '2026-12-17T11:00:00.000Z')],
  });

  const { jsonText: olderJson } = createBusinessJsonBackup(staleInput, {
    exportedAt: '2026-12-17T11:00:00.000Z',
    recordTimestamp: false,
  });

  // Inspection flags older backup cleanly
  const check = inspectBusinessBackupJson({
    jsonText: olderJson,
    activeStoreId: currentLatestState.store.id,
    activeBusinessId: bizId,
    activeBusinessName: 'KS Electronics & Systems',
    currentState: currentLatestState,
    storage: mem,
  });
  assert.equal(check.valid, true);
  assert.equal(check.isOlderThanCurrent, true);
  assert.match(check.warningMessage || '', /older than current\/latest data/i);

  // Restore without override is blocked (zero overwrite)
  let applyCalls = 0;
  const blockedRes = restoreBusinessBackupFromJson(olderJson, {
    activeStoreId: currentLatestState.store.id,
    activeBusinessId: bizId,
    activeBusinessName: 'KS Electronics & Systems',
    actorRole: 'admin',
    currentState: currentLatestState,
    allowOlderOverride: false,
    storage: mem,
    applyRestoredData: () => {
      applyCalls += 1;
    },
  });
  assert.equal(blockedRes.restored, false);
  assert.equal(blockedRes.requiresOverride, true);
  assert.equal(applyCalls, 0);

  // Explicit override restores older backup
  const overrideRes = restoreBusinessBackupFromJson(olderJson, {
    activeStoreId: currentLatestState.store.id,
    activeBusinessId: bizId,
    activeBusinessName: 'KS Electronics & Systems',
    actorRole: 'admin',
    currentState: currentLatestState,
    allowOlderOverride: true,
    storage: mem,
    applyRestoredData: () => {
      applyCalls += 1;
    },
  });
  assert.equal(overrideRes.restored, true);
  assert.equal(applyCalls, 1);

  // Invalid/corrupted JSON fails gracefully without modifying anything
  assert.throws(
    () =>
      restoreBusinessBackupFromJson('{invalid-json', {
        activeStoreId: currentLatestState.store.id,
        activeBusinessId: bizId,
        activeBusinessName: 'KS Electronics & Systems',
        actorRole: 'admin',
        currentState: currentLatestState,
        storage: mem,
        applyRestoredData: () => {
          applyCalls += 1;
        },
      }),
    /Invalid JSON file/i,
  );
  assert.equal(applyCalls, 1);
});

test('Backup attaches FIPS 180-4 SHA-256 checksum, blocks tampered backups, previews counts, and logs audit trail on export & restore', () => {
  const mem = new MemoryStorage();
  const bizId = 'biz-ks-electronics';
  const ts = '2026-12-20T09:00:00.000Z';

  // Confirm pure TS SHA-256 matches Node.js crypto SHA-256 byte-for-byte
  const sampleMsg = 'KS Billing GST Export Checksum Test';
  assert.equal(
    computeSha256Hex(sampleMsg),
    createHash('sha256').update(sampleMsg, 'utf8').digest('hex'),
  );

  const input = makeBackupInput({
    businessId: bizId,
    ts,
    items: [
      makeProduct(bizId, 'p1', 'Item A', ts),
      makeProduct(bizId, 'p2', 'Item B', ts),
    ],
    invoices: [makeInvoice(bizId, 'INV-900', ts)],
  });

  const { payload, jsonText } = createBusinessJsonBackup(input, {
    exportedAt: ts,
    storage: mem,
    actorName: 'Anitha Admin',
    actorRole: 'admin',
  });
  assert.equal(payload.checksumAlgorithm, 'SHA-256');
  assert.equal(payload.checksumSha256.length, 64);

  // Tampered backup data fails SHA-256 verification before restore
  const tampered = JSON.parse(jsonText) as KsBusinessBackupPayload;
  tampered.data.items[0].name = 'Tampered Name';
  const tamperedCheck = inspectBusinessBackupJson({
    jsonText: JSON.stringify(tampered),
    activeStoreId: input.store.id,
    activeBusinessId: bizId,
    activeBusinessName: 'KS Electronics & Systems',
    currentState: input,
    storage: mem,
  });
  assert.equal(tamperedCheck.valid, false);
  assert.equal(tamperedCheck.checksumVerified, false);
  assert.match(tamperedCheck.error || '', /SHA-256 mismatch/i);

  // CSV export writes audit entry
  generateBusinessSpreadsheetCsvs({
    businessId: bizId,
    businessName: 'KS Electronics & Systems',
    invoices: input.invoices,
    items: input.items,
    customers: input.customers,
    vendors: input.vendors,
    actorName: 'Anitha Admin',
    actorRole: 'admin',
    recordAudit: true,
    storage: mem,
  });

  // Restore verifies checksum, provides preview counts, and logs audit entry
  const restoreRes = restoreBusinessBackupFromJson(jsonText, {
    activeStoreId: input.store.id,
    activeBusinessId: bizId,
    activeBusinessName: 'KS Electronics & Systems',
    actorName: 'Anitha Admin',
    actorRole: 'admin',
    currentState: input,
    storage: mem,
    applyRestoredData: () => {},
  });
  assert.equal(restoreRes.restored, true);
  assert.equal(restoreRes.inspection.checksumVerified, true);
  assert.equal(restoreRes.inspection.summary?.itemCount, 2);
  assert.equal(restoreRes.inspection.summary?.invoiceCount, 1);

  const audits = loadBackupAuditLogs(bizId, mem);
  assert.equal(audits.length, 3); // json export + csv export + restore
  assert.equal(audits[0].action, 'backup_restore');
  assert.equal(audits[0].who, 'Anitha Admin');
  assert.ok(audits[0].scope.includes('2 items'));
  assert.equal(audits[1].action, 'backup_export_csv');
  assert.equal(audits[2].action, 'backup_export_json');
});
