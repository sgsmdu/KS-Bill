import test from 'node:test';
import assert from 'node:assert/strict';
import { authzProvider } from '../auth/authzProvider';
import { createInitialPlatformState } from '../data/platformSeed';
import { MemoryStorage } from '../repositories/localBillingRepository';
import { applyStoreAddOnInState } from '../services/platformStore';
import { loadMoneyFlowBucket, saveMoneyFlowBucket } from '../services/moneyFlowStore';
import { loadPartnerBucket, savePartnerBucket } from '../services/partnerStore';
import { CompletedBill } from '../types/billing';
import { ManagedProduct } from '../types/inventory';
import { isStoreAddOnWritable } from './addOnLogic';
import {
  addManualMoneyFlowEntry,
  computeMoneyFlowDashboard,
  createDefaultMoneyFlowBucket,
  deriveMoneyFlowLedgerRows,
  getDefaultBankAccountId,
  getDefaultCashAccountId,
  getDefaultOfficeExpenseCategoryId,
} from './moneyFlowLogic';
import { buildOwnerMultiStoreSummary } from './ownerReports';
import {
  addPartnerToBucket,
  cancelPartnerLedgerEntry,
  computeEffectivePartnerShares,
  computePartnerPeriodProfitSharing,
  createDefaultPartnerBucket,
  markPeriodAsDistributed,
  recordPartnerLedgerEntry,
  setPartnerShareModeInBucket,
  updatePartnerInBucket,
} from './partnerLogic';
import {
  canAccessShopView,
  getVisibleShopNavIds,
  isPartnerModuleAllowed,
} from './shopGating';

function makeProduct(id: string, businessId: string, price: number, cost: number): ManagedProduct {
  return {
    id,
    businessId,
    plu: '1',
    shortcutCode: 'P1',
    sku: 'SKU1',
    barcode: '',
    name: 'Test Item',
    shortName: 'Item',
    tamilName: '',
    categoryId: 'accessories',
    price,
    taxRate: 0,
    unit: 'pcs',
    stock: 100,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
    purchasePrice: cost,
    minStock: 5,
    brand: '',
    rackNumber: '',
    marginType: 'flat',
    marginValue: price - cost,
    gstMode: 'exempt',
    description: '',
    status: 'active',
    createdAt: '2026-12-01',
    updatedAt: '2026-12-01',
  };
}

function makeInvoice(params: {
  id: string;
  businessId: string;
  date: string;
  productId: string;
  qty: number;
  rate: number;
  costPerUnit: number;
}): CompletedBill {
  const total = params.qty * params.rate;
  return {
    id: params.id,
    businessId: params.businessId,
    invoiceNumber: `INV-${params.id}`,
    createdAt: params.date,
    customer: { id: 'c1', name: 'Cash Bill', phone: '', type: 'Cash Bill' },
    items: [
      {
        productId: params.productId,
        plu: '1',
        shortcutCode: 'P1',
        sku: 'SKU1',
        barcode: '',
        name: 'Test Item',
        shortName: 'Item',
        unit: 'pcs',
        rate: params.rate,
        qty: params.qty,
        discountPercent: 0,
        taxRate: 0,
        categoryId: 'accessories',
        consumptionSnapshot: {
          sellMode: 'direct',
          trackStock: true,
          capturedAt: params.date,
          unitCostPaise: Math.round(params.costPerUnit * 100),
          totalCostPaise: Math.round(params.costPerUnit * params.qty * 100),
        },
      },
    ],
    summary: {
      itemCount: 1,
      totalQty: params.qty,
      subtotal: total,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: total,
      taxTotal: 0,
      rawGrandTotal: total,
      roundOff: 0,
      grandTotal: total,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: false,
    paymentMethod: 'Cash',
    amountTendered: total,
    changeDue: 0,
    note: '',
    modeUsed: 'normal',
    status: 'Confirmed',
  };
}

test('Partner share modes (capital ratio vs manual %) and 100% total validation warning', () => {
  const bizId = 'biz-ptn-1';
  let bucket = createDefaultPartnerBucket(bizId);

  // Investor salary is always clamped to 0; Working partner keeps salary
  const a1 = addPartnerToBucket(bucket, {
    name: 'Arun Investor',
    phone: '9840011111',
    type: 'investor',
    capitalContributed: 300000,
    manualSharePercent: 60,
    monthlySalary: 9999, // must force 0
    actor: 'Admin',
  });
  bucket = a1.nextBucket;
  assert.equal(a1.createdPartner.monthlySalary, 0);

  const a2 = addPartnerToBucket(bucket, {
    name: 'Bala Working',
    phone: '9840022222',
    type: 'working',
    capitalContributed: 100000,
    manualSharePercent: 30,
    monthlySalary: 15000,
    actor: 'Admin',
  });
  bucket = a2.nextBucket;

  // Capital ratio mode: 300k / 400k = 75%, 100k / 400k = 25% -> valid 100%
  const capRes = computeEffectivePartnerShares(bucket.partners, bucket.shareMode);
  assert.equal(capRes.shareByPartnerId[a1.createdPartner.id], 75);
  assert.equal(capRes.shareByPartnerId[a2.createdPartner.id], 25);
  assert.equal(capRes.totalPercent, 100);
  assert.equal(capRes.valid, true);

  // Switch to Manual % mode -> 60% + 30% = 90% -> triggers 100% validation warning
  bucket = setPartnerShareModeInBucket(bucket, 'manual', 'Admin', '2026-12-16');
  const manBad = computeEffectivePartnerShares(bucket.partners, bucket.shareMode);
  assert.equal(manBad.totalPercent, 90);
  assert.equal(manBad.valid, false);
  assert.match(manBad.warning || '', /must equal 100%/i);

  // Update Bala manual share to 40% -> 100% valid
  bucket = updatePartnerInBucket(bucket, {
    partnerId: a2.createdPartner.id,
    name: a2.createdPartner.name,
    phone: a2.createdPartner.phone,
    type: 'working',
    capitalContributed: a2.createdPartner.capitalContributed,
    manualSharePercent: 40,
    monthlySalary: 15000,
    active: true,
    effectiveDate: '2026-12-16',
    reason: 'Equalize total manual shares to 100%',
    actor: 'Admin',
  });
  const manGood = computeEffectivePartnerShares(bucket.partners, bucket.shareMode);
  assert.equal(manGood.totalPercent, 100);
  assert.equal(manGood.valid, true);
});

test('Partner ledger posts automatically to Money Flow and calculates salary + profit share + immutable distributions', () => {
  const bizId = 'biz-ptn-2';
  let mfBucket = createDefaultMoneyFlowBucket(bizId, new Date('2026-12-01T00:00:00Z'));
  let ptnBucket = createDefaultPartnerBucket(bizId);
  const cashId = getDefaultCashAccountId(bizId);
  const bankId = getDefaultBankAccountId(bizId);

  const p1 = addPartnerToBucket(ptnBucket, {
    name: 'Ravi',
    phone: '9840033333',
    type: 'investor',
    capitalContributed: 100000,
    manualSharePercent: 50,
    monthlySalary: 0,
    actor: 'Admin',
  });
  ptnBucket = p1.nextBucket;

  const p2 = addPartnerToBucket(ptnBucket, {
    name: 'Suresh',
    phone: '9840044444',
    type: 'working',
    capitalContributed: 100000,
    manualSharePercent: 50,
    monthlySalary: 10000,
    actor: 'Admin',
  });
  ptnBucket = p2.nextBucket;

  // Capital In Rs 50,000 from Suresh via Transfer to company account -> posts Money In to Primary Bank + raises Suresh capital to 150k (ratio 40/60)
  const capIn = recordPartnerLedgerEntry(ptnBucket, mfBucket, {
    date: '2026-12-10',
    partnerId: p2.createdPartner.id,
    type: 'capital_in',
    amount: 50000,
    mode: 'Transfer to company account',
    accountId: bankId,
    reference: 'UTR-CAP-901',
    purpose: 'Additional working capital',
    actor: 'Admin',
  });
  ptnBucket = capIn.nextPartnerBucket;
  mfBucket = capIn.nextMoneyFlowBucket;
  assert.equal(
    ptnBucket.partners.find((p) => p.id === p2.createdPartner.id)!.capitalContributed,
    150000,
  );
  assert.equal(mfBucket.entries[0].id, capIn.createdEntry.linkedMoneyFlowEntryId);
  assert.equal(mfBucket.entries[0].type, 'money_in');

  // Investor cannot receive salary_paid
  assert.throws(() =>
    recordPartnerLedgerEntry(ptnBucket, mfBucket, {
      date: '2026-12-15',
      partnerId: p1.createdPartner.id,
      type: 'salary_paid',
      amount: 5000,
      mode: 'Cash',
      accountId: cashId,
      reference: 'V-1',
      purpose: 'Salary',
      actor: 'Admin',
    }),
  );

  // Pay Suresh monthly salary Rs 10,000 in Cash
  const salPaid = recordPartnerLedgerEntry(ptnBucket, mfBucket, {
    date: '2026-12-15',
    partnerId: p2.createdPartner.id,
    type: 'salary_paid',
    amount: 10000,
    mode: 'Cash',
    accountId: cashId,
    reference: 'V-SAL-1',
    purpose: 'Dec salary',
    actor: 'Admin',
  });
  ptnBucket = salPaid.nextPartnerBucket;
  mfBucket = salPaid.nextMoneyFlowBucket;

  // Record a Money Flow expense Rs 5,000 and Sales Invoice profit Rs 35,000 (Rev 85k - COGS 50k)
  mfBucket = addManualMoneyFlowEntry(mfBucket, {
    type: 'expense',
    date: '2026-12-12',
    amount: 5000,
    accountId: cashId,
    categoryId: getDefaultOfficeExpenseCategoryId(bizId),
    note: 'Rent & EB',
    actor: 'Admin',
  });

  const prod = makeProduct('item-1', bizId, 850, 500);
  const invoices = [
    makeInvoice({
      id: '101',
      businessId: bizId,
      date: '2026-12-16',
      productId: prod.id,
      qty: 100,
      rate: 850,
      costPerUnit: 500,
    }),
  ];

  // Check Money Flow balances reflect both invoice cash & partner ledger postings
  const mfLedger = deriveMoneyFlowLedgerRows({ bucket: mfBucket, invoices, purchaseBills: [] });
  const mfDash = computeMoneyFlowDashboard(mfBucket, mfLedger, '2026-12-16');
  // Cash: +85000 (sales) - 10000 (partner salary) - 5000 (expense) = 70000
  assert.equal(mfDash.totalCashBalance, 70000);
  // Bank: +50000 (capital_in) = 50000
  assert.equal(mfDash.totalBankBalance, 50000);

  // Profit sharing for 2026-12:
  // Sales Profit = 35000; Expenses = 5000; Partner Salaries = 10000 => Net Profit = 20000
  // Capital shares after capital_in: Ravi 100k (40%), Suresh 150k (60%)
  const calc = computePartnerPeriodProfitSharing({
    partnerBucket: ptnBucket,
    moneyFlowBucket: mfBucket,
    invoices,
    items: [prod],
    periodType: 'monthly',
    periodKey: '2026-12',
  });
  assert.equal(calc.salesProfit, 35000);
  assert.equal(calc.expenses, 5000);
  assert.equal(calc.partnerSalaries, 10000);
  assert.equal(calc.netProfit, 20000);

  const raviLine = calc.lines.find((l) => l.partnerId === p1.createdPartner.id)!;
  const sureshLine = calc.lines.find((l) => l.partnerId === p2.createdPartner.id)!;
  assert.equal(raviLine.sharePercent, 40);
  assert.equal(raviLine.shareDue, 8000);
  assert.equal(raviLine.balancePayable, 8000);
  assert.equal(sureshLine.sharePercent, 60);
  assert.equal(sureshLine.salaryDue, 10000);
  assert.equal(sureshLine.shareDue, 12000);
  assert.equal(sureshLine.totalPaidOut, 10000); // Salary already paid
  assert.equal(sureshLine.balancePayable, 12000); // 10k + 12k - 10k

  // Mark period as distributed (closes period)
  ptnBucket = markPeriodAsDistributed(ptnBucket, calc, { actor: 'Admin', note: 'Dec payout' });

  // Later change Suresh's capital effective 2027-01-01 -> past closed Dec 2026 NEVER recalculates!
  ptnBucket = updatePartnerInBucket(ptnBucket, {
    partnerId: p2.createdPartner.id,
    name: p2.createdPartner.name,
    phone: p2.createdPartner.phone,
    type: 'working',
    capitalContributed: 300000,
    manualSharePercent: 75,
    monthlySalary: 20000,
    active: true,
    effectiveDate: '2027-01-01',
    reason: 'New year capital increase',
    actor: 'Admin',
  });
  const decRecheck = computePartnerPeriodProfitSharing({
    partnerBucket: ptnBucket,
    moneyFlowBucket: mfBucket,
    invoices,
    items: [prod],
    periodType: 'monthly',
    periodKey: '2026-12',
  });
  assert.equal(decRecheck.isClosedSnapshot, true);
  assert.equal(
    decRecheck.lines.find((l) => l.partnerId === p2.createdPartner.id)!.shareDue,
    12000,
  );

  // Cancel test (Capital In reversed cleanly in Partner & Money Flow without hard delete)
  const cancelled = cancelPartnerLedgerEntry(ptnBucket, mfBucket, {
    entryId: capIn.createdEntry.id,
    actor: 'Admin',
    reason: 'Test reversal',
  });
  assert.equal(
    cancelled.nextPartnerBucket.ledger.find((l) => l.id === capIn.createdEntry.id)!.status,
    'Cancelled',
  );
  assert.equal(
    cancelled.nextMoneyFlowBucket.entries.find(
      (m) => m.id === capIn.createdEntry.linkedMoneyFlowEntryId,
    )!.status,
    'Cancelled',
  );
});

test('Partner gating: requires Money Flow, Admin-only, read-only when expired, no partner logins, isolated per business & Owner read-only', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const seed = createInitialPlatformState(ref);

  // Without money_flow, partner nav/access is denied
  assert.equal(isPartnerModuleAllowed('admin', ['partner_money_flow']), false);
  assert.equal(isPartnerModuleAllowed('admin', ['money_flow', 'partner_money_flow']), true);
  assert.equal(
    getVisibleShopNavIds('admin', ['money_flow', 'partner_money_flow']).includes('partner'),
    true,
  );

  // Cashier has zero access
  assert.equal(isPartnerModuleAllowed('cashier', ['money_flow', 'partner_money_flow']), false);
  assert.equal(
    canAccessShopView('cashier', 'partner', ['money_flow', 'partner_money_flow']),
    false,
  );

  // Partner emails NEVER get login access
  const partnerLogin = authzProvider.resolveLoginForGoogleEmail('ravi.partner@gmail.com', seed);
  assert.equal(partnerLogin.authorized, false);

  // Expired partner add-on => read-only (writable = false)
  const stateExpiredPartner = applyStoreAddOnInState(seed, {
    storeId: 'store-kovai-trial',
    addOnId: 'partner_money_flow',
    amountInr: 1500,
    startDate: '2026-11-01',
    preset: 'custom',
    customEndDate: '2026-12-01',
    changedBy: 'spidergridsolutions@gmail.com',
    referenceDate: '2026-11-01',
  });
  const kovai = stateExpiredPartner.stores.find((s) => s.id === 'store-kovai-trial')!;
  const partnerAccess = isStoreAddOnWritable(kovai, 'partner_money_flow', '2026-12-16');
  assert.equal(partnerAccess.enabled, true);
  assert.equal(partnerAccess.writable, false);

  // Strict per-business separation + Owner read-only partner summary
  const mem = new MemoryStorage();
  const bizGst = 'biz-ks-electronics';
  const bizNonGst = 'biz-ks-supermart';

  const mfGst = loadMoneyFlowBucket(bizGst, mem);
  saveMoneyFlowBucket(bizGst, mfGst, mem);

  let ptnGst = loadPartnerBucket(bizGst, mem);
  ptnGst = addPartnerToBucket(ptnGst, {
    name: 'GST Partner A',
    phone: '9840055555',
    type: 'investor',
    capitalContributed: 200000,
    manualSharePercent: 100,
    monthlySalary: 0,
    actor: 'Admin',
  }).nextBucket;
  savePartnerBucket(bizGst, ptnGst, mem);

  // Non-GST business remains completely empty
  assert.equal(loadPartnerBucket(bizNonGst, mem).partners.length, 0);

  const muruganStores = seed.stores.filter((s) => s.ownerGroupId === 'owner-murugan');
  const ownerSummary = buildOwnerMultiStoreSummary(
    muruganStores,
    {
      getInvoices: () => [],
      getItems: () => [],
      getPurchaseBills: () => [],
      getMoneyFlowBucket: (id) => loadMoneyFlowBucket(id, mem),
      getPartnerBucket: (id) => loadPartnerBucket(id, mem),
    },
    ref,
  );
  const gstReport = ownerSummary.allBusinessReports.find((b) => b.businessId === bizGst)!;
  const nonGstReport = ownerSummary.allBusinessReports.find((b) => b.businessId === bizNonGst)!;
  assert.equal(gstReport.partnerTrack?.totalCapital, 200000);
  assert.equal(nonGstReport.partnerTrack?.totalCapital, 0);
});
