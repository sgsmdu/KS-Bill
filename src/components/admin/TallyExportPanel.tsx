import React, { useMemo, useState } from 'react';
import { Download, FileCode2, Settings2, ShieldAlert } from 'lucide-react';
import { BusinessInvoiceConfig, TallyLedgerMapping } from '../../types/adminSettings';
import { CompletedBill } from '../../types/billing';
import { CustomerRecord, VendorRecord } from '../../types/directory';
import { ManagedProduct, PurchaseBill } from '../../types/inventory';
import { AddonId, PlatformRole } from '../../types/platform';
import { formatCurrency } from '../../utils/billing';
import {
  appendBackupAuditLog,
  downloadTextExportFile,
} from '../../utils/databaseBackup';
import { getMonthDateBounds } from '../../utils/gstReturns';
import { toIsoDateOnly } from '../../utils/licenceLogic';
import { isTallyExportAllowed } from '../../utils/shopGating';
import {
  buildTallyPrimeXml,
  resolveTallyLedgerMapping,
} from '../../utils/tallyXml';

interface TallyExportPanelProps {
  actorRole: PlatformRole;
  actorName?: string;
  enabledAddons: AddonId[];
  businessConfig: BusinessInvoiceConfig;
  gstType: 'with_gst' | 'without_gst';
  items: ManagedProduct[];
  customers: CustomerRecord[];
  vendors: VendorRecord[];
  invoices: CompletedBill[];
  purchaseBills: PurchaseBill[];
  onSaveLedgerMapping?: (mapping: TallyLedgerMapping) => void;
  onNotify: (msg: string) => void;
}

export const TallyExportPanel: React.FC<TallyExportPanelProps> = ({
  actorRole,
  actorName = 'Shop Admin',
  enabledAddons,
  businessConfig,
  gstType,
  items,
  customers,
  vendors,
  invoices,
  purchaseBills,
  onSaveLedgerMapping,
  onNotify,
}) => {
  const defaultMonth = toIsoDateOnly(new Date()).slice(0, 7);
  const initialBounds = getMonthDateBounds(defaultMonth);

  const [monthKey, setMonthKey] = useState<string>(defaultMonth);
  const [fromDate, setFromDate] = useState<string>(initialBounds.fromDate);
  const [toDate, setToDate] = useState<string>(initialBounds.toDate);
  const [includeCancelledAsTallyCancelled, setIncludeCancelledAsTallyCancelled] = useState(false);
  const [mappingOpen, setMappingOpen] = useState(false);
  const [draftMapping, setDraftMapping] = useState<TallyLedgerMapping>(() =>
    resolveTallyLedgerMapping(businessConfig),
  );

  const allowed = isTallyExportAllowed(actorRole, enabledAddons);

  const buildAttempt = useMemo(() => {
    if (!allowed) return null;
    try {
      return {
        result: buildTallyPrimeXml({
          businessId: businessConfig.businessId,
          businessName: businessConfig.businessName,
          gstType,
          config: businessConfig,
          ledgerMapping: draftMapping,
          items,
          customers,
          vendors,
          invoices,
          purchaseBills,
          fromDate,
          toDate,
          includeCancelledAsTallyCancelled,
        }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Unable to prepare Tally Prime XML.',
      };
    }
  }, [
    allowed,
    businessConfig,
    customers,
    draftMapping,
    fromDate,
    gstType,
    includeCancelledAsTallyCancelled,
    invoices,
    items,
    purchaseBills,
    toDate,
    vendors,
  ]);

  if (!allowed || !buildAttempt) return null;
  const built = buildAttempt.result;
  const buildError = buildAttempt.error;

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

      {buildError && (
        <div
          role="alert"
          data-testid="tally-gstin-error"
          className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-rose-900 flex items-center gap-2 font-semibold"
        >
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{buildError}</span>
        </div>
      )}

      {/* Per-Business Tally Ledger Mapping Settings */}
      <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-slate-800 flex items-center gap-1.5">
            <Settings2 className="w-3.5 h-3.5 text-violet-700" />
            <span>Tally Ledger Mapping ({businessConfig.businessName})</span>
          </div>
          <button
            type="button"
            data-testid="tally-mapping-toggle-btn"
            onClick={() => setMappingOpen((o) => !o)}
            className="text-[11px] font-semibold text-violet-700 hover:underline cursor-pointer"
          >
            {mappingOpen ? 'Hide Mapping' : 'Edit Ledger Names'}
          </button>
        </div>

        {mappingOpen && (
          <div className="space-y-2.5 pt-1">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  { key: 'sales', label: 'Sales Ledger' },
                  { key: 'purchase', label: 'Purchase Ledger' },
                  { key: 'cgst', label: 'CGST Ledger' },
                  { key: 'sgst', label: 'SGST Ledger' },
                  { key: 'igst', label: 'IGST Ledger' },
                  { key: 'roundOff', label: 'Round Off Ledger' },
                  { key: 'discount', label: 'Discount Ledger' },
                  { key: 'cash', label: 'Cash Ledger' },
                  { key: 'bank', label: 'Bank Ledger' },
                ] as { key: keyof TallyLedgerMapping; label: string }[]
              ).map((f) => (
                <div key={f.key}>
                  <label className="block text-[10.5px] font-semibold text-slate-600 mb-0.5">
                    {f.label}
                  </label>
                  <input
                    type="text"
                    value={draftMapping[f.key]}
                    onChange={(e) =>
                      setDraftMapping((m) => ({ ...m, [f.key]: e.target.value }))
                    }
                    className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                </div>
              ))}
            </div>
            {onSaveLedgerMapping && (
              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="tally-mapping-save-btn"
                  onClick={() => {
                    onSaveLedgerMapping(draftMapping);
                    onNotify(`Saved Tally ledger mapping for ${businessConfig.businessName}.`);
                  }}
                  className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
                >
                  Save Ledger Mapping
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {built && (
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
      )}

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
          disabled={!built}
          onClick={() => {
            if (!built) return;
            downloadTextExportFile(
              `tally-prime-${safeSlug}-${fromDate}-to-${toDate}.xml`,
              built.xml,
              'application/xml;charset=utf-8',
            );
            appendBackupAuditLog({
              businessId: businessConfig.businessId,
              action: 'tally_export',
              who: actorName,
              actorRole,
              scope: `Tally Prime XML (${fromDate} to ${toDate}) — ${businessConfig.businessName}`,
            });
            onNotify(
              `Exported Tally Prime XML (${built.summary.salesVoucherCount} sales, ${built.summary.purchaseVoucherCount} purchases) for ${businessConfig.businessName}.`,
            );
          }}
          className="h-9 px-3.5 rounded-lg bg-violet-700 hover:bg-violet-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Export Tally Prime XML</span>
        </button>
      </div>
    </section>
  );
};
