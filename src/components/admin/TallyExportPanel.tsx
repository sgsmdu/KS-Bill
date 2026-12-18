import React, { useMemo, useState } from 'react';
import { Download, FileCode2 } from 'lucide-react';
import { BusinessInvoiceConfig } from '../../types/adminSettings';
import { CompletedBill } from '../../types/billing';
import { CustomerRecord, VendorRecord } from '../../types/directory';
import { ManagedProduct, PurchaseBill } from '../../types/inventory';
import { AddonId, PlatformRole } from '../../types/platform';
import { formatCurrency } from '../../utils/billing';
import { downloadTextExportFile } from '../../utils/databaseBackup';
import { getMonthDateBounds } from '../../utils/gstReturns';
import { toIsoDateOnly } from '../../utils/licenceLogic';
import { isTallyExportAllowed } from '../../utils/shopGating';
import { buildTallyPrimeXml } from '../../utils/tallyXml';

interface TallyExportPanelProps {
  actorRole: PlatformRole;
  enabledAddons: AddonId[];
  businessConfig: BusinessInvoiceConfig;
  gstType: 'with_gst' | 'without_gst';
  items: ManagedProduct[];
  customers: CustomerRecord[];
  vendors: VendorRecord[];
  invoices: CompletedBill[];
  purchaseBills: PurchaseBill[];
  onNotify: (msg: string) => void;
}

export const TallyExportPanel: React.FC<TallyExportPanelProps> = ({
  actorRole,
  enabledAddons,
  businessConfig,
  gstType,
  items,
  customers,
  vendors,
  invoices,
  purchaseBills,
  onNotify,
}) => {
  const defaultMonth = toIsoDateOnly(new Date()).slice(0, 7);
  const initialBounds = getMonthDateBounds(defaultMonth);

  const [monthKey, setMonthKey] = useState<string>(defaultMonth);
  const [fromDate, setFromDate] = useState<string>(initialBounds.fromDate);
  const [toDate, setToDate] = useState<string>(initialBounds.toDate);
  const [includeCancelledAsTallyCancelled, setIncludeCancelledAsTallyCancelled] = useState(false);

  const allowed = isTallyExportAllowed(actorRole, enabledAddons);

  const built = useMemo(() => {
    if (!allowed) return null;
    return buildTallyPrimeXml({
      businessId: businessConfig.businessId,
      businessName: businessConfig.businessName,
      gstType,
      config: businessConfig,
      items,
      customers,
      vendors,
      invoices,
      purchaseBills,
      fromDate,
      toDate,
      includeCancelledAsTallyCancelled,
    });
  }, [
    allowed,
    businessConfig,
    customers,
    fromDate,
    gstType,
    includeCancelledAsTallyCancelled,
    invoices,
    items,
    purchaseBills,
    toDate,
    vendors,
  ]);

  if (!allowed || !built) return null;

  const safeSlug =
    businessConfig.businessName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 24) || 'business';

  return (
    <section
      data-testid="tally-export-panel"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5 text-xs mt-4"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-violet-700" aria-hidden="true" />
            <span>Tally Prime XML Export (Import -&gt; XML)</span>
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Scoped strictly to <strong>{businessConfig.businessName}</strong> (
            {gstType === 'with_gst' ? 'With GST' : 'Without GST'}) · Includes party/stock/GST
            masters, Sales vouchers &amp; Purchase vouchers.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Month</label>
            <input
              type="month"
              value={monthKey}
              onChange={(e) => {
                setMonthKey(e.target.value);
                const b = getMonthDateBounds(e.target.value);
                setFromDate(b.fromDate);
                setToDate(b.toDate);
              }}
              className="h-8 px-2.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">From</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">To</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-300 font-mono"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="text-slate-500">Party &amp; Tax Masters</div>
          <div className="font-mono font-bold text-slate-900">
            {built.summary.partyLedgerCount} parties · {built.summary.taxLedgerCount} GST
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="text-slate-500">Stock Items (HSN/UQC)</div>
          <div className="font-mono font-bold text-slate-900">
            {built.summary.stockItemCount} items
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="text-slate-500">Sales Vouchers</div>
          <div className="font-mono font-bold text-emerald-700">
            {built.summary.salesVoucherCount} ({formatCurrency(built.summary.totalSalesAmount)})
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="text-slate-500">Purchase Vouchers</div>
          <div className="font-mono font-bold text-blue-700">
            {built.summary.purchaseVoucherCount} (
            {formatCurrency(built.summary.totalPurchaseAmount)})
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="text-slate-500">Cancelled Bills</div>
          <div className="font-mono font-bold text-slate-700">
            {includeCancelledAsTallyCancelled
              ? `${built.summary.cancelledMarkedCount} marked ISCANCELLED`
              : `${built.summary.cancelledExcludedCount} excluded safely`}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <label className="inline-flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={includeCancelledAsTallyCancelled}
            onChange={(e) => setIncludeCancelledAsTallyCancelled(e.target.checked)}
          />
          <span>
            Include cancelled bills as Tally <code>&lt;ISCANCELLED&gt;Yes</code> vouchers (off by
            default to exclude cancelled duplicates)
          </span>
        </label>

        <button
          type="button"
          data-testid="export-tally-xml-btn"
          onClick={() => {
            downloadTextExportFile(
              `tally-prime-${safeSlug}-${fromDate}-to-${toDate}.xml`,
              built.xml,
              'application/xml;charset=utf-8',
            );
            onNotify(
              `Exported Tally Prime XML (${built.summary.salesVoucherCount} sales, ${built.summary.purchaseVoucherCount} purchases) for ${businessConfig.businessName}.`,
            );
          }}
          className="h-9 px-3.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Export Tally Prime XML</span>
        </button>
      </div>
    </section>
  );
};
