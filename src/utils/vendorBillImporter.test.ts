import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { VendorBillImporterModal } from '../components/inventory/VendorBillImporterModal';
import { VendorLedgerEntry } from '../types/directory';
import { ManagedProduct, PurchaseBill, StockMovement } from '../types/inventory';
import {
  VENDOR_IMPORTER_MIN_WIDTH_PX,
  applyCatalogSelectionOrMergeRow,
  applyRackCodeToRows,
  collectStoreRackOptions,
  countPdfPagesInBuffer,
  formatOcrSelectableOutput,
  isVendorImporterSupportedViewport,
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

test('Vendor Bill OCR importer is restricted to PC & Tablet viewports (>=768px) with clear mobile message and no mobile tabs', () => {
  assert.equal(VENDOR_IMPORTER_MIN_WIDTH_PX, 768);
  assert.equal(isVendorImporterSupportedViewport(390), false);
  assert.equal(isVendorImporterSupportedViewport(767), false);
  assert.equal(isVendorImporterSupportedViewport(768), true);
  assert.equal(isVendorImporterSupportedViewport(1280), true);

  // Simulate mobile viewport via temporary global window override during renderToString
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: { innerWidth: number } }).window = { innerWidth: 390 };
  try {
    const mobileHtml = renderToString(
      React.createElement(VendorBillImporterModal, {
        isOpen: true,
        businessId: 'biz-gst',
        pricingMode: 'margin',
        products: [],
        vendors: [],
        existingBills: [],
        isGstBusiness: true,
        onQuickAddVendor: () => ({
          id: 'v1',
          role: 'vendor' as const,
          vendorType: 'GST' as const,
          name: 'Test',
          phone: '',
          gstin: '',
          creditPeriodDays: 15,
          openingBalance: 0,
          status: 'active' as const,
          createdAt: '',
          createdBy: 'Admin',
          updatedAt: '',
          updatedBy: 'Admin',
        }),
        onImportAndConfirm: () => ({ ok: true }),
        onClose: () => {},
      }),
    );
    assert.match(mobileHtml, /Supported on PC &amp; Tablet only|Supported on PC & Tablet only/);
    assert.doesNotMatch(mobileHtml, /importer-mobile-tabs/);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }

  // Desktop viewport renders side-by-side preview + selectable OCR box + entry table
  (globalThis as { window?: { innerWidth: number } }).window = { innerWidth: 1280 };
  try {
    const pcHtml = renderToString(
      React.createElement(VendorBillImporterModal, {
        isOpen: true,
        businessId: 'biz-gst',
        pricingMode: 'margin',
        products: [makeManagedProduct()],
        vendors: [],
        existingBills: [],
        isGstBusiness: true,
        onQuickAddVendor: () => ({
          id: 'v1',
          role: 'vendor' as const,
          vendorType: 'GST' as const,
          name: 'Test',
          phone: '',
          gstin: '',
          creditPeriodDays: 15,
          openingBalance: 0,
          status: 'active' as const,
          createdAt: '',
          createdBy: 'Admin',
          updatedAt: '',
          updatedBy: 'Admin',
        }),
        onImportAndConfirm: () => ({ ok: true }),
        onClose: () => {},
      }),
    );
    assert.match(pcHtml, /importer-preview-panel/);
    assert.match(pcHtml, /importer-ocr-raw-text/);
    assert.match(pcHtml, /importer-entry-panel/);
    assert.doesNotMatch(pcHtml, /importer-mobile-tabs/);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('OCR raw text formatting produces copy-pasteable text ONLY with zero auto-fill into rows', () => {
  const ocrOut = formatOcrSelectableOutput(
    'Ponni Rice 25kg  10  1200  5%\r\nToor Dal 1kg  5  140  5%\r\n',
  );
  assert.equal(ocrOut.autoFilledRowsCount, 0);
  assert.deepEqual(ocrOut.lines, [
    'Ponni Rice 25kg  10  1200  5%',
    'Toor Dal 1kg  5  140  5%',
  ]);
  assert.match(ocrOut.rawText, /Ponni Rice 25kg/);

  const modalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/inventory/VendorBillImporterModal.tsx'),
    'utf8',
  );
  // OCR handler sets only ocrRawText and never calls setRows
  const ocrFnMatch = /const handleRunRawOcr =[\s\S]*?const handleCopyText/.exec(modalSrc);
  assert.ok(ocrFnMatch);
  assert.match(ocrFnMatch[0], /setOcrRawText/);
  assert.doesNotMatch(ocrFnMatch[0], /setRows/);
});

test('Bulk paste "Split into rows", catalog autocomplete scoping, duplicate qty merge, optional rack, and idempotent save', () => {
  const pasted = [
    'Item Name\tQty\tRate\tGST',
    'Ponni Rice 25kg\t10\t1200\t5%',
    'Toor Dal 1kg, 5, 140, 5',
    'Mystery Item Unknown',
  ].join('\n');
  const parsed = parseBulkVendorLinesToRows(pasted);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].ambiguous, false);
  assert.equal(parsed[2].ambiguous, true);

  const pGst = makeManagedProduct({
    id: 'p-gst',
    businessId: 'biz-gst',
    name: 'Ponni Rice 25kg',
    stock: 10,
    rackNumber: 'GST-R1',
  });
  const pNoGst = makeManagedProduct({
    id: 'p-nogst',
    businessId: 'biz-nogst',
    name: 'Sugar Loose 50kg',
    stock: 5,
    rackNumber: 'NOGST-R9',
  });
  assert.equal(searchBusinessCatalogItems([pGst, pNoGst], 'biz-gst', 'Sugar').length, 0);
  assert.deepEqual(collectStoreRackOptions([pGst, pNoGst], [], 'biz-gst'), ['GST-R1']);

  const first = applyCatalogSelectionOrMergeRow({
    rows: [],
    product: pGst,
    businessId: 'biz-gst',
    qtyToAdd: 4,
  });
  const secondMerge = applyCatalogSelectionOrMergeRow({
    rows: [
      ...first.rows,
      {
        id: 'row-dup',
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
    targetRowId: 'row-dup',
    product: pGst,
    businessId: 'biz-gst',
    qtyToAdd: 3,
  });
  assert.equal(secondMerge.merged, true);
  assert.equal(secondMerge.rows[0].qty, 7);

  const diffSplit = mergeConflictingRowIntoExisting({
    rows: secondMerge.rows,
    sourceRowId: 'missing',
    targetRowId: secondMerge.rows[0].id,
  });
  assert.equal(diffSplit.rows.length, 1);

  const save1 = saveVendorBillImportIdempotent({
    input: {
      businessId: 'biz-gst',
      vendorId: 'v-1',
      vendorName: 'Sri Traders',
      vendorPhone: '9876543210',
      vendorGstin: '33AAA1111A1Z5',
      billNumber: 'VB-2001',
      billDate: '2026-12-29',
      pricingModeUsed: 'margin',
      importSubmissionKey: 'key-1',
      rows: applyRackCodeToRows(secondMerge.rows, ''), // Optional blank rack allowed
    },
    items: [pGst, pNoGst],
    movements: [] as StockMovement[],
    bills: [] as PurchaseBill[],
    vendorLedger: [] as VendorLedgerEntry[],
    actorName: 'Admin',
  });
  assert.equal(save1.ok, true);
  assert.equal(save1.items.find((p) => p.id === 'p-gst')?.stock, 17);
  assert.equal(save1.items.find((p) => p.id === 'p-nogst')?.stock, 5);

  // Duplicate bill blocked idempotently -> stock stays 17
  const dupSave = saveVendorBillImportIdempotent({
    input: {
      businessId: 'biz-gst',
      vendorId: 'v-1',
      vendorName: 'Sri Traders',
      vendorPhone: '9876543210',
      vendorGstin: '33AAA1111A1Z5',
      billNumber: 'VB-2001',
      billDate: '2026-12-29',
      pricingModeUsed: 'margin',
      importSubmissionKey: 'key-2',
      rows: secondMerge.rows,
    },
    items: save1.items,
    movements: save1.movements,
    bills: save1.bills,
    vendorLedger: save1.vendorLedger,
    actorName: 'Admin',
  });
  assert.equal(dupSave.ok, false);
  assert.equal(dupSave.duplicateBlocked, true);
  assert.equal(dupSave.items.find((p) => p.id === 'p-gst')?.stock, 17);

  // PDF multi-page counter & IndexedDB-only check
  const samplePdf = new TextEncoder().encode(
    '%PDF-1.4\n1 0 obj << /Type /Pages /Count 2 >> endobj\n2 0 obj << /Type /Page >> endobj\n3 0 obj << /Type /Page >> endobj',
  );
  assert.equal(countPdfPagesInBuffer(samplePdf), 2);
  const previewDbSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/vendorBillPreviewDb.ts'),
    'utf8',
  );
  assert.doesNotMatch(previewDbSrc, /localStorage/);
});
