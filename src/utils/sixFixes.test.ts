import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { PayVendorModal } from '../components/inventory/PayVendorModal';
import { PhysicalStockCountView } from '../components/inventory/PhysicalStockCountView';
import { InventoryReportsView } from '../components/inventory/InventoryReportsView';
import { VendorBillImporterModal } from '../components/inventory/VendorBillImporterModal';
import { TouchBillingView } from '../components/TouchBillingView';
import { BusinessFeatureFlags } from '../types/adminSettings';
import { Category, Product } from '../types/billing';
import { VendorRecord } from '../types/directory';
import { ManagedProduct, StockMovement } from '../types/inventory';
import {
  addProductToCart,
  calculateBillSummary,
  calculateLineMetrics,
} from './billing';
import { computeSellingPriceForGstMode } from './inventoryLogic';
import { confirmInvoiceWithStockAtomic } from './itemRecipeLogic';
import {
  parseIntegerCountValue,
  sanitizeIntegerCountInput,
  stepIntegerCountValue,
} from './physicalStockCount';
import {
  calculateVendorAdvanceBalance,
  calculateVendorPayableBalance,
  confirmPurchaseBillAtomic,
  recordVendorAdvanceAtomic,
} from './purchaseBillLogic';
import {
  buildSimpleStockExcelCsv,
  buildStockValuationExcelCsv,
} from './stockExcelExport';
import { classifyTouchKeyboardEvent } from './touchKeyboardRouting';
import {
  applyTaxInclusiveModeToRows,
  parseBulkVendorLinesToRows,
  saveVendorBillImportIdempotent,
} from './vendorBillImporter';

function makeProduct(overrides: Partial<ManagedProduct> = {}): ManagedProduct {
  return {
    id: overrides.id ?? 'p-1',
    businessId: overrides.businessId ?? 'biz-gst',
    plu: overrides.plu ?? '101',
    shortcutCode: overrides.shortcutCode ?? 'DOSA',
    sku: overrides.sku ?? 'SKU-101',
    barcode: overrides.barcode ?? '',
    name: overrides.name ?? 'Masala Dosa',
    shortName: overrides.shortName ?? 'Masala Dosa',
    tamilName: overrides.tamilName ?? 'மசாலா தோசை',
    categoryId: overrides.categoryId ?? 'main',
    price: overrides.price ?? 118,
    purchasePrice: overrides.purchasePrice ?? 60,
    taxRate: overrides.taxRate ?? 18,
    gstMode: overrides.gstMode ?? 'inclusive',
    unit: overrides.unit ?? 'Nos',
    stock: overrides.stock ?? 20,
    minStock: overrides.minStock ?? 5,
    trackStock: overrides.trackStock ?? true,
    sellable: overrides.sellable ?? true,
    sellMode: overrides.sellMode ?? 'direct',
    brand: overrides.brand ?? 'KS',
    rackNumber: overrides.rackNumber ?? 'R-01',
    marginType: overrides.marginType ?? 'percent',
    marginValue: overrides.marginValue ?? 20,
    description: overrides.description ?? '',
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? '2026-11-01',
    updatedAt: overrides.updatedAt ?? '2026-11-01',
    hsnCode: overrides.hsnCode ?? '21069099',
  };
}

const DEFAULT_VENDOR: VendorRecord = {
  id: 'ven-1',
  businessId: 'biz-gst',
  role: 'vendor',
  vendorType: 'GST',
  name: 'Annapoorna Traders',
  phone: '9876543210',
  gstin: '33AAACA1234A1Z5',
  address: 'Coimbatore',
  openingBalance: 0,
  creditPeriodDays: 15,
  status: 'active',
  createdAt: '2026-11-01',
  createdBy: 'Admin',
  updatedAt: '2026-11-01',
  updatedBy: 'Admin',
};

const DEFAULT_TEST_FLAGS: BusinessFeatureFlags = {
  presetType: 'retail',
  enableRawMaterials: false,
  enableRecipes: false,
  enablePortionVariants: false,
  enableServices: false,
  allowNegativeStock: false,
  stockDeductionTrigger: 'bill_save',
  defaultRecipeMarginType: 'percent',
  defaultRecipeMarginValue: 20,
  ocrProvider: 'tesseract',
  purchasePricingMode: 'margin',
  voiceGeminiFallbackEnabled: false,
};

// 1. Vendor Bill OCR & Stock Entry: HSN, With/Without-GST badge, GST%, Tax Inclusive toggle
test('1. VendorBillImporter renders With/Without GST badge, HSN, GST%, Tax Inclusive toggle', () => {
  const htmlGst = renderToString(
    React.createElement(VendorBillImporterModal, {
      isOpen: true,
      businessId: 'biz-gst',
      pricingMode: 'margin',
      products: [makeProduct({ businessId: 'biz-gst' })],
      vendors: [DEFAULT_VENDOR],
      existingBills: [],
      isGstBusiness: true,
      onQuickAddVendor: () => DEFAULT_VENDOR,
      onImportAndConfirm: () => ({ ok: true }),
      onClose: () => {},
    }),
  );

  assert.match(htmlGst, /data-testid="importer-gst-mode-badge"/);
  assert.match(htmlGst, /With-GST Mode/);
  assert.match(htmlGst, /data-testid="importer-header-tax-exclusive"/);
  assert.match(htmlGst, /data-testid="importer-header-tax-inclusive"/);
  assert.match(htmlGst, /data-testid="importer-row-hsn-0"/);
  assert.match(htmlGst, /data-testid="importer-row-gst-0"/);
  assert.match(htmlGst, /data-testid="importer-row-tax-mode-0"/);

  const htmlNonGst = renderToString(
    React.createElement(VendorBillImporterModal, {
      isOpen: true,
      businessId: 'biz-nongst',
      pricingMode: 'margin',
      products: [],
      vendors: [DEFAULT_VENDOR],
      existingBills: [],
      isGstBusiness: false,
      onQuickAddVendor: () => DEFAULT_VENDOR,
      onImportAndConfirm: () => ({ ok: true }),
      onClose: () => {},
    }),
  );
  assert.match(htmlNonGst, /Without-GST Mode/);
});

test('1b. Vendor importer parses HSN, applies bill-header taxInclusive toggle, and saves accurately', () => {
  const rows = parseBulkVendorLinesToRows(
    'Tata Salt 1kg, 10, 105, 5%, R-A1, 25010010',
    { defaultTaxInclusive: false, defaultGstRate: 5 },
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].hsnCode, '25010010');
  assert.equal(rows[0].taxInclusive, false);

  const inclusiveRows = applyTaxInclusiveModeToRows(rows, true);
  assert.equal(inclusiveRows[0].taxInclusive, true);

  const saved = saveVendorBillImportIdempotent({
    input: {
      businessId: 'biz-gst',
      vendorId: 'ven-1',
      vendorName: 'Annapoorna Traders',
      vendorPhone: '9876543210',
      vendorGstin: '33AAACA1234A1Z5',
      billNumber: 'VB-INCL-1',
      billDate: '2026-11-10',
      pricingModeUsed: 'margin',
      rows: inclusiveRows,
    },
    items: [],
    movements: [],
    bills: [],
    vendorLedger: [],
    actorName: 'Admin',
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.bill?.lines[0].taxInclusive, true);
  assert.equal(saved.bill?.lines[0].hsnCode, '25010010');
  assert.equal(saved.bill?.grandTotal, 1050);
  assert.equal(saved.bill?.subtotal, 1000);
  assert.equal(saved.bill?.gstTotal, 50);
});

// 2. Sales Inclusive GST & Stock
test('2. Sales Inclusive GST extracts tax inside sticker rate & keeps margin/stock accurate', () => {
  const prod = makeProduct({
    id: 'p-incl',
    purchasePrice: 80,
    price: 118,
    taxRate: 18,
    gstMode: 'inclusive',
    stock: 15,
  });

  // Margin + Buying + Inclusive GST calculation preserves full 20% ex-GST margin
  const computedSticker = computeSellingPriceForGstMode(100, 'percent', 20, 'inclusive', 5);
  assert.equal(computedSticker, 126);

  const cart = addProductToCart([], prod as unknown as Product, 2);
  assert.equal(cart[0].gstMode, 'inclusive');
  assert.equal(cart[0].taxInclusive, true);

  const metrics = calculateLineMetrics(cart[0], true);
  assert.equal(metrics.grossAmount, 236);
  assert.equal(metrics.taxableAmount, 200);
  assert.equal(metrics.taxAmount, 36);
  assert.equal(metrics.lineTotal, 236);

  const summary = calculateBillSummary(cart, { type: 'flat', value: 0 }, true, true);
  assert.equal(summary.taxableTotal, 200);
  assert.equal(summary.taxTotal, 36);
  assert.equal(summary.grandTotal, 236);

  // With 10% bill discount off ₹236 inclusive -> ₹212.40 total
  const discSummary = calculateBillSummary(cart, { type: 'percent', value: 10 }, true, false);
  assert.equal(discSummary.rawGrandTotal, 212.4);
  assert.equal(discSummary.taxableTotal, 180);
  assert.equal(discSummary.taxTotal, 32.4);

  const stockResult = confirmInvoiceWithStockAtomic({
    businessId: 'biz-gst',
    bill: {
      id: 'inv-incl-1',
      invoiceNumber: 'INV-1001',
      createdAt: '2026-11-10',
      customer: { id: 'walkin', name: 'Walk-in', phone: '', type: 'Cash Bill' },
      items: cart,
      summary,
      billDiscount: { type: 'flat', value: 0 },
      note: '',
      paymentMethod: 'Cash',
      amountTendered: 236,
      changeDue: 0,
      taxEnabled: true,
      modeUsed: 'touch',
    },
    items: [prod],
    movements: [],
    featureFlags: DEFAULT_TEST_FLAGS,
    actorName: 'Cashier',
  });
  assert.equal(stockResult.items[0].stock, 13);
  assert.equal(stockResult.createdMovements[0].changedQty, -2);
});

// 3. Touch Keyboard Flow
test('3. Touch Keyboard Flow routes Center keys, ArrowUp/ArrowDown, Numpad qty, and Enter', () => {
  // Center typing anywhere -> search
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: 'd',
      code: 'KeyD',
      location: 0,
    }),
    { action: 'search_char', char: 'd' },
  );

  // ArrowDown / ArrowUp -> highlight suggestion (even inside search input, no Enter needed)
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: 'ArrowDown',
      code: 'ArrowDown',
      location: 0,
      activeElementId: 'touch-product-search',
      activeElementTag: 'INPUT',
    }),
    { action: 'navigate_suggestion', delta: 1 },
  );
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: 'ArrowUp',
      code: 'ArrowUp',
      location: 0,
      activeElementId: 'touch-product-search',
      activeElementTag: 'INPUT',
    }),
    { action: 'navigate_suggestion', delta: -1 },
  );

  // Side numpad digits -> set Qty (auto-select highlighted suggestion in component)
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: '4',
      code: 'Numpad4',
      location: 3,
      activeElementId: 'touch-product-search',
      activeElementTag: 'INPUT',
    }),
    { action: 'numpad_digit', digit: '4' },
  );

  // Enter / NumpadEnter -> confirm & advance
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: 'Enter',
      code: 'NumpadEnter',
      location: 3,
      activeElementId: 'touch-product-search',
      activeElementTag: 'INPUT',
    }),
    { action: 'numpad_confirm' },
  );

  const touchCategories: Category[] = [
    {
      id: 'all',
      code: 'C00',
      shortCode: 'ALL',
      name: 'All',
      accentBg: 'bg-slate-100',
      accentText: 'text-slate-900',
    },
  ];
  const touchHtml = renderToString(
    React.createElement(TouchBillingView, {
      categories: touchCategories,
      products: [makeProduct() as unknown as Product],
      cart: [],
      onSelectOrAddProduct: () => ({ selectedProductId: 'p-1', currentQty: 1 }),
      onSetProductQty: () => {},
      onRemoveProductWithUndo: () => {},
    }),
  );
  assert.match(touchHtml, /data-highlighted="true"/);
});

// 4. Pay Vendor Advance
test('4. Vendor Advance reduces open bills FIFO, tracks remaining balance, auto-applies to future bills, and isolates With/Without GST', () => {
  const billDraftRes = confirmPurchaseBillAtomic({
    input: {
      businessId: 'biz-gst',
      vendorId: 'ven-1',
      vendorName: 'Annapoorna Traders',
      vendorPhone: '9876543210',
      vendorGstin: '33AAACA1234A1Z5',
      billNumber: 'PB-OLD-1',
      billDate: '2026-11-01',
      entryDate: '2026-11-01',
      dueDate: '2026-11-15',
      notes: '',
      source: 'Manual',
      pricingModeUsed: 'margin',
      lines: [
        {
          id: 'l-1',
          itemName: 'Rice',
          barcode: '',
          hsnCode: '1006',
          qty: 4,
          unit: 'Bag',
          purchaseRate: 100,
          discountType: 'amount',
          discountValue: 0,
          gstRate: 0,
          taxInclusive: false,
          taxableAmount: 400,
          gstAmount: 0,
          lineTotal: 400,
          setPricingNow: false,
          pendingSalePrice: true,
          pendingRack: true,
          pendingStockPutAway: false,
          rackNumber: '',
          putAwayLocation: '',
        },
      ],
      otherCharges: 0,
      enableRoundOff: false,
      payments: [],
    },
    items: [],
    movements: [],
    bills: [],
    vendorLedger: [],
    actorName: 'Admin',
  });

  // Pay ₹1,000 advance -> ₹400 auto-settles PB-OLD-1, ₹600 stays as Remaining Advance
  const advRes = recordVendorAdvanceAtomic({
    businessId: 'biz-gst',
    vendorId: 'ven-1',
    amount: 1000,
    mode: 'UPI',
    referenceNo: 'UTR-ADV-1',
    paidAt: '2026-11-05',
    autoApplyToOpenBills: true,
    bills: billDraftRes.bills,
    vendorLedger: billDraftRes.vendorLedger,
    actorName: 'Admin',
  });
  assert.equal(advRes.appliedAmount, 400);
  assert.equal(advRes.appliedBillCount, 1);
  assert.equal(advRes.remainingAdvanceBalance, 600);
  assert.equal(advRes.bills[0].balanceDue, 0);
  assert.equal(advRes.bills[0].paymentStatus, 'Paid');

  // Same vendor in Without-GST store must NOT consume With-GST advance
  const nonGstBill = confirmPurchaseBillAtomic({
    input: {
      businessId: 'biz-nongst',
      vendorId: 'ven-1',
      vendorName: 'Annapoorna Traders',
      vendorPhone: '9876543210',
      vendorGstin: '',
      billNumber: 'PB-NG-1',
      billDate: '2026-11-06',
      entryDate: '2026-11-06',
      dueDate: '2026-11-20',
      notes: '',
      source: 'Manual',
      pricingModeUsed: 'margin',
      lines: [
        {
          id: 'l-ng',
          itemName: 'Sugar',
          barcode: '',
          hsnCode: '',
          qty: 5,
          unit: 'Kg',
          purchaseRate: 40,
          discountType: 'amount',
          discountValue: 0,
          gstRate: 0,
          taxInclusive: false,
          taxableAmount: 200,
          gstAmount: 0,
          lineTotal: 200,
          setPricingNow: false,
          pendingSalePrice: true,
          pendingRack: true,
          pendingStockPutAway: false,
          rackNumber: '',
          putAwayLocation: '',
        },
      ],
      otherCharges: 0,
      enableRoundOff: false,
      payments: [],
    },
    items: [],
    movements: [],
    bills: advRes.bills,
    vendorLedger: advRes.vendorLedger,
    actorName: 'Admin',
  });
  assert.equal(nonGstBill.bill.balanceDue, 200);
  assert.equal(
    calculateVendorAdvanceBalance('ven-1', 'biz-gst', nonGstBill.vendorLedger, nonGstBill.bills),
    600,
  );

  // Upcoming With-GST bill of ₹800 automatically consumes ₹600 advance -> ₹200 due, ₹0 advance left
  const nextGstBill = confirmPurchaseBillAtomic({
    input: {
      businessId: 'biz-gst',
      vendorId: 'ven-1',
      vendorName: 'Annapoorna Traders',
      vendorPhone: '9876543210',
      vendorGstin: '33AAACA1234A1Z5',
      billNumber: 'PB-NEW-2',
      billDate: '2026-11-08',
      entryDate: '2026-11-08',
      dueDate: '2099-12-31',
      notes: '',
      source: 'Manual',
      pricingModeUsed: 'margin',
      lines: [
        {
          id: 'l-2',
          itemName: 'Oil',
          barcode: '',
          hsnCode: '1507',
          qty: 8,
          unit: 'L',
          purchaseRate: 100,
          discountType: 'amount',
          discountValue: 0,
          gstRate: 0,
          taxInclusive: false,
          taxableAmount: 800,
          gstAmount: 0,
          lineTotal: 800,
          setPricingNow: false,
          pendingSalePrice: true,
          pendingRack: true,
          pendingStockPutAway: false,
          rackNumber: '',
          putAwayLocation: '',
        },
      ],
      otherCharges: 0,
      enableRoundOff: false,
      payments: [],
    },
    items: [],
    movements: [],
    bills: nonGstBill.bills,
    vendorLedger: nonGstBill.vendorLedger,
    actorName: 'Admin',
  });
  assert.equal(nextGstBill.bill.paidAmount, 600);
  assert.equal(nextGstBill.bill.balanceDue, 200);
  assert.equal(nextGstBill.bill.paymentStatus, 'Partial');
  assert.equal(
    calculateVendorAdvanceBalance('ven-1', 'biz-gst', nextGstBill.vendorLedger, nextGstBill.bills),
    0,
  );
  assert.equal(
    calculateVendorPayableBalance(DEFAULT_VENDOR, nextGstBill.vendorLedger, 'biz-gst'),
    200,
  );

  // PayVendorModal renders advance tab and balance indicator
  const payModalHtml = renderToString(
    React.createElement(PayVendorModal, {
      isOpen: true,
      businessId: 'biz-gst',
      vendors: [DEFAULT_VENDOR],
      vendorLedger: advRes.vendorLedger,
      bills: advRes.bills,
      initialVendorId: 'ven-1',
      onSubmitSettlement: () => {},
      onRecordAdvance: () => {},
      onClose: () => {},
    }),
  );
  assert.match(payModalHtml, /data-testid="pay-vendor-tab-advance"/);
  assert.match(payModalHtml, /data-testid="pay-vendor-advance-balance"/);
});

// 5. Stock Excel Export (Simple Stock & Stock Value)
test('5. Stock Excel exports generate UTF-8 BOM CSV isolated per businessId and render buttons', () => {
  const gstItem = makeProduct({ id: 'g1', businessId: 'biz-gst', name: 'GST Ghee', stock: 5, purchasePrice: 200 });
  const nonGstItem = makeProduct({ id: 'n1', businessId: 'biz-nongst', name: 'Cash Tea', stock: 10, purchasePrice: 50 });

  const simpleCsv = buildSimpleStockExcelCsv({
    businessId: 'biz-gst',
    businessName: 'KS Hotel GST',
    products: [gstItem, nonGstItem],
    exportedAt: '2026-11-10',
  });
  assert.equal(simpleCsv.startsWith('\uFEFF'), true);
  assert.match(simpleCsv, /GST Ghee/);
  assert.doesNotMatch(simpleCsv, /Cash Tea/);
  assert.match(simpleCsv, /1000\.00/);

  const valCsv = buildStockValuationExcelCsv({
    businessId: 'biz-gst',
    businessName: 'KS Hotel GST',
    items: [gstItem, nonGstItem],
    bundle: {
      totalStockValuePaise: 100000,
      lowStockCount: 1,
      negativeStockCount: 0,
      stockSummary: [
        {
          itemId: 'g1',
          itemName: 'GST Ghee',
          sellable: true,
          currentStock: 5,
          minStock: 5,
          stockUnit: 'Nos',
          wastageQty: 0,
          unitCostPaise: 20000,
          stockValuePaise: 100000,
          status: 'Low Stock',
        },
      ],
      ingredientConsumption: [],
      dishProfitability: [],
    },
    exportedAt: '2026-11-10',
  });
  assert.equal(valCsv.startsWith('\uFEFF'), true);
  assert.match(valCsv, /TOTAL STOCK VALUE/);
  assert.match(valCsv, /1000\.00/);

  const reportsHtml = renderToString(
    React.createElement(InventoryReportsView, {
      businessId: 'biz-gst',
      items: [gstItem],
      movements: [] as StockMovement[],
      invoices: [],
      enableRecipes: false,
    }),
  );
  assert.match(reportsHtml, /data-testid="stock-value-export-excel-btn"/);
  assert.match(reportsHtml, /data-testid="stock-summary-export-excel-btn"/);
});

// 6. Physical Stock Count integer step="1" and whole-number arrow stepping
test('6. Physical Stock Count enforces step="1" and 1->2->3 / 3->2->1 integer stepping', () => {
  assert.equal(sanitizeIntegerCountInput('12.9'), '12');
  assert.equal(stepIntegerCountValue('1', 1, 0), '2');
  assert.equal(stepIntegerCountValue('2', 1, 0), '3');
  assert.equal(stepIntegerCountValue('3', -1, 0), '2');
  assert.equal(stepIntegerCountValue('2', -1, 0), '1');
  assert.equal(parseIntegerCountValue('4.8', 0), 4);

  const countHtml = renderToString(
    React.createElement(PhysicalStockCountView, {
      items: [makeProduct({ stock: 3 })],
      history: [],
      onPostCount: () => {},
    }),
  );
  assert.match(countHtml, /step="1"/);
  assert.doesNotMatch(countHtml, /step="0\.01"/);
});
