import test from 'node:test';
import assert from 'node:assert/strict';
import { authzProvider } from '../auth/authzProvider';
import { createInitialPlatformState } from '../data/platformSeed';
import { CompletedBill } from '../types/billing';
import { ManagedProduct } from '../types/inventory';
import { buildOwnerMultiStoreSummary } from './ownerReports';

function makeBill(overrides: Partial<CompletedBill>): CompletedBill {
  return {
    id: overrides.id ?? 'bill-1',
    businessId: overrides.businessId ?? 'biz-1',
    invoiceNumber: overrides.invoiceNumber ?? 'KS-2026-0001',
    createdAt: overrides.createdAt ?? '16 Dec 2026, 10:00 AM',
    customer: { id: 'walkin', name: 'Walk-in', phone: '', type: 'Cash Bill' },
    items: [],
    summary: overrides.summary ?? {
      itemCount: 1,
      totalQty: 1,
      subtotal: 1000,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: 1000,
      taxTotal: 180,
      rawGrandTotal: 1180,
      roundOff: 0,
      grandTotal: 1180,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: true,
    paymentMethod: overrides.paymentMethod ?? 'UPI',
    amountTendered: overrides.amountTendered ?? 1180,
    changeDue: 0,
    note: '',
    modeUsed: 'normal',
    status: overrides.status ?? 'Confirmed',
  };
}

function makeItem(businessId: string, stock: number, purchasePrice: number): ManagedProduct {
  return {
    id: `item-${businessId}`,
    businessId,
    plu: '101',
    shortcutCode: 'IT',
    sku: 'SKU1',
    barcode: '8901',
    name: 'Test Item',
    shortName: 'Test Item',
    tamilName: 'பொருள்',
    categoryId: 'other',
    price: purchasePrice * 1.2,
    purchasePrice,
    taxRate: 18,
    unit: 'Nos',
    stock,
    minStock: 5,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
    brand: 'TestBrand',
    rackNumber: 'R-01',
    marginType: 'percent',
    marginValue: 20,
    gstMode: 'exclusive',
    description: 'Test product',
    status: 'active',
    createdAt: '2026-12-01',
    updatedAt: '2026-12-16',
  };
}

test('Phase 4: Owner is strictly read-only and NEVER gets a merged With-GST / Without-GST grand total', () => {
  const ref = new Date('2026-12-16T10:00:00Z');
  const state = createInitialPlatformState(ref);

  const login = authzProvider.resolveLoginForGoogleEmail('murugan.owner@gmail.com', state);
  assert.equal(login.authorized, true);
  if (!login.authorized) return;

  assert.equal(login.session.role, 'owner');
  assert.equal(
    authzProvider.canPerformBillAction(login.session, 'create_bill', state.stores[1]).allowed,
    false,
  );
  assert.equal(
    authzProvider.canPerformBillAction(login.session, 'cancel_reissue_bill', state.stores[1])
      .allowed,
    false,
  );
  assert.equal(
    authzProvider.canPerformBillAction(login.session, 'edit_shop_settings', state.stores[1])
      .allowed,
    false,
  );
  assert.equal(
    authzProvider.canPerformBillAction(login.session, 'view_reports', state.stores[1]).allowed,
    true,
  );

  const ownerStores = state.stores.filter((s) =>
    (login.session.ownerStoreIds ?? []).includes(s.id),
  );
  assert.equal(ownerStores.length, 2);

  // Store 1 has biz-ks-electronics (With GST) and biz-ks-supermart (Without GST)
  // Store 2 has biz-ks-restaurant (With GST)
  const invoicesByBiz: Record<string, CompletedBill[]> = {
    'biz-ks-electronics': [
      makeBill({
        id: 'b1',
        businessId: 'biz-ks-electronics',
        createdAt: '16 Dec 2026, 09:30 AM',
        paymentMethod: 'UPI',
        summary: {
          itemCount: 1,
          totalQty: 1,
          subtotal: 1000,
          lineDiscountTotal: 0,
          billDiscountAmount: 0,
          taxableTotal: 1000,
          taxTotal: 180,
          rawGrandTotal: 1180,
          roundOff: 0,
          grandTotal: 1180,
        },
      }),
      // Cancelled bills must not be counted in sales totals
      makeBill({
        id: 'b1-can',
        businessId: 'biz-ks-electronics',
        status: 'Cancelled',
        createdAt: '16 Dec 2026, 09:40 AM',
      }),
    ],
    'biz-ks-supermart': [
      makeBill({
        id: 'b2',
        businessId: 'biz-ks-supermart',
        createdAt: '16 Dec 2026, 10:15 AM',
        paymentMethod: 'Cash',
        summary: {
          itemCount: 1,
          totalQty: 1,
          subtotal: 500,
          lineDiscountTotal: 0,
          billDiscountAmount: 0,
          taxableTotal: 500,
          taxTotal: 0,
          rawGrandTotal: 500,
          roundOff: 0,
          grandTotal: 500,
        },
      }),
    ],
    'biz-ks-restaurant': [
      makeBill({
        id: 'b3',
        businessId: 'biz-ks-restaurant',
        createdAt: '05 Dec 2026, 08:00 PM', // same month, different day
        paymentMethod: 'Card',
        summary: {
          itemCount: 1,
          totalQty: 1,
          subtotal: 2000,
          lineDiscountTotal: 0,
          billDiscountAmount: 0,
          taxableTotal: 2000,
          taxTotal: 100,
          rawGrandTotal: 2100,
          roundOff: 0,
          grandTotal: 2100,
        },
      }),
    ],
  };

  const itemsByBiz: Record<string, ManagedProduct[]> = {
    'biz-ks-electronics': [makeItem('biz-ks-electronics', 10, 500)],
    'biz-ks-supermart': [makeItem('biz-ks-supermart', 20, 100)],
    'biz-ks-restaurant': [makeItem('biz-ks-restaurant', 3, 400)], // low stock (<=5)
  };

  const summary = buildOwnerMultiStoreSummary(
    ownerStores,
    {
      getInvoices: (id) => invoicesByBiz[id] ?? [],
      getItems: (id) => itemsByBiz[id] ?? [],
    },
    ref,
  );

  // Strictly separated With-GST vs Without-GST summaries (no combinedGrandTotal property)
  assert.equal('combinedGrandTotal' in summary, false);
  assert.equal(summary.withGstGrandSummary.businessCount, 2);
  assert.equal(summary.withGstGrandSummary.dailySalesInr, 1180);
  assert.equal(summary.withGstGrandSummary.monthlySalesInr, 3280); // 1180 + 2100
  assert.equal(summary.withGstGrandSummary.totalTaxInr, 280); // 180 + 100
  assert.equal(summary.withGstGrandSummary.stockValueInr, 6200); // 5000 + 1200

  assert.equal(summary.withoutGstGrandSummary.businessCount, 1);
  assert.equal(summary.withoutGstGrandSummary.dailySalesInr, 500);
  assert.equal(summary.withoutGstGrandSummary.monthlySalesInr, 500);
  assert.equal(summary.withoutGstGrandSummary.totalTaxInr, 0);
  assert.equal(summary.withoutGstGrandSummary.stockValueInr, 2000);

  // Store 1 itself separates its With-GST and Without-GST business units
  const store1 = summary.stores.find((s) => s.store.id === 'store-murugan-ent')!;
  assert.equal(store1.withGstTotals.dailySalesInr, 1180);
  assert.equal(store1.withoutGstTotals.dailySalesInr, 500);
});
