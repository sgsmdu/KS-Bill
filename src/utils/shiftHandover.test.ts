import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryStorage } from '../repositories/localBillingRepository';
import { createDefaultKotBucket } from '../services/kotStore';
import {
  loadShiftHandoverState,
  saveShiftHandoverState,
} from '../services/shiftHandoverStore';
import { CompletedBill } from '../types/billing';
import { computeShiftHandoverSummary, recordShiftHandover } from './shiftHandover';

function makeBill(overrides: Partial<CompletedBill>): CompletedBill {
  return {
    id: overrides.id ?? 'bill-1',
    businessId: overrides.businessId ?? 'biz_gst',
    invoiceNumber: overrides.invoiceNumber ?? 'INV-001',
    createdAt: overrides.createdAt ?? '2026-12-21T10:00:00.000Z',
    customer: { id: 'c1', name: 'Walk-in', phone: '', type: 'Retail' },
    items: [],
    summary: {
      itemCount: 1,
      totalQty: 1,
      subtotal: 100,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: 100,
      taxTotal: 0,
      rawGrandTotal: 100,
      roundOff: 0,
      grandTotal: overrides.summary?.grandTotal ?? 100,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: false,
    paymentMethod: overrides.paymentMethod ?? 'Cash',
    amountTendered: 100,
    changeDue: 0,
    note: '',
    modeUsed: 'touch',
    status: overrides.status ?? 'Confirmed',
  };
}

test('Shift Handover computes opening cash, payment split, void counts, and isolates With-GST vs Without-GST', () => {
  const storage = new MemoryStorage();
  const kotGst = createDefaultKotBucket('biz_gst');
  kotGst.tickets.push({
    id: 't-void-1',
    businessId: 'biz_gst',
    kotNumber: 'KOT-001',
    orderType: 'dine_in',
    tableNumber: 'T1',
    tableLabel: 'Table 1',
    plateColorName: 'Red',
    plateColorHex: '#DC2626',
    customerNotes: '',
    createdAt: '2026-12-21T09:30:00.000Z',
    createdBy: 'Servant 1',
    voided: true,
    voidReason: 'Guest left',
    voidedBy: 'Master 1',
    voidedAt: '2026-12-21T09:35:00.000Z',
    items: [],
  });

  const bills: CompletedBill[] = [
    makeBill({ id: 'b1', businessId: 'biz_gst', paymentMethod: 'Cash', summary: { itemCount: 1, totalQty: 1, subtotal: 400, lineDiscountTotal: 0, billDiscountAmount: 0, taxableTotal: 400, taxTotal: 0, rawGrandTotal: 400, roundOff: 0, grandTotal: 400 } }),
    makeBill({ id: 'b2', businessId: 'biz_gst', paymentMethod: 'UPI', summary: { itemCount: 1, totalQty: 1, subtotal: 250, lineDiscountTotal: 0, billDiscountAmount: 0, taxableTotal: 250, taxTotal: 0, rawGrandTotal: 250, roundOff: 0, grandTotal: 250 } }),
    makeBill({ id: 'b3', businessId: 'biz_gst', paymentMethod: 'Card', summary: { itemCount: 1, totalQty: 1, subtotal: 350, lineDiscountTotal: 0, billDiscountAmount: 0, taxableTotal: 350, taxTotal: 0, rawGrandTotal: 350, roundOff: 0, grandTotal: 350 } }),
    makeBill({ id: 'b4', businessId: 'biz_gst', paymentMethod: 'Cash', status: 'Cancelled', summary: { itemCount: 1, totalQty: 1, subtotal: 120, lineDiscountTotal: 0, billDiscountAmount: 0, taxableTotal: 120, taxTotal: 0, rawGrandTotal: 120, roundOff: 0, grandTotal: 120 } }),
    // Without-GST bill must NEVER leak into With-GST drawer summary
    makeBill({ id: 'b-other', businessId: 'biz_nongst', paymentMethod: 'Cash', summary: { itemCount: 1, totalQty: 1, subtotal: 999, lineDiscountTotal: 0, billDiscountAmount: 0, taxableTotal: 999, taxTotal: 0, rawGrandTotal: 999, roundOff: 0, grandTotal: 999 } }),
  ];

  const summary = computeShiftHandoverSummary({
    businessId: 'biz_gst',
    businessName: 'Main Restaurant (With-GST)',
    openingCash: 1000,
    bills,
    kotBucket: kotGst,
    shiftStartIso: '2026-12-21T08:00:00.000Z',
    closingCountedCash: 1380,
  });

  assert.equal(summary.paymentSplit.Cash, 400);
  assert.equal(summary.paymentSplit.UPI, 250);
  assert.equal(summary.paymentSplit.Card, 350);
  assert.equal(summary.paymentSplit.grossConfirmedSales, 1000);
  assert.equal(summary.cancelledBillCount, 1);
  assert.equal(summary.voidedKotCount, 1);
  assert.equal(summary.totalVoidCount, 2);
  assert.equal(summary.expectedDrawerCash, 1400);
  assert.equal(summary.variance, -20);

  const initialState = loadShiftHandoverState('biz_gst', storage);
  const closed = recordShiftHandover(
    { ...initialState, openingCash: 1000, shiftStartIso: '2026-12-21T08:00:00.000Z' },
    {
      businessName: 'Main Restaurant (With-GST)',
      bills,
      kotBucket: kotGst,
      closingCountedCash: 1380,
      nextOpeningCash: 1000,
      actorName: 'Cashier 1',
      nowIso: '2026-12-21T22:00:00.000Z',
    },
  );
  saveShiftHandoverState('biz_gst', closed.bucket, storage);

  const reloadedGst = loadShiftHandoverState('biz_gst', storage);
  const reloadedNonGst = loadShiftHandoverState('biz_nongst', storage);
  assert.equal(reloadedGst.history.length, 1);
  assert.equal(reloadedGst.history[0].totalVoidCount, 2);
  assert.equal(reloadedNonGst.history.length, 0);
});
