import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { VendorLedgerEntry } from '../types/directory';
import { ManagedProduct, PurchaseBill, StockMovement } from '../types/inventory';
import {
  applyCatalogSelectionOrMergeRow,
  applyRackCodeToRows,
  collectStoreRackOptions,
  countPdfPagesInBuffer,
  mergeConflictingRowIntoExisting,
  parseBulkVendorLinesToRows,
  saveVendorBillImportIdempotent,
  searchBusinessCatalogItems,
} from './vendorBillImporter';

function makeManagedProduct(overrides: Partial<ManagedProduct> = {}): ManagedProduct {
  return {
    id: overrides.id ?? 'prod-1',
    businessId: overrides.businessId ?? 'biz-gst',
    plu: overrides.plu ?? '101',
    shortcutCode: overrides.shortcutCode ?? 'RICE',
    sku: overrides.sku ?? 'SKU-101',
    barcode: overrides.barcode ?? '890101',
    name: overrides.name ?? 'Ponni Rice 25kg',
    shortName: overrides.shortName ?? 'Ponni Rice',
    tamilName: overrides.tamilName ?? 'பொன்னி அரிசி',
    categoryId: overrides.categoryId ?? 'groceries',
    price: overrides.price ?? 1450,
    purchasePrice: overrides.purchasePrice ?? 1200,
    taxRate: overrides.taxRate ?? 5,
    unit: overrides.unit ?? 'Bag',
    stock: overrides.stock ?? 10,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
    minStock: 2,
    brand: 'Royal',
    rackNumber: overrides.rackNumber ?? 'R-A1',
    marginType: 'percent',
    marginValue: 17,
    gstMode: 'exclusive',
    description: '',
    status: overrides.status ?? 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('Bulk paste "Split into rows" parses TSV, CSV, unstructured lines, and flags ambiguous rows without blocking', () => {
  const pasted = [
    'Item Name\tQty\tRate\tGST',
    'Ponni Rice 25kg\t10\t1200\t5%',
    'Toor Dal 1kg, 5, 140, 5',
    'Cooking Oil 1L 12 135 5%',
    'Mystery Loose Item UnknownPrice',
  ].join('\n');

  const rows = parseBulkVendorLinesToRows(pasted);
  assert.equal(rows.length, 4);

  assert.equal(rows[0].itemName, 'Ponni Rice 25kg');
  assert.equal(rows[0].qty, 10);
  assert.equal(rows[0].purchaseRate, 1200);
  assert.equal(rows[0].gstRate, 5);
  assert.equal(rows[0].ambiguous, false);

  assert.equal(rows[1].itemName, 'Toor Dal 1kg');
  assert.equal(rows[1].qty, 5);
  assert.equal(rows[1].purchaseRate, 140);
  assert.equal(rows[1].ambiguous, false);

  assert.equal(rows[2].itemName, 'Cooking Oil 1L');
  assert.equal(rows[2].qty, 12);
  assert.equal(rows[2].purchaseRate, 135);
  assert.equal(rows[2].gstRate, 5);

  assert.equal(rows[3].itemName, 'Mystery Loose Item UnknownPrice');
  assert.equal(rows[3].ambiguous, true);
  assert.ok(rows[3].ambiguousReason);
});

test('Catalog autocomplete and rack master strictly isolate With-GST vs Without-GST businesses', () => {
  const pGst = makeManagedProduct({
    id: 'p-gst',
    businessId: 'biz-gst',
    name: 'Dairy Milk Silk',
    rackNumber: 'GST-R1',
  });
  const pNoGst = makeManagedProduct({
    id: 'p-nogst',
    businessId: 'biz-nogst',
    name: 'Sugar Loose 50kg',
    rackNumber: 'NOGST-R9',
  });

  const gstMatches = searchBusinessCatalogItems([pGst, pNoGst], 'biz-gst', 'Sugar');
  assert.equal(gstMatches.length, 0);
  const noGstMatches = searchBusinessCatalogItems([pGst, pNoGst], 'biz-nogst', 'Sugar');
  assert.equal(noGstMatches.length, 1);

  const gstRacks = collectStoreRackOptions([pGst, pNoGst], [], 'biz-gst');
  assert.deepEqual(gstRacks, ['GST-R1']);
});

test('Duplicate item selection increments qty with Undo, and different rate offers split or merge', () => {
  const rice = makeManagedProduct({
    id: 'p-rice',
    businessId: 'biz-gst',
    name: 'Ponni Rice 25kg',
    purchasePrice: 1200,
    taxRate: 5,
    rackNumber: 'R-A1',
  });

  // Initial row already mapped to Rice qty 4 @ 1200
  const firstRes = applyCatalogSelectionOrMergeRow({
    rows: [],
    product: rice,
    businessId: 'biz-gst',
    qtyToAdd: 4,
  });
  assert.equal(firstRes.rows.length, 1);
  assert.equal(firstRes.rows[0].qty, 4);

  // Add second blank row and select same Rice at same rate/GST -> merges qty to 7 + provides Undo
  const secondAdd = applyCatalogSelectionOrMergeRow({
    rows: [
      ...firstRes.rows,
      {
        id: 'row-2',
        itemName: 'Ponni',
        qty: 3,
        unit: 'Bag',
        purchaseRate: 1200,
        gstRate: 5,
        taxInclusive: false,
        rackNumber: '',
        hsnCode: '',
        barcode: '',
        note: '',
        ambiguous: false,
      },
    ],
    targetRowId: 'row-2',
    product: rice,
    businessId: 'biz-gst',
    qtyToAdd: 3,
  });
  assert.equal(secondAdd.merged, true);
  assert.equal(secondAdd.rows.length, 1);
  assert.equal(secondAdd.rows[0].qty, 7);
  assert.ok(secondAdd.undoSnapshot);

  // Undo restores 2 separate rows with qty 4 and 3
  const restored = secondAdd.undoSnapshot!.prevRows;
  assert.equal(restored.length, 2);
  assert.equal(restored[0].qty, 4);

  // Different purchase rate triggers split/merge choice without silent overwrite
  const diffRate = applyCatalogSelectionOrMergeRow({
    rows: [
      ...firstRes.rows,
      {
        id: 'row-diff',
        itemName: 'Ponni Rice 25kg',
        qty: 2,
        unit: 'Bag',
        purchaseRate: 1280,
        gstRate: 5,
        taxInclusive: false,
        rackNumber: '',
        hsnCode: '',
        barcode: '',
        note: '',
        ambiguous: false,
      },
    ],
    targetRowId: 'row-diff',
    product: rice,
    businessId: 'biz-gst',
    qtyToAdd: 2,
    purchaseRateOverride: 1280,
  });
  assert.equal(diffRate.merged, false);
  assert.equal(diffRate.requiresRateSplitChoice, true);
  assert.equal(diffRate.rows.length, 2);

  const mergedExplicit = mergeConflictingRowIntoExisting({
    rows: diffRate.rows,
    sourceRowId: 'row-diff',
    targetRowId: firstRes.rows[0].id,
  });
  assert.equal(mergedExplicit.rows.length, 1);
  assert.equal(mergedExplicit.rows[0].qty, 6);
});

test('Optional rack code + Apply to all + Idempotent save prevents duplicate stock additions and isolates GST/Non-GST', () => {
  const riceGst = makeManagedProduct({
    id: 'p-rice-gst',
    businessId: 'biz-gst',
    name: 'Ponni Rice 25kg',
    stock: 10,
    rackNumber: '',
  });
  const riceNoGst = makeManagedProduct({
    id: 'p-rice-nogst',
    businessId: 'biz-nogst',
    name: 'Ponni Rice 25kg',
    stock: 5,
    rackNumber: '',
  });

  // Save WITHOUT any rack code (optional) -> succeeds cleanly
  const firstSave = saveVendorBillImportIdempotent({
    input: {
      businessId: 'biz-gst',
      vendorId: 'v-1',
      vendorName: 'Sri Traders',
      vendorPhone: '9876543210',
      vendorGstin: '33AAA1111A1Z5',
      billNumber: 'VB-1001',
      billDate: '2026-12-29',
      pricingModeUsed: 'margin',
      importSubmissionKey: 'sub-key-1',
      rows: [
        {
          id: 'r1',
          productId: 'p-rice-gst',
          itemName: 'Ponni Rice 25kg',
          qty: 5,
          unit: 'Bag',
          purchaseRate: 1200,
          gstRate: 5,
          taxInclusive: false,
          rackNumber: '',
          hsnCode: '1006',
          barcode: '',
          note: '',
          ambiguous: false,
        },
      ],
    },
    items: [riceGst, riceNoGst],
    movements: [] as StockMovement[],
    bills: [] as PurchaseBill[],
    vendorLedger: [] as VendorLedgerEntry[],
    actorName: 'Admin',
  });

  assert.equal(firstSave.ok, true);
  assert.equal(firstSave.items.find((p) => p.id === 'p-rice-gst')?.stock, 15);
  assert.equal(firstSave.items.find((p) => p.id === 'p-rice-nogst')?.stock, 5);
  assert.equal(firstSave.bills.length, 1);
  assert.equal(firstSave.vendorLedger.length, 1);

  // Re-submitting exact same vendor bill -> blocked idempotently (stock remains 15, NOT 20!)
  const dupAttempt = saveVendorBillImportIdempotent({
    input: {
      businessId: 'biz-gst',
      vendorId: 'v-1',
      vendorName: 'Sri Traders',
      vendorPhone: '9876543210',
      vendorGstin: '33AAA1111A1Z5',
      billNumber: 'VB-1001',
      billDate: '2026-12-29',
      pricingModeUsed: 'margin',
      importSubmissionKey: 'sub-key-2',
      rows: [
        {
          id: 'r1-dup',
          productId: 'p-rice-gst',
          itemName: 'Ponni Rice 25kg',
          qty: 5,
          unit: 'Bag',
          purchaseRate: 1200,
          gstRate: 5,
          taxInclusive: false,
          rackNumber: '',
          hsnCode: '1006',
          barcode: '',
          note: '',
          ambiguous: false,
        },
      ],
    },
    items: firstSave.items,
    movements: firstSave.movements,
    bills: firstSave.bills,
    vendorLedger: firstSave.vendorLedger,
    actorName: 'Admin',
  });

  assert.equal(dupAttempt.ok, false);
  assert.equal(dupAttempt.duplicateBlocked, true);
  assert.equal(dupAttempt.items.find((p) => p.id === 'p-rice-gst')?.stock, 15);

  // Same bill number on Without-GST business stays completely isolated + Apply to all rack works
  const appliedRackRows = applyRackCodeToRows(
    [
      {
        id: 'r-nogst',
        productId: 'p-rice-nogst',
        itemName: 'Ponni Rice 25kg',
        qty: 4,
        unit: 'Bag',
        purchaseRate: 1150,
        gstRate: 0,
        taxInclusive: false,
        rackNumber: '',
        hsnCode: '',
        barcode: '',
        note: '',
        ambiguous: false,
      },
    ],
    'BIN-B2',
  );

  const noGstSave = saveVendorBillImportIdempotent({
    input: {
      businessId: 'biz-nogst',
      vendorId: 'v-1',
      vendorName: 'Sri Traders',
      vendorPhone: '9876543210',
      vendorGstin: '',
      billNumber: 'VB-1001',
      billDate: '2026-12-29',
      pricingModeUsed: 'margin',
      importSubmissionKey: 'sub-key-nogst',
      rows: appliedRackRows,
    },
    items: firstSave.items,
    movements: firstSave.movements,
    bills: firstSave.bills,
    vendorLedger: firstSave.vendorLedger,
    actorName: 'Admin',
  });

  assert.equal(noGstSave.ok, true);
  assert.equal(noGstSave.items.find((p) => p.id === 'p-rice-nogst')?.stock, 9);
  assert.equal(noGstSave.items.find((p) => p.id === 'p-rice-nogst')?.rackNumber, 'BIN-B2');
  assert.equal(noGstSave.items.find((p) => p.id === 'p-rice-gst')?.stock, 15);
});

test('Multi-page PDF page counter reads PDF buffers accurately and preview DB avoids localStorage', () => {
  const samplePdf = new TextEncoder().encode(
    '%PDF-1.4\n1 0 obj << /Type /Pages /Count 3 >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj\n4 0 obj << /Type /Page >> endobj',
  );
  assert.equal(countPdfPagesInBuffer(samplePdf), 3);

  const previewDbSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/vendorBillPreviewDb.ts'),
    'utf8',
  );
  assert.doesNotMatch(previewDbSrc, /localStorage/);
  assert.match(previewDbSrc, /KsBillingDexieDb/);
  assert.match(previewDbSrc, /URL\.createObjectURL/);
});
