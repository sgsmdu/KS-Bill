import React, { useMemo, useState } from 'react';
import {
  FileJson,
  FileSpreadsheet,
  FileText,
  ReceiptText,
} from 'lucide-react';
import { BusinessInvoiceConfig } from '../../types/adminSettings';
import { CompletedBill } from '../../types/billing';
import { ManagedProduct, PurchaseBill } from '../../types/inventory';
import { PlatformRole } from '../../types/platform';
import { formatCurrency } from '../../utils/billing';
import { downloadTextExportFile } from '../../utils/databaseBackup';
import {
  buildGstr1Report,
  buildGstr3bReport,
  formatFilingPeriodMmYyyy,
  generateGstr1Csv,
  generateGstr3bCsv,
  getMonthDateBounds,
} from '../../utils/gstReturns';
import { toIsoDateOnly } from '../../utils/licenceLogic';

interface GstFilingPanelProps {
  actorRole: PlatformRole;
  businessConfig: BusinessInvoiceConfig;
  invoices: CompletedBill[];
  purchaseBills: PurchaseBill[];
  items: ManagedProduct[];
  onNotify: (msg: string) => void;
}

export const GstFilingPanel: React.FC<GstFilingPanelProps> = ({
  actorRole,
  businessConfig,
  invoices,
  purchaseBills,
  items,
  onNotify,
}) => {
  const defaultMonth = toIsoDateOnly(new Date()).slice(0, 7);
  const initialBounds = getMonthDateBounds(defaultMonth);

  const [filingMonth, setFilingMonth] = useState<string>(defaultMonth);
  const [fromDate, setFromDate] = useState<string>(initialBounds.fromDate);
  const [toDate, setToDate] = useState<string>(initialBounds.toDate);

  const filingPeriod = formatFilingPeriodMmYyyy(filingMonth);

  const gstr1 = useMemo(
    () =>
      buildGstr1Report({
        businessId: businessConfig.businessId,
        businessName: businessConfig.businessName,
        config: businessConfig,
        invoices,
        items,
        fromDate,
        toDate,
        filingPeriod,
      }),
    [businessConfig, filingPeriod, fromDate, invoices, items, toDate],
  );

  const gstr3b = useMemo(
    () =>
      buildGstr3bReport({
        businessId: businessConfig.businessId,
        businessName: businessConfig.businessName,
        config: businessConfig,
        invoices,
        purchaseBills,
        items,
        fromDate,
        toDate,
        filingPeriod,
      }),
    [businessConfig, filingPeriod, fromDate, invoices, items, purchaseBills, toDate],
  );

  // Cashier cannot access accounting/GST exports
  if (actorRole === 'cashier' || actorRole === 'owner') return null;

  const businessGstin = gstr1.payload.gstin;
  const safeSlug =
    businessConfig.businessName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 24) || 'business';

  const handleMonthChange = (nextMonth: string) => {
    setFilingMonth(nextMonth);
    const bounds = getMonthDateBounds(nextMonth);
    setFromDate(bounds.fromDate);
    setToDate(bounds.toDate);
  };

  return (
    <section
      data-testid="gst-filing-panel"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 text-xs mt-4"
    >
      {/* Header & Period Controls */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ReceiptText className="w-4 h-4 text-indigo-700" aria-hidden="true" />
            <span>GST Filing Reports (Separate GSTR-1 &amp; GSTR-3B)</span>
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Scoped strictly to <strong>{businessConfig.businessName}</strong> ·{' '}
            <span className="font-mono">
              {businessGstin ? `GSTIN: ${businessGstin}` : 'No GSTIN (Without-GST unit)'}
            </span>{' '}
            · Period FP: <strong className="font-mono">{filingPeriod}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
              Filing Month (FP)
            </label>
            <input
              type="month"
              data-testid="gst-filing-month-input"
              value={filingMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">From</label>
            <input
              type="date"
              data-testid="gst-from-date-input"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">To</label>
            <input
              type="date"
              data-testid="gst-to-date-input"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-300 font-mono"
            />
          </div>
        </div>
      </div>

      {/* Separate GSTR-1 and GSTR-3B Cards (never merged into a single file or report) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* STANDALONE GSTR-1 CARD */}
        <div
          data-testid="gst-panel-gstr1"
          className="rounded-xl border border-blue-200 bg-blue-50/30 p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-extrabold text-sm text-blue-950 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <span>GSTR-1 (Outward Supplies)</span>
              </div>
              <div className="text-[11px] text-blue-800">
                B2B, B2CS, Nil/Exempt, HSN (B2B + B2C merged), and Doc Issue
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-900 font-mono text-[10.5px] font-bold">
              FP {gstr1.payload.fp}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-lg bg-white border border-blue-100 p-2">
              <div className="text-slate-500">B2B Taxable ({gstr1.summary.b2bInvoiceCount} inv)</div>
              <div className="font-mono font-bold text-slate-900">
                {formatCurrency(gstr1.summary.b2bTaxableTotal)}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-blue-100 p-2">
              <div className="text-slate-500">B2CS Taxable</div>
              <div className="font-mono font-bold text-slate-900">
                {formatCurrency(gstr1.summary.b2csTaxableTotal)}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-blue-100 p-2">
              <div className="text-slate-500">Nil / Exempt Outward</div>
              <div className="font-mono font-bold text-slate-900">
                {formatCurrency(gstr1.summary.nilExemptTotal)}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-blue-100 p-2">
              <div className="text-slate-500">Output Tax Total</div>
              <div className="font-mono font-bold text-blue-800">
                {formatCurrency(gstr1.summary.totalOutputTax)}
              </div>
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-600">
            HSN rows: {gstr1.summary.hsnB2bCount} B2B · {gstr1.summary.hsnB2cCount} B2C | Docs:{' '}
            {gstr1.summary.issuedDocCount} issued / {gstr1.summary.cancelledDocCount} cancelled
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              data-testid="export-gstr1-json-btn"
              onClick={() => {
                downloadTextExportFile(
                  `gstr1-${safeSlug}-${gstr1.payload.fp}.json`,
                  JSON.stringify(gstr1.payload, null, 2),
                  'application/json;charset=utf-8',
                );
                onNotify(
                  `Exported standalone GSTR-1 JSON (${gstr1.payload.fp}) for ${businessConfig.businessName}.`,
                );
              }}
              className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export GSTR-1 JSON</span>
            </button>

            <button
              type="button"
              data-testid="export-gstr1-csv-btn"
              onClick={() => {
                downloadTextExportFile(
                  `gstr1-${safeSlug}-${gstr1.payload.fp}.csv`,
                  generateGstr1Csv(gstr1),
                  'text/csv;charset=utf-8',
                );
                onNotify(
                  `Exported standalone GSTR-1 Excel/CSV (${gstr1.payload.fp}) for ${businessConfig.businessName}.`,
                );
              }}
              className="h-8 px-3 rounded-lg border border-blue-300 bg-white hover:bg-blue-50 text-blue-900 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export GSTR-1 Excel/CSV</span>
            </button>
          </div>
        </div>

        {/* STANDALONE GSTR-3B CARD */}
        <div
          data-testid="gst-panel-gstr3b"
          className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-extrabold text-sm text-emerald-950 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                <span>GSTR-3B (Tax Summary &amp; ITC)</span>
              </div>
              <div className="text-[11px] text-emerald-800">
                Outward Taxable Supplies, Purchase ITC &amp; Net Tax Payable
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-mono text-[10.5px] font-bold">
              FP {gstr3b.payload.ret_period}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-lg bg-white border border-emerald-100 p-2">
              <div className="text-slate-500">Outward Taxable (3.1a)</div>
              <div className="font-mono font-bold text-slate-900">
                {formatCurrency(gstr3b.summary.outwardTaxableValue)}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-emerald-100 p-2">
              <div className="text-slate-500">Outward Tax Total</div>
              <div className="font-mono font-bold text-slate-900">
                {formatCurrency(gstr3b.summary.outwardTaxTotal)}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-emerald-100 p-2">
              <div className="text-slate-500">Eligible ITC ({gstr3b.summary.confirmedPurchaseCount} purch)</div>
              <div className="font-mono font-bold text-emerald-700">
                {formatCurrency(gstr3b.summary.itcTotal)}
              </div>
            </div>
            <div className="rounded-lg bg-white border border-emerald-100 p-2">
              <div className="text-slate-500">Net Tax Payable</div>
              <div className="font-mono font-extrabold text-emerald-900">
                {formatCurrency(gstr3b.summary.netTaxPayableTotal)}
              </div>
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-600">
            Payable IGST {formatCurrency(gstr3b.payload.tax_pmt.netPayable.iamt)} · CGST{' '}
            {formatCurrency(gstr3b.payload.tax_pmt.netPayable.camt)} · SGST{' '}
            {formatCurrency(gstr3b.payload.tax_pmt.netPayable.samt)}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              data-testid="export-gstr3b-json-btn"
              onClick={() => {
                downloadTextExportFile(
                  `gstr3b-${safeSlug}-${gstr3b.payload.ret_period}.json`,
                  JSON.stringify(gstr3b.payload, null, 2),
                  'application/json;charset=utf-8',
                );
                onNotify(
                  `Exported standalone GSTR-3B JSON (${gstr3b.payload.ret_period}) for ${businessConfig.businessName}.`,
                );
              }}
              className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export GSTR-3B JSON</span>
            </button>

            <button
              type="button"
              data-testid="export-gstr3b-csv-btn"
              onClick={() => {
                downloadTextExportFile(
                  `gstr3b-${safeSlug}-${gstr3b.payload.ret_period}.csv`,
                  generateGstr3bCsv(gstr3b),
                  'text/csv;charset=utf-8',
                );
                onNotify(
                  `Exported standalone GSTR-3B Excel/CSV (${gstr3b.payload.ret_period}) for ${businessConfig.businessName}.`,
                );
              }}
              className="h-8 px-3 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-900 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export GSTR-3B Excel/CSV</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
