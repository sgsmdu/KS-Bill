import { CompletedBill, PaymentMethod } from '../types/billing';
import { KotBusinessBucket } from '../types/kot';
import { generateUuid } from './money';

export interface ShiftPaymentSplit {
  Cash: number;
  UPI: number;
  Card: number;
  Split: number;
  Credit: number;
  cashCount: number;
  upiCount: number;
  cardCount: number;
  splitCount: number;
  creditCount: number;
  grossConfirmedSales: number;
  confirmedBillCount: number;
}

export interface ShiftHandoverSummary {
  businessId: string;
  businessName: string;
  openingCash: number;
  paymentSplit: ShiftPaymentSplit;
  cancelledBillCount: number;
  cancelledTotal: number;
  returnedBillCount: number;
  voidedKotCount: number;
  totalVoidCount: number;
  expectedDrawerCash: number;
  closingCountedCash?: number;
  variance?: number;
}

export interface ShiftHandoverRecord {
  id: string;
  businessId: string;
  businessName: string;
  closedAt: string;
  closedBy: string;
  shiftStartIso?: string;
  openingCash: number;
  closingCountedCash: number;
  expectedDrawerCash: number;
  variance: number;
  paymentSplit: ShiftPaymentSplit;
  cancelledBillCount: number;
  voidedKotCount: number;
  totalVoidCount: number;
  note?: string;
}

export interface ShiftHandoverBucket {
  businessId: string;
  openingCash: number;
  shiftStartIso: string;
  history: ShiftHandoverRecord[];
}

const roundMoney = (val: number): number =>
  Math.round((Number.isFinite(val) ? val + Number.EPSILON : 0) * 100) / 100;

function isOnOrAfterIso(iso: string | undefined, cutoffIso: string | undefined): boolean {
  if (!cutoffIso) return true;
  if (!iso) return false;
  const t = Date.parse(iso);
  const c = Date.parse(cutoffIso);
  if (!Number.isFinite(t) || !Number.isFinite(c)) return true;
  return t >= c;
}

export function computeShiftHandoverSummary(params: {
  businessId: string;
  businessName: string;
  openingCash: number;
  bills: CompletedBill[];
  kotBucket?: KotBusinessBucket | null;
  shiftStartIso?: string;
  closingCountedCash?: number;
}): ShiftHandoverSummary {
  const openingCash = Math.max(0, roundMoney(params.openingCash));
  const split: ShiftPaymentSplit = {
    Cash: 0,
    UPI: 0,
    Card: 0,
    Split: 0,
    Credit: 0,
    cashCount: 0,
    upiCount: 0,
    cardCount: 0,
    splitCount: 0,
    creditCount: 0,
    grossConfirmedSales: 0,
    confirmedBillCount: 0,
  };

  let cancelledBillCount = 0;
  let cancelledTotal = 0;
  let returnedBillCount = 0;
  let splitCashInDrawer = 0;

  for (const bill of params.bills) {
    // Strictly isolate per businessId (With-GST vs Without-GST)
    if (bill.businessId && bill.businessId !== params.businessId) continue;
    if (!isOnOrAfterIso(bill.createdAt, params.shiftStartIso)) continue;

    const total = roundMoney(bill.summary?.grandTotal ?? 0);

    if (bill.status === 'Cancelled') {
      cancelledBillCount += 1;
      cancelledTotal = roundMoney(cancelledTotal + total);
      continue;
    }
    if (bill.status === 'Returned') {
      returnedBillCount += 1;
      continue;
    }

    const method: PaymentMethod = bill.paymentMethod ?? 'Cash';
    split[method] = roundMoney((split[method] ?? 0) + total);
    if (method === 'Cash') split.cashCount += 1;
    else if (method === 'UPI') split.upiCount += 1;
    else if (method === 'Card') split.cardCount += 1;
    else if (method === 'Split') {
      split.splitCount += 1;
      if (bill.splitBreakdown && bill.splitBreakdown.cash > 0) {
        splitCashInDrawer = roundMoney(
          splitCashInDrawer + Math.min(total, bill.splitBreakdown.cash),
        );
      }
    }
    else if (method === 'Credit') split.creditCount += 1;

    split.grossConfirmedSales = roundMoney(split.grossConfirmedSales + total);
    split.confirmedBillCount += 1;
  }

  const voidedKotCount =
    params.kotBucket && params.kotBucket.businessId === params.businessId
      ? params.kotBucket.tickets.filter(
          (t) =>
            Boolean(t.voided) &&
            isOnOrAfterIso(t.voidedAt || t.createdAt, params.shiftStartIso),
        ).length
      : 0;

  const totalVoidCount = cancelledBillCount + voidedKotCount;
  const expectedDrawerCash = roundMoney(openingCash + split.Cash + splitCashInDrawer);
  const hasCounted =
    params.closingCountedCash !== undefined && Number.isFinite(params.closingCountedCash);
  const closingCountedCash = hasCounted
    ? Math.max(0, roundMoney(params.closingCountedCash!))
    : undefined;
  const variance =
    closingCountedCash !== undefined
      ? roundMoney(closingCountedCash - expectedDrawerCash)
      : undefined;

  return {
    businessId: params.businessId,
    businessName: params.businessName,
    openingCash,
    paymentSplit: split,
    cancelledBillCount,
    cancelledTotal,
    returnedBillCount,
    voidedKotCount,
    totalVoidCount,
    expectedDrawerCash,
    closingCountedCash,
    variance,
  };
}

export function recordShiftHandover(
  bucket: ShiftHandoverBucket,
  params: {
    businessName: string;
    bills: CompletedBill[];
    kotBucket?: KotBusinessBucket | null;
    closingCountedCash: number;
    nextOpeningCash?: number;
    actorName: string;
    note?: string;
    nowIso?: string;
  },
): { bucket: ShiftHandoverBucket; record: ShiftHandoverRecord } {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const summary = computeShiftHandoverSummary({
    businessId: bucket.businessId,
    businessName: params.businessName,
    openingCash: bucket.openingCash,
    bills: params.bills,
    kotBucket: params.kotBucket,
    shiftStartIso: bucket.shiftStartIso,
    closingCountedCash: params.closingCountedCash,
  });

  const record: ShiftHandoverRecord = {
    id: generateUuid(),
    businessId: bucket.businessId,
    businessName: params.businessName,
    closedAt: nowIso,
    closedBy: params.actorName,
    shiftStartIso: bucket.shiftStartIso,
    openingCash: summary.openingCash,
    closingCountedCash: summary.closingCountedCash ?? summary.expectedDrawerCash,
    expectedDrawerCash: summary.expectedDrawerCash,
    variance: summary.variance ?? 0,
    paymentSplit: summary.paymentSplit,
    cancelledBillCount: summary.cancelledBillCount,
    voidedKotCount: summary.voidedKotCount,
    totalVoidCount: summary.totalVoidCount,
    note: params.note?.trim() || undefined,
  };

  const nextOpening =
    params.nextOpeningCash !== undefined && Number.isFinite(params.nextOpeningCash)
      ? Math.max(0, roundMoney(params.nextOpeningCash))
      : summary.closingCountedCash ?? summary.expectedDrawerCash;

  return {
    record,
    bucket: {
      businessId: bucket.businessId,
      openingCash: nextOpening,
      shiftStartIso: nowIso,
      history: [record, ...bucket.history].slice(0, 100),
    },
  };
}
