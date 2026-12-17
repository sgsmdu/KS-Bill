import test from 'node:test';
import assert from 'node:assert/strict';
import { authzProvider } from '../auth/authzProvider';
import { createInitialPlatformState } from '../data/platformSeed';
import { createDefaultAdminSettings } from './adminSettings';
import { cancelAndReissueInvoiceAtomic } from './cancelReissueLogic';
import { confirmInvoiceWithStockAtomic } from './itemRecipeLogic';
import { LocalBillingRepository, MemoryStorage } from '../repositories/localBillingRepository';
import { CompletedBill } from '../types/billing';
import { CustomerLedgerEntry } from '../types/directory';

test('Phase 5: Only Admin can Cancel + Reissue; Cashier and Owner are rejected', async () => {
  const state = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));
  const adminRes = authzProvider.resolveLoginForGoogleEmail('anitha.admin@gmail.com', state);
  const cashierRes = authzProvider.resolveLoginForGoogleEmail('karthik.cashier@gmail.com', state);
  const ownerRes = authzProvider.resolveLoginForGoogleEmail('murugan.owner@gmail.com', state);
  assert.equal(adminRes.authorized, true);
  assert.equal(cashierRes.authorized, true);
  assert.equal(ownerRes.authorized, true);
  if (!adminRes.authorized || !cashierRes.authorized || !ownerRes.authorized) return;

  const repo = new LocalBillingRepository({
    disableIndexedDb: true,
    legacyStorage: new MemoryStorage(),
  });
  await repo.init();

  const bizId = 'biz-ks-electronics';
  const items = repo.listItems(bizId);
  const targetProd = items[0];
  const startStock = targetProd.stock;
  const featureFlags = createDefaultAdminSettings().businesses[bizId].featureFlags;

  // Create initial confirmed bill for a real customer (so customer ledger has Sales Invoice + Payment Received)
  const customer = {
    id: 'cust-3',
    name: 'Apex Tech Solutions Pvt Ltd',
    phone: '9820177412',
    type: 'Business' as const,
  };
  const origBill: CompletedBill = {
    id: 'bill-orig-1',
    businessId: bizId,
    invoiceNumber: 'KS-2026-0050',
    createdAt: '16 Dec 2026, 10:00 AM',
    customer,
    items: [
      {
        productId: targetProd.id,
        plu: targetProd.plu,
        shortcutCode: targetProd.shortcutCode,
        sku: targetProd.sku,
        barcode: targetProd.barcode,
        name: targetProd.name,
        shortName: targetProd.shortName,
        unit: targetProd.unit,
        rate: 1000,
        qty: 3,
        discountPercent: 0,
        taxRate: 0,
        categoryId: targetProd.categoryId,
      },
    ],
    summary: {
      itemCount: 1,
      totalQty: 3,
      subtotal: 3000,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: 3000,
      taxTotal: 0,
      rawGrandTotal: 3000,
      roundOff: 0,
      grandTotal: 3000,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: false,
    paymentMethod: 'UPI',
    amountTendered: 3000,
    changeDue: 0,
    note: '',
    modeUsed: 'normal',
    status: 'Confirmed',
  };

  const confirmed = confirmInvoiceWithStockAtomic({
    businessId: bizId,
    bill: origBill,
    items,
    movements: repo.listMovements(bizId),
    featureFlags,
    actorName: adminRes.session.displayName,
  });

  // Stock deducted by 3
  const stockAfterOrig = confirmed.items.find((p) => p.id === targetProd.id)!.stock;
  assert.equal(stockAfterOrig, startStock - 3);

  const initialLedger: CustomerLedgerEntry[] = [
    {
      id: 'cl-pay-1',
      businessId: bizId,
      customerId: customer.id,
      date: '16 Dec 2026',
      reference: 'RCPT-0050',
      type: 'Payment Received',
      debit: 0,
      credit: 3000,
      paymentMode: 'UPI',
      notes: 'Original payment',
      status: 'Confirmed',
    },
    {
      id: 'cl-inv-1',
      businessId: bizId,
      customerId: customer.id,
      date: '16 Dec 2026',
      reference: 'KS-2026-0050',
      type: 'Sales Invoice',
      debit: 3000,
      credit: 0,
      paymentMode: 'UPI',
      notes: 'Original invoice',
      status: 'Confirmed',
    },
  ];

  // Cashier & Owner must be rejected
  assert.throws(() => {
    cancelAndReissueInvoiceAtomic({
      session: cashierRes.session,
      businessId: bizId,
      storeId: 'store-murugan-ent',
      originalBillId: origBill.id!,
      reason: 'Qty change',
      nextItems: [{ ...origBill.items[0], qty: 2 }],
      nextPaymentMethod: 'Cash',
      nextAmountTendered: 2000,
      items: confirmed.items,
      movements: confirmed.movements,
      invoices: [confirmed.bill],
      currentInvoiceCounter: 51,
      featureFlags,
      customerLedger: initialLedger,
    });
  }, /Only Admin/i);

  assert.throws(() => {
    cancelAndReissueInvoiceAtomic({
      session: ownerRes.session,
      businessId: bizId,
      storeId: 'store-murugan-ent',
      originalBillId: origBill.id!,
      reason: 'Qty change',
      nextItems: [{ ...origBill.items[0], qty: 2 }],
      nextPaymentMethod: 'Cash',
      nextAmountTendered: 2000,
      items: confirmed.items,
      movements: confirmed.movements,
      invoices: [confirmed.bill],
      currentInvoiceCounter: 51,
      featureFlags,
      customerLedger: initialLedger,
    });
  }, /Only Admin/i);

  // Blank reason must be rejected
  assert.throws(() => {
    cancelAndReissueInvoiceAtomic({
      session: adminRes.session,
      businessId: bizId,
      storeId: 'store-murugan-ent',
      originalBillId: origBill.id!,
      reason: '   ',
      nextItems: [{ ...origBill.items[0], qty: 2 }],
      nextPaymentMethod: 'Cash',
      nextAmountTendered: 2000,
      items: confirmed.items,
      movements: confirmed.movements,
      invoices: [confirmed.bill],
      currentInvoiceCounter: 51,
      featureFlags,
      customerLedger: initialLedger,
    });
  }, /reason is required/i);

  // Valid Admin Cancel + Reissue: qty changed from 3 to 2, UPI 3000 -> Cash 2000
  const result = cancelAndReissueInvoiceAtomic({
    session: adminRes.session,
    businessId: bizId,
    storeId: 'store-murugan-ent',
    originalBillId: origBill.id!,
    reason: 'Customer reduced quantity from 3 to 2',
    nextItems: [{ ...origBill.items[0], qty: 2 }],
    nextPaymentMethod: 'Cash',
    nextAmountTendered: 2000,
    items: confirmed.items,
    movements: confirmed.movements,
    invoices: [confirmed.bill],
    currentInvoiceCounter: 51,
    featureFlags,
    customerLedger: initialLedger,
  });

  // 1. Original bill is Cancelled and linked; cancelled number is NEVER reused
  assert.equal(result.cancelledBill.status, 'Cancelled');
  assert.equal(result.cancelledBill.cancellationReason, 'Customer reduced quantity from 3 to 2');
  assert.notEqual(result.reissuedBill.invoiceNumber, origBill.invoiceNumber);
  assert.equal(result.reissuedBill.invoiceNumber, 'KS-2026-0051');
  assert.equal(result.nextInvoiceCounter, 52);
  assert.equal(result.reissuedBill.reissuedFromInvoiceNumber, 'KS-2026-0050');
  assert.equal(result.cancelledBill.reissuedToInvoiceNumber, 'KS-2026-0051');

  // 2. Stock reversed (+3) and reposted (-2) => net stock = startStock - 2
  const stockAfterReissue = result.items.find((p) => p.id === targetProd.id)!.stock;
  assert.equal(stockAfterReissue, startStock - 2);

  // 3. Old ledger entries cancelled; new confirmed ledger entries posted for 2000
  const confirmedLedger = result.customerLedger.filter((e) => e.status === 'Confirmed');
  const cancelledLedger = result.customerLedger.filter((e) => e.status === 'Cancelled');
  assert.equal(cancelledLedger.length, 2);
  assert.equal(confirmedLedger.length, 2);
  assert.equal(
    confirmedLedger.find((e) => e.type === 'Sales Invoice')?.debit,
    2000,
  );
  assert.equal(
    confirmedLedger.find((e) => e.type === 'Payment Received')?.credit,
    2000,
  );

  // 4. Audit log captures who, when, reason, and before/after
  assert.equal(result.auditEntry.actorEmail, 'anitha.admin@gmail.com');
  assert.equal(result.auditEntry.reason, 'Customer reduced quantity from 3 to 2');
  assert.equal(result.auditEntry.before.invoiceNumber, 'KS-2026-0050');
  assert.equal(result.auditEntry.before.grandTotal, 3000);
  assert.equal(result.auditEntry.after.invoiceNumber, 'KS-2026-0051');
  assert.equal(result.auditEntry.after.grandTotal, 2000);
});
