import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalBillingRepository } from '../repositories/localBillingRepository';
import { PurchaseBillLine } from '../types/inventory';
import {
  PurchaseBillDraftInput,
  calcPricingFromPercent,
  calcPricingFromProfit,
  calcPricingFromSalePrice,
  calculateVendorPayableBalance,
  cancelPurchaseBillAtomic,
  collectPendingSetupItems,
  computePurchaseBillTotals,
  confirmPurchaseBillAtomic,
  editConfirmedPurchaseBillAtomic,
  findDuplicateVendorBill,
  isProductBlockedFromBilling,
  recalculatePurchaseLine,
  resolvePendingItemSetupAtomic,
  savePurchaseBillDraftAtomic,
  settleVendorBillsAtomic,
} from './purchaseBillLogic';
import { generateUuid } from './money';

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

function makeLine(overrides: Partial<PurchaseBillLine> = {}): PurchaseBillLine {
  return recalculatePurchaseLine({
    id: generateUuid(),
    isNewProduct: false,
    itemName: 'Test Item',
    barcode: '',
    hsnCode: '8471',
    qty: 2,
    unit: 'Nos',
    purchaseRate: 100,
    discountType: 'amount',
    discountValue: 0,
    gstRate: 18,
    taxInclusive: false,
    taxableAmount: 0,
    gstAmount: 0,
    lineTotal: 0,
    setPricingNow: false,
    pendingSalePrice: true,
    pendingRack: true,
    pendingStockPutAway: true,
    rackNumber: '',
    putAwayLocation: '',
    ...overrides,
  });
}

test('GST exclusive, inclusive, percent & flat discount line calculations and bill totals', () => {
  // Exclusive GST with 10% discount: 5 * 200 = 1000, -10% = 900 taxable, 18% GST = 162, total = 1062
  const exclLine = makeLine({
    qty: 5,
    purchaseRate: 200,
    discountType: 'percent',
    discountValue: 10,
    gstRate: 18,
    taxInclusive: false,
  });
  assert.equal(exclLine.taxableAmount, 900);
  assert.equal(exclLine.gstAmount, 162);
  assert.equal(exclLine.lineTotal, 1062);

  // Inclusive GST: 1 * 118 @ 18% -> taxable 100, GST 18, lineTotal 118
  const inclLine = makeLine({
    qty: 1,
    purchaseRate: 118,
    discountType: 'amount',
    discountValue: 0,
    gstRate: 18,
    taxInclusive: true,
  });
  assert.equal(inclLine.taxableAmount, 100);
  assert.equal(inclLine.gstAmount, 18);
  assert.equal(inclLine.lineTotal, 118);

  const totals = computePurchaseBillTotals([exclLine, inclLine], 25.4, true);
  assert.equal(totals.subtotal, 1000);
  assert.equal(totals.gstTotal, 180);
  assert.equal(totals.otherCharges, 25.4);
  // Raw = 1180 + 25.40 = 1205.40 -> rounded to 1205, roundOff = -0.40
  assert.equal(totals.grandTotal, 1205);
  assert.equal(totals.roundOff, -0.4);
});

test('Margin vs Markup pricing auto-calculations match business formulas', () => {
  // Cost 100, 20% MARGIN => Sale = 100 / (1 - 0.20) = 125, Profit = 25
  const marginCalc = calcPricingFromPercent(100, 20, 'margin');
  assert.equal(marginCalc.salePrice, 125);
  assert.equal(marginCalc.profitPerUnit, 25);
  assert.equal(marginCalc.percent, 20);

  // Cost 100, 20% MARKUP => Sale = 100 * 1.20 = 120, Profit = 20
  const markupCalc = calcPricingFromPercent(100, 20, 'markup');
  assert.equal(markupCalc.salePrice, 120);
  assert.equal(markupCalc.profitPerUnit, 20);
  assert.equal(markupCalc.percent, 20);

  // Reverse from Sale Price 125 on Cost 100
  const revMargin = calcPricingFromSalePrice(100, 125, 'margin');
  assert.equal(revMargin.percent, 20);
  assert.equal(revMargin.profitPerUnit, 25);

  const revMarkup = calcPricingFromSalePrice(100, 125, 'markup');
  assert.equal(revMarkup.percent, 25);
  assert.equal(revMarkup.profitPerUnit, 25);

  // From Profit ₹50 on Cost 100 => Sale 150
  const fromProfit = calcPricingFromProfit(100, 50, 'margin');
  assert.equal(fromProfit.salePrice, 150);
  assert.equal(fromProfit.percent, 33.33);
});

test('Draft bill does NOT modify stock or vendor ledger; Confirm atomically updates both + Pending Items + billing block', () => {
  const repo = new LocalBillingRepository(createMemoryStorage());
  const bizId = 'biz-ks-electronics';
  const itemsBefore = repo.listItems(bizId);
  const vendors = repo.listVendors(bizId);
  const ledgerBefore = repo.listVendorLedger(bizId);
  const billsBefore = repo.listPurchaseBills(bizId);

  const vendor = vendors[0];
  const existingItem = itemsBefore[0];
  const initialStock = existingItem.stock;
  const initialVendorBalance = calculateVendorPayableBalance(vendor, ledgerBefore);

  const draftInput: PurchaseBillDraftInput = {
    businessId: bizId,
    vendorId: vendor.id,
    vendorName: vendor.name,
    vendorPhone: vendor.phone,
    vendorGstin: vendor.gstin || '',
    billNumber: 'PB-TEST-9001',
    billDate: '2026-12-13',
    entryDate: '2026-12-13',
    dueDate: '2026-12-28',
    notes: 'Test purchase bill',
    source: 'Manual',
    pricingModeUsed: 'margin',
    otherCharges: 0,
    enableRoundOff: true,
    payments: [
      { id: generateUuid(), mode: 'UPI', amount: 500, referenceNo: 'UPI-123', paidAt: '2026-12-13' },
    ],
    lines: [
      makeLine({
        productId: existingItem.id,
        itemName: existingItem.name,
        qty: 3,
        unit: existingItem.unit,
        purchaseRate: 400,
        gstRate: 0,
        setPricingNow: true,
        salePrice: 500,
        pendingSalePrice: false,
        pendingRack: false,
        pendingStockPutAway: false,
        rackNumber: 'A-1',
      }),
      makeLine({
        isNewProduct: true,
        itemName: 'USB-C Hub 7-in-1',
        barcode: '', // NEVER fabricate fake barcode
        qty: 4,
        unit: 'Nos',
        purchaseRate: 300,
        gstRate: 0,
        setPricingNow: false,
        pendingSalePrice: true,
        pendingRack: true,
        pendingStockPutAway: true,
      }),
    ],
  };

  // 1. Save Draft -> stock and vendor ledger unchanged
  const draftRes = savePurchaseBillDraftAtomic({
    input: draftInput,
    bills: billsBefore,
    actorName: 'Karthik S.',
  });
  assert.equal(draftRes.bill.status, 'Draft');
  assert.equal(draftRes.bill.grandTotal, 2400);

  // Duplicate bill check works per vendor
  assert.ok(findDuplicateVendorBill(draftRes.bills, vendor.id, 'pb-test-9001'));
  assert.equal(findDuplicateVendorBill(draftRes.bills, 'other-vendor', 'pb-test-9001'), null);

  // 2. Confirm Draft atomically
  const confirmed = confirmPurchaseBillAtomic({
    input: { ...draftInput, id: draftRes.bill.id },
    items: itemsBefore,
    movements: repo.listMovements(bizId),
    bills: draftRes.bills,
    vendorLedger: ledgerBefore,
    actorName: 'Karthik S.',
  });

  // Existing item stock increased by 3
  const updatedExisting = confirmed.items.find((p) => p.id === existingItem.id)!;
  assert.equal(updatedExisting.stock, initialStock + 3);

  // New item created with NO fabricated barcode, stock = 4, price = 0, blocked from billing!
  const createdNew = confirmed.items.find((p) => p.name === 'USB-C Hub 7-in-1')!;
  assert.ok(createdNew);
  assert.equal(createdNew.barcode, '');
  assert.equal(createdNew.stock, 4);
  assert.equal(createdNew.price, 0);
  assert.equal(createdNew.pendingSalePrice, true);
  assert.equal(isProductBlockedFromBilling(createdNew).blocked, true);

  // Vendor ledger balance increased by grandTotal (2400) minus immediate UPI payment (500) = +1900
  const newVendorBalance = calculateVendorPayableBalance(vendor, confirmed.vendorLedger);
  assert.equal(newVendorBalance, initialVendorBalance + 1900);
  assert.equal(confirmed.bill.paymentStatus, 'Partial');
  assert.equal(confirmed.bill.balanceDue, 1900);

  // Pending items screen detects the new item
  const pendingRows = collectPendingSetupItems(confirmed.bills, confirmed.items);
  const hubPending = pendingRows.find((r) => r.itemName === 'USB-C Hub 7-in-1');
  assert.ok(hubPending);
  assert.equal(hubPending.pendingSalePrice, true);

  // 3. Resolve pending item inline -> unblocks billing!
  const resolved = resolvePendingItemSetupAtomic({
    purchaseBillId: confirmed.bill.id,
    lineId: hubPending.lineId,
    salePrice: 450,
    rackNumber: 'B-09',
    putAwayLocation: 'Showroom Rack B',
    markStockPlaced: true,
    items: confirmed.items,
    bills: confirmed.bills,
    actorName: 'Karthik S.',
  });
  const unblockedHub = resolved.items.find((p) => p.id === createdNew.id)!;
  assert.equal(unblockedHub.price, 450);
  assert.equal(unblockedHub.rackNumber, 'B-09');
  assert.equal(unblockedHub.pendingSalePrice, false);
  assert.equal(isProductBlockedFromBilling(unblockedHub).blocked, false);

  // 4. Pay Vendor partial settlement (₹900 via Bank transfer -> balance becomes ₹1000)
  const settled = settleVendorBillsAtomic({
    businessId: bizId,
    vendorId: vendor.id,
    allocations: [{ billId: confirmed.bill.id, amount: 900 }],
    mode: 'Bank transfer',
    referenceNo: 'NEFT-8899',
    paidAt: '2026-12-14',
    bills: resolved.bills,
    vendorLedger: confirmed.vendorLedger,
    actorName: 'Karthik S.',
  });
  const settledBill = settled.bills.find((b) => b.id === confirmed.bill.id)!;
  assert.equal(settledBill.paidAmount, 1400);
  assert.equal(settledBill.balanceDue, 1000);
  assert.equal(settledBill.paymentStatus, 'Partial');
  assert.equal(
    calculateVendorPayableBalance(vendor, settled.vendorLedger),
    initialVendorBalance + 1000,
  );

  // 5. Edit Confirmed bill logs audit trail and adjusts stock delta
  const editedLines = settledBill.lines.map((l) =>
    l.productId === existingItem.id ? recalculatePurchaseLine({ ...l, qty: 5 }) : l,
  );
  const edited = editConfirmedPurchaseBillAtomic({
    billId: settledBill.id,
    updatedInput: { ...draftInput, id: settledBill.id, lines: editedLines },
    items: resolved.items,
    movements: confirmed.movements,
    bills: settled.bills,
    vendorLedger: settled.vendorLedger,
    actorName: 'Karthik S.',
    editReason: 'Supplier added 2 extra units',
  });
  assert.equal(edited.items.find((p) => p.id === existingItem.id)!.stock, initialStock + 5);
  assert.equal(edited.bill.auditHistory[0].action, 'Edited');
  assert.equal(edited.bill.auditHistory[0].reason, 'Supplier added 2 extra units');

  // 6. Cancel requires reason and reverses stock + vendor ledger atomically
  assert.throws(
    () =>
      cancelPurchaseBillAtomic({
        billId: edited.bill.id,
        reason: '   ',
        items: edited.items,
        movements: edited.movements,
        bills: edited.bills,
        vendorLedger: edited.vendorLedger,
        actorName: 'Karthik S.',
      }),
    /reason is required/i,
  );

  const cancelled = cancelPurchaseBillAtomic({
    billId: edited.bill.id,
    reason: 'Returned full consignment',
    items: edited.items,
    movements: edited.movements,
    bills: edited.bills,
    vendorLedger: edited.vendorLedger,
    actorName: 'Karthik S.',
  });
  assert.equal(cancelled.bill.status, 'Cancelled');
  assert.equal(cancelled.items.find((p) => p.id === existingItem.id)!.stock, initialStock);
  assert.equal(cancelled.items.find((p) => p.id === createdNew.id)!.stock, 0);
  assert.equal(
    calculateVendorPayableBalance(vendor, cancelled.vendorLedger),
    initialVendorBalance,
  );
});

test('Repository stores purchase bills in integer paise and strictly isolates businesses', () => {
  const repo = new LocalBillingRepository(createMemoryStorage());
  const bizA = 'biz-ks-electronics';
  const bizB = 'biz-ks-supermart';

  const vendorA = repo.listVendors(bizA)[0];
  const billInput: PurchaseBillDraftInput = {
    businessId: bizA,
    vendorId: vendorA.id,
    vendorName: vendorA.name,
    vendorPhone: vendorA.phone,
    vendorGstin: vendorA.gstin || '',
    billNumber: 'PAISE-101',
    billDate: '2026-12-13',
    entryDate: '2026-12-13',
    dueDate: '2026-12-20',
    notes: '',
    source: 'Manual',
    pricingModeUsed: 'margin',
    otherCharges: 12.35,
    enableRoundOff: false,
    payments: [],
    lines: [
      makeLine({
        itemName: 'Precision Cable',
        qty: 1,
        purchaseRate: 100.1,
        gstRate: 0,
      }),
    ],
  };

  repo.runAtomicTransaction(bizA, (tx) => {
    const saved = savePurchaseBillDraftAtomic({
      input: billInput,
      bills: tx.getPurchaseBills(),
      actorName: 'Admin',
    });
    tx.savePurchaseBills(saved.bills);
  });

  const rawA = repo.inspectRawStoredPurchaseBills(bizA);
  const foundA = rawA.find((b) => b.billNumber === 'PAISE-101');
  assert.ok(foundA);
  assert.equal(foundA.businessId, bizA);
  assert.equal(Number.isInteger(foundA.grandTotalPaise), true);
  assert.equal(foundA.grandTotalPaise, 11245); // 100.10 + 12.35 = 112.45 -> 11245 paise

  // Business B must NEVER see Business A's purchase bill
  const billsB = repo.listPurchaseBills(bizB);
  assert.equal(billsB.some((b) => b.billNumber === 'PAISE-101'), false);
});
