import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialPlatformState } from '../data/platformSeed';
import { MemoryStorage } from '../repositories/localBillingRepository';
import { applyStoreAddOnInState } from '../services/platformStore';
import { loadMoneyFlowBucket, saveMoneyFlowBucket } from '../services/moneyFlowStore';
import { CompletedBill } from '../types/billing';
import { PurchaseBill } from '../types/inventory';
import { isStoreAddOnWritable } from './addOnLogic';
import {
  addBankAccountToBucket,
  addManualMoneyFlowEntry,
  addPaymentModeMappingRule,
  buildAccountStatement,
  buildMoneyFlowCsv,
  cancelManualMoneyFlowEntry,
  computeCashFlowPeriods,
  computeExpenseByCategory,
  computeMoneyFlowDashboard,
  createDefaultMoneyFlowBucket,
  createExpenseCategory,
  deriveMoneyFlowLedgerRows,
  getCategoryBreadcrumb,
  getDefaultBankAccountId,
  getDefaultCashAccountId,
  getDefaultOfficeExpenseCategoryId,
  resolveAccountForPaymentMode,
  updateExpenseCategory,
  updateManualMoneyFlowEntry,
} from './moneyFlowLogic';
import { buildOwnerMultiStoreSummary } from './ownerReports';
import {
  canAccessShopView,
  getVisibleShopNavIds,
  isMoneyFlowAllowed,
} from './shopGating';

function makeInvoice(params: {
  id: string;
  businessId: string;
  invoiceNumber: string;
  date: string;
  total: number;
  paymentMethod: CompletedBill['paymentMethod'];
  status?: CompletedBill['status'];
}): CompletedBill {
  return {
    id: params.id,
    businessId: params.businessId,
    invoiceNumber: params.invoiceNumber,
    createdAt: params.date,
    customer: {
      id: 'cust-cash',
      name: 'Walk-in',
      phone: '',
      type: 'Cash Bill',
    },
    items: [],
    summary: {
      itemCount: 1,
      totalQty: 1,
      subtotal: params.total,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: params.total,
      taxTotal: 0,
      rawGrandTotal: params.total,
      roundOff: 0,
      grandTotal: params.total,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: false,
    paymentMethod: params.paymentMethod,
    amountTendered: params.paymentMethod === 'Credit' ? 0 : params.total,
    changeDue: 0,
    note: '',
    modeUsed: 'normal',
    status: params.status ?? 'Confirmed',
  };
}

function makePurchaseBill(params: {
  id: string;
  businessId: string;
  billNumber: string;
  date: string;
  mode: PurchaseBill['payments'][number]['mode'];
  amount: number;
}): PurchaseBill {
  return {
    id: params.id,
    businessId: params.businessId,
    vendorId: 'v-1',
    vendorName: 'Supplier One',
    vendorPhone: '9840012345',
    vendorGstin: '',
    billNumber: params.billNumber,
    billDate: params.date,
    entryDate: params.date,
    dueDate: params.date,
    notes: '',
    source: 'Manual',
    pricingModeUsed: 'margin',
    lines: [],
    subtotal: params.amount,
    discountTotal: 0,
    gstTotal: 0,
    otherCharges: 0,
    roundOff: 0,
    grandTotal: params.amount,
    payments: [
      {
        id: `pay-${params.id}`,
        mode: params.mode,
        amount: params.amount,
        referenceNo: `REF-${params.billNumber}`,
        paidAt: params.date,
      },
    ],
    paidAmount: params.amount,
    balanceDue: 0,
    status: 'Confirmed',
    paymentStatus: 'Paid',
    auditHistory: [],
    createdAt: params.date,
    updatedAt: params.date,
  };
}

test('Money Flow derives sales receipts and purchase payments without copying and computes Cash/Bank transfers accurately', () => {
  const bizId = 'biz-test-1';
  let bucket = createDefaultMoneyFlowBucket(bizId, new Date('2026-12-16T00:00:00Z'));
  const cashId = getDefaultCashAccountId(bizId);
  const bankId = getDefaultBankAccountId(bizId);

  // Set opening balance on Cash Drawer = 1000
  bucket = {
    ...bucket,
    accounts: bucket.accounts.map((a) =>
      a.id === cashId ? { ...a, openingBalance: 1000 } : a,
    ),
  };

  const invoices: CompletedBill[] = [
    makeInvoice({
      id: 'inv-1',
      businessId: bizId,
      invoiceNumber: 'INV-001',
      date: '2026-12-15',
      total: 1500,
      paymentMethod: 'Cash',
    }),
    makeInvoice({
      id: 'inv-2',
      businessId: bizId,
      invoiceNumber: 'INV-002',
      date: '2026-12-16',
      total: 2200,
      paymentMethod: 'UPI',
    }),
    makeInvoice({
      id: 'inv-3',
      businessId: bizId,
      invoiceNumber: 'INV-003',
      date: '2026-12-16',
      total: 900,
      paymentMethod: 'Cash',
      status: 'Cancelled', // Cancelled bill must not be derived
    }),
    makeInvoice({
      id: 'inv-4',
      businessId: bizId,
      invoiceNumber: 'INV-004',
      date: '2026-12-16',
      total: 3000,
      paymentMethod: 'Credit', // Unpaid credit sale must not derive immediate cash/bank inflow
    }),
  ];

  const purchases: PurchaseBill[] = [
    makePurchaseBill({
      id: 'pb-1',
      businessId: bizId,
      billNumber: 'PB-101',
      date: '2026-12-16',
      mode: 'Bank transfer',
      amount: 700,
    }),
  ];

  // Cash -> Bank transfer of 800 on 2026-12-16
  bucket = addManualMoneyFlowEntry(bucket, {
    type: 'transfer',
    date: '2026-12-16',
    amount: 800,
    accountId: cashId,
    toAccountId: bankId,
    note: 'Bank deposit',
    actor: 'Admin',
  });

  // Expense of 200 paid from Cash Drawer under default "Office Expense"
  bucket = addManualMoneyFlowEntry(bucket, {
    type: 'expense',
    date: '2026-12-16',
    amount: 200,
    accountId: cashId,
    categoryId: getDefaultOfficeExpenseCategoryId(bizId),
    note: 'Courier',
    actor: 'Admin',
  });

  // Other Money In of 500 to Bank
  bucket = addManualMoneyFlowEntry(bucket, {
    type: 'money_in',
    date: '2026-12-16',
    amount: 500,
    accountId: bankId,
    partyOrSource: 'Owner Top-up',
    note: 'Working capital',
    actor: 'Admin',
  });

  const ledger = deriveMoneyFlowLedgerRows({ bucket, invoices, purchaseBills: purchases });
  const dash = computeMoneyFlowDashboard(bucket, ledger, '2026-12-16');

  // Cash: 1000 opening + 1500 sales - 800 transfer - 200 expense = 1500
  assert.equal(dash.totalCashBalance, 1500);
  // Bank: 0 opening + 2200 UPI sales + 800 transfer + 500 money_in - 700 purchase = 2800
  assert.equal(dash.totalBankBalance, 2800);
  // Liquid = 4300; Today In = 2200 + 500 = 2700 (excludes 800 internal transfer); Today Out = 700 + 200 = 900
  assert.equal(dash.totalLiquidBalance, 4300);
  assert.equal(dash.todayInflow, 2700);
  assert.equal(dash.todayOutflow, 900);
  assert.equal(dash.todayNet, 1800);

  // Account statement date-filter carries pre-range net into openingBalanceAsOfFrom
  const cashStmt = buildAccountStatement(bucket, ledger, cashId, '2026-12-16', '2026-12-16');
  assert.equal(cashStmt.openingBalanceAsOfFrom, 2500); // 1000 opening + 1500 on Dec 15
  assert.equal(cashStmt.totalCredits, 0);
  assert.equal(cashStmt.totalDebits, 1000); // 800 transfer + 200 expense
  assert.equal(cashStmt.closingBalance, 1500);
});

test('Payment-mode mapping effectiveFrom applies forward only without altering past transactions', () => {
  const bizId = 'biz-map-1';
  let bucket = createDefaultMoneyFlowBucket(bizId);
  const primaryBankId = getDefaultBankAccountId(bizId);

  bucket = addBankAccountToBucket(bucket, {
    name: 'HDFC Current',
    bankName: 'HDFC',
    accountLast4: '4321',
    openingBalance: 0,
    actor: 'Admin',
  });
  const hdfcId = bucket.accounts.find((a) => a.name === 'HDFC Current')!.id;

  // Reject Cash -> Bank and UPI -> Cash mismatches
  assert.throws(() =>
    addPaymentModeMappingRule(bucket, {
      mode: 'Cash',
      accountId: hdfcId,
      effectiveFrom: '2026-12-15',
      actor: 'Admin',
    }),
  );
  assert.throws(() =>
    addPaymentModeMappingRule(bucket, {
      mode: 'UPI',
      accountId: getDefaultCashAccountId(bizId),
      effectiveFrom: '2026-12-15',
      actor: 'Admin',
    }),
  );

  // Remap UPI -> HDFC effective 2026-12-15
  bucket = addPaymentModeMappingRule(bucket, {
    mode: 'UPI',
    accountId: hdfcId,
    effectiveFrom: '2026-12-15',
    actor: 'Admin',
    note: 'Switched QR to HDFC',
  });

  assert.equal(resolveAccountForPaymentMode('UPI', '2026-12-14', bucket).id, primaryBankId);
  assert.equal(resolveAccountForPaymentMode('UPI', '2026-12-15', bucket).id, hdfcId);
  assert.equal(resolveAccountForPaymentMode('UPI', '2026-12-17', bucket).id, hdfcId);

  const invoices = [
    makeInvoice({
      id: 'inv-old',
      businessId: bizId,
      invoiceNumber: 'INV-OLD',
      date: '2026-12-14',
      total: 1000,
      paymentMethod: 'UPI',
    }),
    makeInvoice({
      id: 'inv-new',
      businessId: bizId,
      invoiceNumber: 'INV-NEW',
      date: '2026-12-15',
      total: 600,
      paymentMethod: 'UPI',
    }),
  ];

  const ledger = deriveMoneyFlowLedgerRows({ bucket, invoices, purchaseBills: [] });
  const dash = computeMoneyFlowDashboard(bucket, ledger, '2026-12-15');
  assert.equal(
    dash.accountBalances.find((b) => b.account.id === primaryBankId)!.currentBalance,
    1000,
  );
  assert.equal(
    dash.accountBalances.find((b) => b.account.id === hdfcId)!.currentBalance,
    600,
  );
});

test('Nested expense category tree (3 levels), default Office Expense, edit/cancel without hard delete, and reports', () => {
  const bizId = 'biz-cat-1';
  let bucket = createDefaultMoneyFlowBucket(bizId);
  assert.equal(
    bucket.categories.some((c) => c.name === 'Office Expense' && c.level === 1),
    true,
  );

  bucket = createExpenseCategory(bucket, { name: 'Food', parentId: null, actor: 'Admin' });
  const food = bucket.categories.find((c) => c.name === 'Food')!;
  bucket = createExpenseCategory(bucket, { name: 'Tea', parentId: food.id, actor: 'Admin' });
  const tea = bucket.categories.find((c) => c.name === 'Tea')!;
  bucket = createExpenseCategory(bucket, { name: 'Office', parentId: tea.id, actor: 'Admin' });
  const officeTea = bucket.categories.find((c) => c.name === 'Office' && c.parentId === tea.id)!;

  assert.equal(getCategoryBreadcrumb(bucket.categories, officeTea.id), 'Food > Tea > Office');

  // Level 4 is blocked cleanly
  assert.throws(() =>
    createExpenseCategory(bucket, { name: 'Milk', parentId: officeTea.id, actor: 'Admin' }),
  );

  // Rename category preserves audit history
  bucket = updateExpenseCategory(bucket, {
    categoryId: tea.id,
    name: 'Tea & Coffee',
    actor: 'Admin',
    reason: 'Clarified subcategory',
  });
  assert.equal(
    getCategoryBreadcrumb(bucket.categories, officeTea.id),
    'Food > Tea & Coffee > Office',
  );

  // Add expense, edit with reason, and cancel without deleting
  const cashId = getDefaultCashAccountId(bizId);
  bucket = addManualMoneyFlowEntry(bucket, {
    type: 'expense',
    date: '2026-12-16',
    amount: 120,
    accountId: cashId,
    categoryId: officeTea.id,
    note: 'Evening tea',
    attachmentName: 'tea-receipt.jpg',
    actor: 'Admin',
  });
  const ent1 = bucket.entries[0];

  bucket = addManualMoneyFlowEntry(bucket, {
    type: 'expense',
    date: '2026-12-16',
    amount: 500,
    accountId: cashId,
    categoryId: getDefaultOfficeExpenseCategoryId(bizId),
    note: 'Stationery',
    actor: 'Admin',
  });
  const ent2 = bucket.entries[0];

  // Missing reason fails
  assert.throws(() =>
    updateManualMoneyFlowEntry(bucket, {
      entryId: ent1.id,
      date: '2026-12-16',
      amount: 150,
      accountId: cashId,
      categoryId: officeTea.id,
      note: 'Evening tea updated',
      actor: 'Admin',
      reason: ' ',
    }),
  );

  bucket = updateManualMoneyFlowEntry(bucket, {
    entryId: ent1.id,
    date: '2026-12-16',
    amount: 150,
    accountId: cashId,
    categoryId: officeTea.id,
    note: 'Evening tea updated',
    actor: 'Admin',
    reason: 'Receipt included snacks',
  });

  // Cancel ent2 (no hard delete: entry stays with status Cancelled + audit entry)
  bucket = cancelManualMoneyFlowEntry(bucket, {
    entryId: ent2.id,
    actor: 'Admin',
    reason: 'Entered twice by mistake',
  });
  assert.equal(bucket.entries.length, 2);
  assert.equal(bucket.entries.find((e) => e.id === ent2.id)!.status, 'Cancelled');
  assert.equal(bucket.auditLogs.some((a) => a.action === 'Cancelled'), true);

  const ledger = deriveMoneyFlowLedgerRows({ bucket, invoices: [], purchaseBills: [] });
  const expSummary = computeExpenseByCategory(ledger, bucket.categories);
  assert.equal(expSummary.length, 1);
  assert.equal(expSummary[0].categoryPath, 'Food > Tea & Coffee > Office');
  assert.equal(expSummary[0].topCategoryName, 'Food');
  assert.equal(expSummary[0].totalAmount, 150);

  const monthly = computeCashFlowPeriods(ledger, 'monthly');
  assert.equal(monthly[0].expenses, 150);

  const csv = buildMoneyFlowCsv(['Category', 'Amount'], [[expSummary[0].categoryPath, expSummary[0].totalAmount]]);
  assert.match(csv, /Food > Tea & Coffee > Office,150/);
});

test('Money Flow gating: Admin-only, hidden unless enabled, read-only when expired, no cross-business mixing, and Owner read-only summary', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const seed = createInitialPlatformState(ref);

  // Hidden for store without money_flow (kovai) and for Cashier even when enabled
  assert.equal(getVisibleShopNavIds('admin', ['inventory_stock']).includes('money_flow'), false);
  assert.equal(getVisibleShopNavIds('admin', ['inventory_stock', 'money_flow']).includes('money_flow'), true);
  assert.equal(getVisibleShopNavIds('cashier', ['inventory_stock', 'money_flow']).includes('money_flow'), false);
  assert.equal(canAccessShopView('cashier', 'money_flow', ['money_flow']), false);
  assert.equal(isMoneyFlowAllowed('cashier', ['money_flow']), false);
  assert.equal(isMoneyFlowAllowed('admin', ['money_flow']), true);

  // Expired Money Flow add-on -> writable = false (read-only) while nav remains enabled for view/export
  const stateWithExpiredMf = applyStoreAddOnInState(seed, {
    storeId: 'store-kovai-trial',
    addOnId: 'money_flow',
    amountInr: 900,
    startDate: '2026-11-01',
    preset: 'custom',
    customEndDate: '2026-12-01',
    changedBy: 'spidergridsolutions@gmail.com',
    referenceDate: '2026-11-01',
  });
  const kovaiStore = stateWithExpiredMf.stores.find((s) => s.id === 'store-kovai-trial')!;
  const access = isStoreAddOnWritable(kovaiStore, 'money_flow', '2026-12-16');
  assert.equal(access.enabled, true);
  assert.equal(access.writable, false);
  assert.equal(access.status, 'Expired');

  // Strict With-GST vs Without-GST storage separation + Owner read-only summary
  const mem = new MemoryStorage();
  const bizGst = 'biz-ks-electronics';
  const bizNonGst = 'biz-ks-supermart';

  let gstBucket = loadMoneyFlowBucket(bizGst, mem);
  gstBucket = addManualMoneyFlowEntry(gstBucket, {
    type: 'money_in',
    date: '2026-12-16',
    amount: 4200,
    accountId: getDefaultCashAccountId(bizGst),
    note: 'GST business only',
    actor: 'Admin',
  });
  saveMoneyFlowBucket(bizGst, gstBucket, mem);

  const nonGstBucket = loadMoneyFlowBucket(bizNonGst, mem);
  assert.equal(nonGstBucket.entries.length, 0);

  const muruganStores = seed.stores.filter((s) => s.ownerGroupId === 'owner-murugan');
  const ownerSummary = buildOwnerMultiStoreSummary(
    muruganStores,
    {
      getInvoices: () => [],
      getItems: () => [],
      getPurchaseBills: () => [],
      getMoneyFlowBucket: (id) => loadMoneyFlowBucket(id, mem),
    },
    ref,
  );
  const gstBranch = ownerSummary.allBusinessReports.find((b) => b.businessId === bizGst)!;
  const nonGstBranch = ownerSummary.allBusinessReports.find((b) => b.businessId === bizNonGst)!;
  assert.equal(gstBranch.moneyFlow?.cashBalance, 4200);
  assert.equal(nonGstBranch.moneyFlow?.cashBalance, 0);
});
