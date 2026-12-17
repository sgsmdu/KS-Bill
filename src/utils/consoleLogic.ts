import {
  PlatformState,
  SaleRecord,
  StoreRecord,
} from '../types/platform';
import {
  addMonthsToDateStr,
  addYearsToDateStr,
  computeDaysLeft,
  deriveLicenceStatus,
  toIsoDateOnly,
} from './licenceLogic';
import { changeStoreLicenceInState } from '../services/platformStore';
import { generateUuid } from './money';

export interface ConsoleDashboardMetrics {
  totalCustomerStores: number;
  activeLicences: number;
  trialsEndingIn7Days: number;
  expiringIn30Days: number;
  expiredCount: number;
  suspendedCount: number;
  thisMonthSalesInr: number;
  pendingPaymentsCount: number;
  pendingPaymentsInr: number;
}

export function computeConsoleDashboardMetrics(
  state: PlatformState,
  referenceDate: Date = new Date(),
): ConsoleDashboardMetrics {
  const customerStores = state.stores.filter((s) => !s.isInternalCompanyStore);
  let activeLicences = 0;
  let trialsEndingIn7Days = 0;
  let expiringIn30Days = 0;
  let expiredCount = 0;
  let suspendedCount = 0;

  for (const store of customerStores) {
    const status = deriveLicenceStatus(store.licence, referenceDate);
    const daysLeft = computeDaysLeft(store.licence.endDate, referenceDate);

    if (status === 'Suspended') {
      suspendedCount += 1;
    } else if (status === 'Expired') {
      expiredCount += 1;
    } else {
      activeLicences += 1;
      if (store.licence.mode === 'trial' && daysLeft !== null && daysLeft <= 7 && daysLeft >= 0) {
        trialsEndingIn7Days += 1;
      }
      if (!store.licence.noExpiry && daysLeft !== null && daysLeft <= 30 && daysLeft >= 0) {
        expiringIn30Days += 1;
      }
    }
  }

  const currentMonthPrefix = toIsoDateOnly(referenceDate).slice(0, 7); // YYYY-MM
  let thisMonthSalesInr = 0;
  let pendingPaymentsCount = 0;
  let pendingPaymentsInr = 0;

  for (const sale of state.sales) {
    if (sale.status === 'Paid' && sale.date.startsWith(currentMonthPrefix)) {
      thisMonthSalesInr += sale.amountInr;
    }
    if (sale.status === 'Pending') {
      pendingPaymentsCount += 1;
      pendingPaymentsInr += sale.amountInr;
    }
  }

  return {
    totalCustomerStores: customerStores.length,
    activeLicences,
    trialsEndingIn7Days,
    expiringIn30Days,
    expiredCount,
    suspendedCount,
    thisMonthSalesInr,
    pendingPaymentsCount,
    pendingPaymentsInr,
  };
}

export function getRenewalDueStores(
  stores: StoreRecord[],
  referenceDate: Date = new Date(),
): {
  store: StoreRecord;
  status: ReturnType<typeof deriveLicenceStatus>;
  daysLeft: number | null;
}[] {
  return stores
    .filter((s) => !s.isInternalCompanyStore)
    .map((store) => ({
      store,
      status: deriveLicenceStatus(store.licence, referenceDate),
      daysLeft: computeDaysLeft(store.licence.endDate, referenceDate),
    }))
    .filter(
      (row) =>
        row.status === 'Expired' ||
        row.status === 'Expiring' ||
        row.status === 'Trial',
    )
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));
}

export function recordRenewalPayment(
  state: PlatformState,
  params: {
    storeId: string;
    amountInr: number;
    paymentMode: SaleRecord['paymentMode'];
    reference: string;
    changedBy: string;
    pendingSaleId?: string;
    referenceDate?: Date;
  },
): PlatformState {
  const store = state.stores.find((s) => s.id === params.storeId);
  if (!store) throw new Error(`Store not found: ${params.storeId}`);

  const today = toIsoDateOnly(params.referenceDate ?? new Date());
  const currentEnd = store.licence.endDate;
  const baseStart =
    currentEnd && currentEnd > today ? currentEnd : today;
  const nextMode = store.licence.mode === 'monthly' ? 'monthly' : 'yearly';
  const nextEnd =
    nextMode === 'monthly'
      ? addMonthsToDateStr(baseStart, 1)
      : addYearsToDateStr(baseStart, 1);

  const updatedState = changeStoreLicenceInState(state, {
    storeId: store.id,
    mode: nextMode,
    startDate: today,
    endDate: nextEnd,
    amountInr: params.amountInr,
    paymentReference: params.reference || `REN-${generateUuid().slice(0, 6).toUpperCase()}`,
    changedBy: params.changedBy,
    note: `Renewal payment recorded (${params.paymentMode})`,
    recordSaleStatus: 'Paid',
    paymentMode: params.paymentMode,
  });

  if (params.pendingSaleId) {
    return {
      ...updatedState,
      sales: updatedState.sales.filter((s) => s.id !== params.pendingSaleId),
    };
  }
  return updatedState;
}
