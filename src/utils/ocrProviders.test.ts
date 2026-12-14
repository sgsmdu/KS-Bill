import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalBillingRepository } from '../repositories/localBillingRepository';
import {
  RawGeminiOcrPayload,
  convertOcrDraftToPurchaseBillInput,
  mapGeminiPayloadToOcrDraft,
  parseInvoiceTextToOcrDraft,
  validateOcrExtraction,
} from './ocrProviders';
import { generateUuid } from './money';
import { confirmPurchaseBillAtomic, savePurchaseBillDraftAtomic } from './purchaseBillLogic';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

test('mapGeminiPayloadToOcrDraft matches by barcode & fuzzy name, flags low confidence, NEVER fabricates barcodes', () => {
  const repo = new LocalBillingRepository(createMemoryStorage());
  const products = repo.listItems('biz-ks-electronics');
  const firstProduct = products[0];

  const payload: RawGeminiOcrPayload = {
    vendorName: 'Southern Electronics Distributors',
    vendorNameConfidence: 0.96,
    vendorGstin: '33AAACS4521M1Z5',
    billNumber: 'SE-2026-881',
    billNumberConfidence: 0.62, // Low confidence!
    billDate: '2026-12-12',
    otherCharges: 50,
    grandTotal: 15000,
    items: [
      {
        name: firstProduct.name,
        barcode: firstProduct.barcode,
        qty: 2,
        unit: 'Nos',
        rate: 1200,
        gstRate: 18,
        lineTotal: 2832,
        rateConfidence: 0.95,
      },
      {
        name: 'Brand New Cat6 Patch Cable 5m',
        // No barcode on bill -> must stay empty!
        qty: 10,
        unit: 'Nos',
        rate: 110.5,
        rateConfidence: 0.55, // Low confidence!
        gstRate: 18,
        lineTotal: 1303.9,
      },
    ],
  };

  const draft = mapGeminiPayloadToOcrDraft(payload, products, {
    method: 'upload',
    sourceLabel: 'supplier_bill.pdf',
  });

  assert.equal(draft.provider, 'gemini');
  assert.ok(draft.lowConfidenceHeaderFields.includes('invoiceNumber'));
  assert.equal(draft.items.length, 2);

  // Row 1 matched existing product
  assert.equal(draft.items[0].matchAction, 'matched');
  assert.equal(draft.items[0].matchedProductId, firstProduct.id);

  // Row 2 is new: NO fabricated barcode, low confidence highlighted, pending setup flags true
  assert.equal(draft.items[1].matchAction, 'create_new');
  assert.equal(draft.items[1].barcode, '');
  assert.equal(draft.items[1].confidence, 'low');
  assert.ok(draft.items[1].lowConfidenceFields.includes('purchasePrice'));
  assert.equal(draft.items[1].pendingSalePrice, true);
  assert.equal(draft.items[1].pendingRack, true);
});

test('parseInvoiceTextToOcrDraft extracts header and line items from offline Tesseract text', () => {
  const repo = new LocalBillingRepository(createMemoryStorage());
  const products = repo.listItems('biz-ks-electronics');

  const rawText = `
    SRI MURUGAN COMPUTERS
    GSTIN: 33AABCS1234F1Z2
    Invoice No: SMC-7721
    Date: 13/12/2026
    Dell Optical Mouse 5 220.00 18% 1298.00
    HDMI Cable 2m 4 150.00 18% 708.00
    Grand Total: 2006.00
  `;

  const draft = parseInvoiceTextToOcrDraft(rawText, products, {
    method: 'camera',
    sourceLabel: 'photo_1.jpg',
    averageConfidence: 82,
  });

  assert.equal(draft.provider, 'tesseract');
  assert.equal(draft.vendorGstin, '33AABCS1234F1Z2');
  assert.equal(draft.invoiceNumber, 'SMC-7721');
  assert.equal(draft.invoiceDate, '2026-12-13');
  assert.equal(draft.declaredInvoiceTotal, 2006);
  assert.ok(draft.items.length >= 2);
  assert.equal(draft.items[0].barcode, ''); // Never fabricated
});

test('validateOcrExtraction flags duplicate vendor bill and total mismatch; convertOcrDraftToPurchaseBillInput preserves pending vs priced lines', () => {
  const repo = new LocalBillingRepository(createMemoryStorage());
  const bizId = 'biz-ks-electronics';
  const products = repo.listItems(bizId);
  const vendor = repo.listVendors(bizId)[0];

  const draft = mapGeminiPayloadToOcrDraft(
    {
      vendorName: vendor.name,
      billNumber: 'DUP-555',
      billDate: '2026-12-13',
      grandTotal: 9999, // Deliberate mismatch with line total!
      items: [
        {
          name: 'USB Desk Lamp',
          qty: 2,
          unit: 'Nos',
          rate: 250,
          gstRate: 0,
          lineTotal: 500,
        },
      ],
    },
    products,
    { method: 'upload', sourceLabel: 'bill.jpg' },
  );
  draft.vendorId = vendor.id;

  // Convert to PurchaseBillDraftInput ("Set later" default -> pendingSalePrice = true)
  const billInput = convertOcrDraftToPurchaseBillInput({
    draft,
    businessId: bizId,
    pricingMode: 'margin',
    products,
    vendorId: vendor.id,
    vendorName: vendor.name,
    vendorPhone: vendor.phone,
    vendorGstin: vendor.gstin || '',
  });
  assert.equal(billInput.lines[0].barcode, '');
  assert.equal(billInput.lines[0].pendingSalePrice, true);
  assert.equal(billInput.lines[0].rackNumber, '');

  // Confirm that bill, then validate another OCR draft with the same bill number
  const confirmed = confirmPurchaseBillAtomic({
    input: billInput,
    items: products,
    movements: repo.listMovements(bizId),
    bills: repo.listPurchaseBills(bizId),
    vendorLedger: repo.listVendorLedger(bizId),
    actorName: 'Admin',
  });

  const warnings = validateOcrExtraction(draft, confirmed.bills);
  assert.ok(warnings.some((w) => w.id === 'warn-duplicate-vendor-bill' && w.severity === 'error'));
  assert.ok(warnings.some((w) => w.id === 'warn-total-mismatch' && w.severity === 'warning'));

  // Saving OCR draft via savePurchaseBillDraftAtomic never mutates stock
  const savedDraft = savePurchaseBillDraftAtomic({
    input: { ...billInput, billNumber: 'DRAFT-NEW-1' },
    bills: confirmed.bills,
    actorName: 'Admin',
  });
  assert.equal(savedDraft.bill.status, 'Draft');
});

test('Offline OCR queue persists scoped per businessId in LocalBillingRepository', () => {
  const repo = new LocalBillingRepository(createMemoryStorage());
  const bizA = 'biz-ks-electronics';
  const bizB = 'biz-ks-supermart';

  const queueItem = {
    id: generateUuid(),
    businessId: bizA,
    createdAt: new Date().toISOString(),
    sourceLabel: 'offline_bill.jpg',
    provider: 'gemini' as const,
    status: 'Queued' as const,
    pages: [{ name: 'offline_bill.jpg', mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AA==' }],
  };

  repo.saveOfflineOcrQueue(bizA, [queueItem]);
  assert.equal(repo.listOfflineOcrQueue(bizA).length, 1);
  assert.equal(repo.listOfflineOcrQueue(bizB).length, 0);
});
