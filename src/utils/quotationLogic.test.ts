import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadQuotationsForBusiness,
  saveQuotationsForBusiness,
} from '../services/quotationStore';
import { MemoryStorage } from '../repositories/localBillingRepository';
import { CompletedBill } from '../types/billing';
import { ManagedProduct } from '../types/inventory';
import { createFeatureFlagsForPreset } from './adminSettings';
import { confirmInvoiceWithStockAtomic } from './itemRecipeLogic';
import {
  deleteQuotationRecord,
  markQuotationConverted,
  prepareBillDraftFromQuotation,
  upsertQuotationRecord,
} from './quotationLogic';

function makeProduct(businessId: string, stock = 10): ManagedProduct {
  return {
    id: 'prod-1',
    businessId,
    plu: '1',
    shortcutCode: 'P1',
    sku: 'SKU-P1',
    barcode: '',
    name: 'Laptop Stand',
    shortName: 'Stand',
    tamilName: '',
    categoryId: 'accessories',
    price: 1200,
    taxRate: 18,
    unit: 'PCS',
    stock,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
    hsnCode: '7326',
    purchasePrice: 800,
    minStock: 2,
    brand: '',
    rackNumber: '',
    marginType: 'percent',
    marginValue: 25,
    gstMode: 'exclusive',
    description: '',
    status: 'active',
    createdAt: '2026-12-01',
    updatedAt: '2026-12-01',
  };
}

test('Quotation: create, edit, delete, and strict With-GST vs Without-GST isolation', () => {
  const mem = new MemoryStorage();
  const prod = makeProduct('biz_gst', 15);

  // Create quotation in biz_gst
  const created = upsertQuotationRecord([], {
    businessId: 'biz_gst',
    customer: { id: 'c1', name: 'Rajesh Kumar', phone: '9840011122', type: 'Retail' },
    items: [
      {
        productId: prod.id,
        plu: prod.plu,
        shortcutCode: prod.shortcutCode,
        sku: prod.sku,
        barcode: '',
        name: prod.name,
        shortName: prod.shortName,
        unit: prod.unit,
        rate: prod.price,
        qty: 2,
        discountPercent: 0,
        taxRate: prod.taxRate,
        categoryId: prod.categoryId,
      },
    ],
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: true,
    roundOffEnabled: true,
    note: 'Initial quote',
    actorName: 'Admin',
  });
  assert.equal(created.record.quotationNumber, 'QTN-0001');
  assert.equal(created.record.summary.grandTotal, 2832); // 2400 + 18% GST
  saveQuotationsForBusiness('biz_gst', created.nextList, mem);

  // Edit quotation qty to 3
  const edited = upsertQuotationRecord(loadQuotationsForBusiness('biz_gst', mem), {
    id: created.record.id,
    businessId: 'biz_gst',
    customer: created.record.customer,
    items: [{ ...created.record.items[0], qty: 3 }],
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: true,
    roundOffEnabled: true,
    note: 'Updated qty',
    status: 'Sent',
    actorName: 'Admin',
  });
  assert.equal(edited.nextList.length, 1);
  assert.equal(edited.record.quotationNumber, 'QTN-0001');
  assert.equal(edited.record.summary.grandTotal, 4248);
  assert.equal(edited.record.status, 'Sent');
  saveQuotationsForBusiness('biz_gst', edited.nextList, mem);

  // Without-GST business sees ZERO biz_gst quotations
  assert.equal(loadQuotationsForBusiness('biz_nogst', mem).length, 0);

  // Delete quotation
  const afterDelete = deleteQuotationRecord(edited.nextList, created.record.id);
  assert.equal(afterDelete.length, 0);
});

test('Quotation Convert to Bill loads editable draft with ZERO stock deduction until OK / Save Bill', () => {
  const initialStock = 10;
  const inventoryItem = makeProduct('biz_gst', initialStock);

  const { nextList, record } = upsertQuotationRecord([], {
    businessId: 'biz_gst',
    customer: { id: 'c2', name: 'Anand Stores', phone: '9840099988', type: 'Business' },
    items: [
      {
        productId: inventoryItem.id,
        plu: inventoryItem.plu,
        shortcutCode: inventoryItem.shortcutCode,
        sku: inventoryItem.sku,
        barcode: '',
        name: inventoryItem.name,
        shortName: inventoryItem.shortName,
        unit: inventoryItem.unit,
        rate: inventoryItem.price,
        qty: 4,
        discountPercent: 0,
        taxRate: inventoryItem.taxRate,
        categoryId: inventoryItem.categoryId,
      },
    ],
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: true,
    roundOffEnabled: true,
    note: 'Valid for 15 days',
    actorName: 'Admin',
  });

  // Step 1: Convert to Bill prepares an editable draft; inventoryItem.stock MUST stay 10
  const draft = prepareBillDraftFromQuotation(record);
  assert.equal(draft.sourceQuotationId, record.id);
  assert.equal(draft.items[0].qty, 4);
  assert.equal(inventoryItem.stock, 10);
  assert.equal(record.status, 'Draft');

  // Step 2: Operator edits draft qty from 4 -> 3 before saving (stock still untouched)
  const editedDraftItems = draft.items.map((line) => ({ ...line, qty: 3 }));
  assert.equal(inventoryItem.stock, 10);

  // Step 3: Operator clicks Save Bill / OK -> confirmInvoiceWithStockAtomic deducts 3 cleanly
  const finalizedBill: CompletedBill = {
    id: 'bill-from-qtn',
    businessId: 'biz_gst',
    invoiceNumber: 'KS-2026-0099',
    createdAt: '2026-12-18T12:00:00.000Z',
    customer: draft.customer,
    items: editedDraftItems,
    summary: record.summary,
    billDiscount: draft.billDiscount,
    taxEnabled: draft.taxEnabled,
    paymentMethod: 'Cash',
    amountTendered: record.summary.grandTotal,
    changeDue: 0,
    note: draft.note,
    modeUsed: 'normal',
    status: 'Confirmed',
  };

  const txResult = confirmInvoiceWithStockAtomic({
    businessId: 'biz_gst',
    bill: finalizedBill,
    items: [inventoryItem],
    movements: [],
    featureFlags: createFeatureFlagsForPreset('computer_shop'),
    actorName: 'Admin',
  });

  assert.equal(txResult.items[0].stock, 7); // 10 - 3 deducted only upon Save Bill
  const convertedQuotes = markQuotationConverted(nextList, record.id, finalizedBill.invoiceNumber);
  assert.equal(convertedQuotes[0].status, 'Converted');
  assert.equal(convertedQuotes[0].convertedInvoiceNumber, 'KS-2026-0099');
});
