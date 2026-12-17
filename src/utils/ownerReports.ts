import { CompletedBill, PaymentMethod } from '../types/billing';
import { ManagedProduct } from '../types/inventory';
import { StoreBusinessUnit, StoreRecord } from '../types/platform';
import { roundMoney } from './inventoryLogic';
import { computeDaysLeft, deriveLicenceStatus, toIsoDateOnly } from './licenceLogic';

export interface OwnerBusinessUnitReport {
  storeId: string;
  storeName: string;
  businessId: string;
  businessName: string;
  gstType: StoreBusinessUnit['gstType'];
  gstin?: string;
  dailySalesInr: number;
  monthlySalesInr: number;
  totalSalesInr: number;
  totalTaxInr: number;
  confirmedBillCount: number;
  cancelledBillCount: number;
  paymentsByMethod: Record<PaymentMethod, number>;
  trackedStockItems: number;
  lowOrOutStockCount: number;
  stockValueInr: number;
  bills: CompletedBill[];
  items: ManagedProduct[];
}

export interface OwnerGstBucketSummary {
  gstType: 'with_gst' | 'without_gst';
  businessCount: number;
  dailySalesInr: number;
  monthlySalesInr: number;
  totalSalesInr: number;
  totalTaxInr: number;
  confirmedBillCount: number;
  stockValueInr: number;
  paymentsByMethod: Record<PaymentMethod, number>;
}

export interface OwnerStoreReport {
  store: StoreRecord;
  licenceStatus: ReturnType<typeof deriveLicenceStatus>;
  daysLeft: number | null;
  businessReports: OwnerBusinessUnitReport[];
  withGstTotals: OwnerGstBucketSummary;
  withoutGstTotals: OwnerGstBucketSummary;
}

export interface OwnerMultiStoreSummary {
  stores: OwnerStoreReport[];
  allBusinessReports: OwnerBusinessUnitReport[];
  withGstGrandSummary: OwnerGstBucketSummary;
  withoutGstGrandSummary: OwnerGstBucketSummary;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function extractYearMonthDay(createdAt: string, fallbackRef: Date): string {
  const trimmed = createdAt.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  if (/^today/i.test(trimmed)) {
    return toIsoDateOnly(fallbackRef);
  }
  const m = trimmed.match(/(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/);
  if (m) {
    const day = m[1].padStart(2, '0');
    const monthNum = MONTH_INDEX[m[2].toLowerCase()];
    if (monthNum !== undefined) {
      return `${m[3]}-${String(monthNum + 1).padStart(2, '0')}-${day}`;
    }
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return toIsoDateOnly(parsed);
  }
  return toIsoDateOnly(fallbackRef);
}

function emptyPaymentMap(): Record<PaymentMethod, number> {
  return { Cash: 0, UPI: 0, Card: 0, Split: 0, Credit: 0 };
}

function emptyBucket(gstType: 'with_gst' | 'without_gst'): OwnerGstBucketSummary {
  return {
    gstType,
    businessCount: 0,
    dailySalesInr: 0,
    monthlySalesInr: 0,
    totalSalesInr: 0,
    totalTaxInr: 0,
    confirmedBillCount: 0,
    stockValueInr: 0,
    paymentsByMethod: emptyPaymentMap(),
  };
}

function accumulateBucket(
  bucket: OwnerGstBucketSummary,
  rep: OwnerBusinessUnitReport,
): OwnerGstBucketSummary {
  const nextPayments = { ...bucket.paymentsByMethod };
  for (const method of Object.keys(nextPayments) as PaymentMethod[]) {
    nextPayments[method] = roundMoney(nextPayments[method] + rep.paymentsByMethod[method]);
  }
  return {
    gstType: bucket.gstType,
    businessCount: bucket.businessCount + 1,
    dailySalesInr: roundMoney(bucket.dailySalesInr + rep.dailySalesInr),
    monthlySalesInr: roundMoney(bucket.monthlySalesInr + rep.monthlySalesInr),
    totalSalesInr: roundMoney(bucket.totalSalesInr + rep.totalSalesInr),
    totalTaxInr: roundMoney(bucket.totalTaxInr + rep.totalTaxInr),
    confirmedBillCount: bucket.confirmedBillCount + rep.confirmedBillCount,
    stockValueInr: roundMoney(bucket.stockValueInr + rep.stockValueInr),
    paymentsByMethod: nextPayments,
  };
}

export interface BusinessDataLookup {
  getInvoices(businessId: string): CompletedBill[];
  getItems(businessId: string): ManagedProduct[];
}

export function buildOwnerMultiStoreSummary(
  ownerStores: StoreRecord[],
  lookup: BusinessDataLookup,
  referenceDate: Date = new Date(),
): OwnerMultiStoreSummary {
  const todayIso = toIsoDateOnly(referenceDate);
  const currentMonthPrefix = todayIso.slice(0, 7);

  let withGstGrandSummary = emptyBucket('with_gst');
  let withoutGstGrandSummary = emptyBucket('without_gst');
  const allBusinessReports: OwnerBusinessUnitReport[] = [];

  const stores: OwnerStoreReport[] = ownerStores.map((store) => {
    let withGstTotals = emptyBucket('with_gst');
    let withoutGstTotals = emptyBucket('without_gst');

    const businessReports: OwnerBusinessUnitReport[] = store.businessUnits.map((unit) => {
      const bills = lookup.getInvoices(unit.businessId);
      const items = lookup.getItems(unit.businessId);
      const paymentsByMethod = emptyPaymentMap();

      let dailySalesInr = 0;
      let monthlySalesInr = 0;
      let totalSalesInr = 0;
      let totalTaxInr = 0;
      let confirmedBillCount = 0;
      let cancelledBillCount = 0;

      for (const bill of bills) {
        if (bill.status === 'Cancelled' || bill.status === 'Returned') {
          cancelledBillCount += 1;
          continue;
        }
        confirmedBillCount += 1;
        const amount = bill.summary.grandTotal;
        const tax = bill.summary.taxTotal;
        const billDate = extractYearMonthDay(bill.createdAt, referenceDate);

        totalSalesInr = roundMoney(totalSalesInr + amount);
        totalTaxInr = roundMoney(totalTaxInr + tax);
        if (billDate === todayIso) {
          dailySalesInr = roundMoney(dailySalesInr + amount);
        }
        if (billDate.startsWith(currentMonthPrefix)) {
          monthlySalesInr = roundMoney(monthlySalesInr + amount);
        }
        paymentsByMethod[bill.paymentMethod] = roundMoney(
          (paymentsByMethod[bill.paymentMethod] ?? 0) + amount,
        );
      }

      const trackedItems = items.filter((i) => i.trackStock);
      const lowOrOutStockCount = trackedItems.filter((i) => i.stock <= i.minStock).length;
      const stockValueInr = roundMoney(
        trackedItems.reduce(
          (sum, item) => sum + Math.max(0, item.stock) * (item.purchasePrice || 0),
          0,
        ),
      );

      const rep: OwnerBusinessUnitReport = {
        storeId: store.id,
        storeName: store.companyName,
        businessId: unit.businessId,
        businessName: unit.name,
        gstType: unit.gstType,
        gstin: unit.gstin,
        dailySalesInr,
        monthlySalesInr,
        totalSalesInr,
        totalTaxInr,
        confirmedBillCount,
        cancelledBillCount,
        paymentsByMethod,
        trackedStockItems: trackedItems.length,
        lowOrOutStockCount,
        stockValueInr,
        bills,
        items,
      };

      allBusinessReports.push(rep);
      if (unit.gstType === 'with_gst') {
        withGstTotals = accumulateBucket(withGstTotals, rep);
        withGstGrandSummary = accumulateBucket(withGstGrandSummary, rep);
      } else {
        withoutGstTotals = accumulateBucket(withoutGstTotals, rep);
        withoutGstGrandSummary = accumulateBucket(withoutGstGrandSummary, rep);
      }
      return rep;
    });

    return {
      store,
      licenceStatus: deriveLicenceStatus(store.licence, referenceDate),
      daysLeft: computeDaysLeft(store.licence.endDate, referenceDate),
      businessReports,
      withGstTotals,
      withoutGstTotals,
    };
  });

  return {
    stores,
    allBusinessReports,
    withGstGrandSummary,
    withoutGstGrandSummary,
  };
}
