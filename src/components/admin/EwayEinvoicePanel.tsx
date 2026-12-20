import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import {
  createDefaultInvoiceComplianceMeta,
  loadEwayEinvoiceBucket,
  saveEwayEinvoiceBucket,
} from '../../services/ewayEinvoiceStore';
import { BusinessInvoiceConfig } from '../../types/adminSettings';
import { CompletedBill } from '../../types/billing';
import {
  EwayDocType,
  EwayEinvoiceBusinessBucket,
  EwayTransportMode,
  InvoiceComplianceMeta,
} from '../../types/ewayEinvoice';
import { ManagedProduct } from '../../types/inventory';
import { PlatformRole } from '../../types/platform';
import { formatCurrency } from '../../utils/billing';
import {
  appendBackupAuditLog,
  downloadTextExportFile,
} from '../../utils/databaseBackup';
import {
  buildEInvoiceExport,
  buildEwayBillExport,
  generateEInvoiceCsv,
  generateEInvoiceExcelXml,
  generateEwayBillCsv,
  generateEwayBillExcelXml,
  isEinvoiceApplicableForBusiness,
  upsertInvoiceComplianceMeta,
  validateEwayEinvoiceDraft,
} from '../../utils/ewayEinvoiceLogic';
import { getMonthDateBounds } from '../../utils/gstReturns';
import { toIsoDateOnly } from '../../utils/licenceLogic';

interface EwayEinvoicePanelProps {
  actorRole: PlatformRole;
  actorName?: string;
  businessConfig: BusinessInvoiceConfig;
  gstType: 'with_gst' | 'without_gst';
  invoices: CompletedBill[];
  items: ManagedProduct[];
  onToggleEinvoiceApplicable?: (enabled: boolean) => void;
  onNotify: (msg: string) => void;
}

const TRANSPORT_MODES: EwayTransportMode[] = ['Road', 'Rail', 'Air', 'Ship'];
const DOC_TYPES: Array<{ value: EwayDocType; label: string }> = [
  { value: 'INV', label: 'INV - Tax Invoice' },
  { value: 'CHL', label: 'CHL - Delivery Challan' },
  { value: 'CRN', label: 'CRN - Credit Note' },
  { value: 'DBN', label: 'DBN - Debit Note' },
];

export const EwayEinvoicePanel: React.FC<EwayEinvoicePanelProps> = ({
  actorRole,
  actorName = 'Shop Admin',
  businessConfig,
  gstType,
  invoices,
  items,
  onToggleEinvoiceApplicable,
  onNotify,
}) => {
  const allowed = actorRole !== 'cashier' && actorRole !== 'owner';
  const einvoiceApplicable = isEinvoiceApplicableForBusiness(businessConfig);
  const defaultMonth = toIsoDateOnly(new Date()).slice(0, 7);
  const initialBounds = getMonthDateBounds(defaultMonth);

  const [monthKey, setMonthKey] = useState<string>(defaultMonth);
  const [fromDate, setFromDate] = useState<string>(initialBounds.fromDate);
  const [toDate, setToDate] = useState<string>(initialBounds.toDate);
  const [bucket, setBucket] = useState<EwayEinvoiceBusinessBucket>(() =>
    loadEwayEinvoiceBucket(businessConfig.businessId),
  );
  const [selectedInvoiceNo, setSelectedInvoiceNo] = useState<string>('');
  const [draftMeta, setDraftMeta] = useState<InvoiceComplianceMeta>(() =>
    createDefaultInvoiceComplianceMeta(businessConfig.businessId, ''),
  );
  const [adminVerified, setAdminVerified] = useState<boolean>(false);
  const [panelError, setPanelError] = useState<string>('');

  // Reload isolated bucket when business switches
  useEffect(() => {
    setBucket(loadEwayEinvoiceBucket(businessConfig.businessId));
    setSelectedInvoiceNo('');
    setAdminVerified(false);
    setPanelError('');
  }, [businessConfig.businessId]);

  const validation = useMemo(() => {
    if (!allowed) return null;
    return validateEwayEinvoiceDraft({
      businessId: businessConfig.businessId,
      businessName: businessConfig.businessName,
      gstType,
      config: businessConfig,
      bucket,
      invoices,
      items,
      fromDate,
      toDate,
      adminVerified,
      actorRole,
    });
  }, [
    actorRole,
    adminVerified,
    allowed,
    bucket,
    businessConfig,
    fromDate,
    gstType,
    invoices,
    items,
    toDate,
  ]);

  // Keep selected invoice & draft form synced with active filtered invoices
  useEffect(() => {
    if (!validation) return;
    const activeNos = validation.activeInvoices.map((i) => i.invoiceNumber);
    const targetNo =
      selectedInvoiceNo && activeNos.includes(selectedInvoiceNo)
        ? selectedInvoiceNo
        : activeNos[0] || '';
    if (targetNo !== selectedInvoiceNo) {
      setSelectedInvoiceNo(targetNo);
    }
    if (targetNo) {
      const existing =
        bucket.metaByInvoiceNumber[targetNo] ??
        createDefaultInvoiceComplianceMeta(businessConfig.businessId, targetNo);
      setDraftMeta(existing);
    } else {
      setDraftMeta(createDefaultInvoiceComplianceMeta(businessConfig.businessId, ''));
    }
  }, [bucket.metaByInvoiceNumber, businessConfig.businessId, selectedInvoiceNo, validation]);

  if (!allowed || !validation) return null;

  const canExport =
    validation.blockingErrors.length === 0 &&
    validation.activeInvoices.length > 0 &&
    (!validation.requiresAdminVerification || adminVerified);

  const safeSlug =
    businessConfig.businessName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 24) || 'business';

  const handleSaveMeta = () => {
    if (!selectedInvoiceNo) return;
    const nextBucket = upsertInvoiceComplianceMeta(bucket, {
      invoiceNumber: selectedInvoiceNo,
      docType: draftMeta.docType,
      transportMode: draftMeta.transportMode,
      vehicleNo: draftMeta.vehicleNo,
      transporterId: draftMeta.transporterId,
      transporterName: draftMeta.transporterName,
      distanceKm: draftMeta.distanceKm,
      irn: draftMeta.irn,
      ackNo: draftMeta.ackNo,
      ackDate: draftMeta.ackDate,
      qrPayload: draftMeta.qrPayload,
    });
    saveEwayEinvoiceBucket(businessConfig.businessId, nextBucket);
    setBucket(nextBucket);
    setAdminVerified(false);
    setPanelError('');
    onNotify(`Saved transport & E-Invoice metadata for ${selectedInvoiceNo}.`);
  };

  const runEwayDownload = (format: 'json' | 'csv' | 'excel') => {
    try {
      setPanelError('');
      const { payload } = buildEwayBillExport({
        businessId: businessConfig.businessId,
        businessName: businessConfig.businessName,
        gstType,
        config: businessConfig,
        bucket,
        invoices,
        items,
        fromDate,
        toDate,
        adminVerified,
        actorRole,
      });
      const base = `eway-bill-${safeSlug}-${fromDate}-to-${toDate}`;
      if (format === 'json') {
        downloadTextExportFile(
          `${base}.json`,
          JSON.stringify(payload, null, 2),
          'application/json;charset=utf-8',
        );
      } else if (format === 'csv') {
        downloadTextExportFile(
          `${base}.csv`,
          generateEwayBillCsv(payload),
          'text/csv;charset=utf-8',
        );
      } else {
        downloadTextExportFile(
          `${base}.xls`,
          generateEwayBillExcelXml(payload),
          'application/vnd.ms-excel;charset=utf-8',
        );
      }
      onNotify(
        `Exported E-Way Bill ${format.toUpperCase()} for ${businessConfig.businessName} (${payload.billLists.length} invoice(s)).`,
      );
      appendBackupAuditLog({
        businessId: businessConfig.businessId,
        action: 'eway_export',
        who: actorName,
        actorRole,
        scope: `E-Way Bill ${format.toUpperCase()} (${fromDate} to ${toDate}) — ${businessConfig.businessName}`,
      });
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'E-Way Bill export failed.');
    }
  };

  const runEinvoiceDownload = (format: 'json' | 'csv' | 'excel') => {
    try {
      setPanelError('');
      const { payload } = buildEInvoiceExport({
        businessId: businessConfig.businessId,
        businessName: businessConfig.businessName,
        gstType,
        config: businessConfig,
        bucket,
        invoices,
        items,
        fromDate,
        toDate,
        adminVerified,
        actorRole,
      });
      const base = `gst-einvoice-irn-${safeSlug}-${fromDate}-to-${toDate}`;
      if (format === 'json') {
        downloadTextExportFile(
          `${base}.json`,
          JSON.stringify(payload, null, 2),
          'application/json;charset=utf-8',
        );
      } else if (format === 'csv') {
        downloadTextExportFile(
          `${base}.csv`,
          generateEInvoiceCsv(payload),
          'text/csv;charset=utf-8',
        );
      } else {
        downloadTextExportFile(
          `${base}.xls`,
          generateEInvoiceExcelXml(payload),
          'application/vnd.ms-excel;charset=utf-8',
        );
      }
      onNotify(
        `Exported GST E-Invoice ${format.toUpperCase()} for ${businessConfig.businessName} (${payload.documents.length} invoice(s)).`,
      );
      appendBackupAuditLog({
        businessId: businessConfig.businessId,
        action: 'eway_export',
        who: actorName,
        actorRole,
        scope: `GST E-Invoice IRN ${format.toUpperCase()} (${fromDate} to ${toDate}) — ${businessConfig.businessName}`,
      });
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'E-Invoice export failed.');
    }
  };

  return (
    <section
      data-testid="eway-einvoice-panel"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 text-xs mt-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Truck className="w-4 h-4 text-sky-600" />
            {einvoiceApplicable
              ? 'E-Way Bill & GST E-Invoicing (IRN) — Export-First Workflow'
              : 'E-Way Bill — Export-First Workflow'}
          </h2>
          <p className="text-slate-500 mt-0.5">
            Offline NIC JSON / CSV / Excel exports scoped strictly to{' '}
            <span className="font-semibold text-slate-800">{businessConfig.businessName}</span>{' '}
            ({gstType === 'with_gst' ? 'With-GST' : 'Without-GST'}). No live GSP/NIC API calls.
          </p>
          {onToggleEinvoiceApplicable && (
            <label className="mt-1.5 inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                data-testid="eway-einvoice-applicable-toggle"
                checked={einvoiceApplicable}
                onChange={(e) => onToggleEinvoiceApplicable(e.target.checked)}
              />
              <span>E-invoice applicable for this business</span>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
              Month
            </label>
            <input
              type="month"
              value={monthKey}
              onChange={(e) => {
                const mk = e.target.value;
                setMonthKey(mk);
                const bounds = getMonthDateBounds(mk);
                setFromDate(bounds.fromDate);
                setToDate(bounds.toDate);
                setAdminVerified(false);
              }}
              className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
              From
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setAdminVerified(false);
              }}
              className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
              To
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setAdminVerified(false);
              }}
              className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
            />
          </div>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
          <div className="text-[11px] text-slate-500">Active Invoices in Range</div>
          <div className="font-bold text-slate-900 text-sm">
            {validation.activeInvoices.length}
          </div>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
          <div className="text-[11px] text-slate-500">Cancelled / Returned Excluded</div>
          <div className="font-bold text-slate-900 text-sm">
            {validation.cancelledExcludedCount}
          </div>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 col-span-2 sm:col-span-1">
          <div className="text-[11px] text-slate-500">Pre-Export Checks</div>
          <div
            className={`font-bold text-sm ${
              validation.warnings.length > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {validation.warnings.length > 0
              ? `${validation.warnings.length} Warning(s)`
              : 'All Checks Clean'}
          </div>
        </div>
      </div>

      {/* Invoice Transport & E-Invoice Metadata Editor */}
      <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-800">
            Per-Invoice Transport &amp; External E-Invoice (IRN) Metadata
          </div>
          <select
            data-testid="eway-invoice-select"
            value={selectedInvoiceNo}
            onChange={(e) => {
              const nextNo = e.target.value;
              setSelectedInvoiceNo(nextNo);
              setDraftMeta(
                bucket.metaByInvoiceNumber[nextNo] ??
                  createDefaultInvoiceComplianceMeta(businessConfig.businessId, nextNo),
              );
            }}
            disabled={validation.activeInvoices.length === 0}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs min-w-[240px]"
          >
            {validation.activeInvoices.length === 0 ? (
              <option value="">No active invoices in selected range</option>
            ) : (
              validation.activeInvoices.map((inv) => (
                <option key={inv.id} value={inv.invoiceNumber}>
                  {inv.invoiceNumber} — {inv.customer?.name || 'Walk-in'} (
                  {formatCurrency(inv.summary.grandTotal)})
                </option>
              ))
            )}
          </select>
        </div>

        {selectedInvoiceNo && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Doc Type
                </label>
                <select
                  value={draftMeta.docType}
                  onChange={(e) =>
                    setDraftMeta((m) => ({
                      ...m,
                      docType: e.target.value as EwayDocType,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  {DOC_TYPES.map((dt) => (
                    <option key={dt.value} value={dt.value}>
                      {dt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Transport Mode
                </label>
                <select
                  value={draftMeta.transportMode}
                  onChange={(e) =>
                    setDraftMeta((m) => ({
                      ...m,
                      transportMode: e.target.value as EwayTransportMode,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  {TRANSPORT_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Approx. Distance (km)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draftMeta.distanceKm || ''}
                  onChange={(e) =>
                    setDraftMeta((m) => ({
                      ...m,
                      distanceKm: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  placeholder="e.g. 45"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Vehicle No
                </label>
                <input
                  type="text"
                  value={draftMeta.vehicleNo}
                  onChange={(e) =>
                    setDraftMeta((m) => ({ ...m, vehicleNo: e.target.value }))
                  }
                  placeholder="e.g. TN09AB1234"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Transporter ID (GSTIN/ID)
                </label>
                <input
                  type="text"
                  value={draftMeta.transporterId}
                  onChange={(e) =>
                    setDraftMeta((m) => ({ ...m, transporterId: e.target.value }))
                  }
                  placeholder="Optional 15-char ID"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Transporter Name
                </label>
                <input
                  type="text"
                  value={draftMeta.transporterName}
                  onChange={(e) =>
                    setDraftMeta((m) => ({ ...m, transporterName: e.target.value }))
                  }
                  placeholder="e.g. SRS Logistics"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            {einvoiceApplicable ? (
            <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  External E-Invoice IRN (Reference Only)
                </label>
                <input
                  type="text"
                  value={draftMeta.irn}
                  onChange={(e) => setDraftMeta((m) => ({ ...m, irn: e.target.value }))}
                  placeholder="64-char IRN from NIC/IRP portal (optional)"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Ack No
                </label>
                <input
                  type="text"
                  value={draftMeta.ackNo}
                  onChange={(e) =>
                    setDraftMeta((m) => ({ ...m, ackNo: e.target.value }))
                  }
                  placeholder="Ack Number"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Ack Date
                </label>
                <input
                  type="date"
                  value={draftMeta.ackDate}
                  onChange={(e) =>
                    setDraftMeta((m) => ({ ...m, ackDate: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Signed QR Payload Reference (Optional)
                </label>
                <input
                  type="text"
                  value={draftMeta.qrPayload}
                  onChange={(e) =>
                    setDraftMeta((m) => ({ ...m, qrPayload: e.target.value }))
                  }
                  placeholder="Paste NIC SignedQRCode string (does not modify bill totals)"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono text-[11px]"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  data-testid="eway-save-meta-btn"
                  onClick={handleSaveMeta}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
                >
                  Save Draft Metadata
                </button>
              </div>
            </div>
            ) : (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  data-testid="eway-save-meta-btn"
                  onClick={handleSaveMeta}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
                >
                  Save Transport Metadata
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Blocking Shop GSTIN Error or Pre-Export Warning Checklist */}
      {validation.blockingErrors.length > 0 ? (
        <div
          role="alert"
          data-testid="eway-blocking-error"
          className="bg-rose-50 border border-rose-300 rounded-xl p-3 space-y-1 text-rose-950"
        >
          <div className="flex items-center gap-2 font-bold text-rose-900">
            <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />
            Export Blocked — Missing Shop GSTIN State Code
          </div>
          {validation.blockingErrors.map((b) => (
            <div key={b.id} className="text-[11px]">
              {b.message}
            </div>
          ))}
        </div>
      ) : validation.warnings.length > 0 ? (
        <div
          data-testid="eway-validation-warnings"
          className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2"
        >
          <div className="flex items-center gap-2 font-bold text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            Pre-Export Validation Warnings ({validation.warnings.length})
          </div>
          <ul className="list-disc pl-5 space-y-1 text-amber-900 text-[11px] max-h-40 overflow-y-auto">
            {validation.warnings.map((w) => (
              <li key={w.id}>{w.message}</li>
            ))}
          </ul>
          <label className="flex items-start gap-2 pt-2 border-t border-amber-200 cursor-pointer select-none font-semibold text-amber-950">
            <input
              type="checkbox"
              data-testid="eway-admin-verify-checkbox"
              checked={adminVerified}
              onChange={(e) => setAdminVerified(e.target.checked)}
              className="mt-0.5 accent-amber-700"
            />
            <span>
              Shop Admin Verification: I have reviewed the GSTIN, HSN/UQC, POS, tax split,
              and transport warnings above and confirm exporting this draft.
            </span>
          </label>
        </div>
      ) : (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 flex items-center gap-2 text-emerald-800 font-semibold">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          All pre-export GSTIN, HSN/UQC, POS, tax split, and transport checks passed.
        </div>
      )}

      {panelError && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-rose-700 font-semibold">
          {panelError}
        </div>
      )}

      {/* Standalone Export Actions (E-Invoice shown ONLY when einvoiceApplicable is ON) */}
      <div className={`grid grid-cols-1 ${einvoiceApplicable ? 'md:grid-cols-2' : ''} gap-3`}>
        <div className="border border-slate-200 rounded-xl p-3 space-y-2">
          <div className="font-bold text-slate-900">Standalone E-Way Bill Export</div>
          <div className="text-[11px] text-slate-500">
            NIC offline E-Way JSON (`billLists`), flat CSV, or Excel spreadsheet.
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!canExport}
              onClick={() => runEwayDownload('json')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              E-Way JSON
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={() => runEwayDownload('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-800 font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              E-Way CSV
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={() => runEwayDownload('excel')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-emerald-900 font-semibold"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              E-Way Excel
            </button>
          </div>
        </div>

        {einvoiceApplicable && (
        <div
          data-testid="eway-einvoice-export-card"
          className="border border-slate-200 rounded-xl p-3 space-y-2"
        >
          <div className="font-bold text-slate-900">Standalone GST E-Invoice (IRN) Export</div>
          <div className="text-[11px] text-slate-500">
            IRP v1.1 document payload (`documents`), flat CSV, or Excel with IRN/Ack fields.
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!canExport}
              onClick={() => runEinvoiceDownload('json')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              E-Invoice JSON
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={() => runEinvoiceDownload('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-800 font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              E-Invoice CSV
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={() => runEinvoiceDownload('excel')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-emerald-900 font-semibold"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              E-Invoice Excel
            </button>
          </div>
        </div>
        )}
      </div>
    </section>
  );
};
