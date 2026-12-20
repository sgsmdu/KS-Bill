import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  RotateCcw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { PlatformRole } from '../../types/platform';
import {
  BackupInspectionResult,
  BusinessBackupStateInput,
  KsBusinessBackupPayload,
  createBusinessJsonBackup,
  downloadTextExportFile,
  generateBusinessSpreadsheetCsvs,
  getLatestBusinessDataTimestamp,
  inspectBusinessBackupJson,
  loadBackupAuditLogs,
  loadRecordedBackupTimestamp,
  restoreBusinessBackupFromJson,
} from '../../utils/databaseBackup';
import { toIsoDateOnly } from '../../utils/licenceLogic';

interface DatabaseBackupPanelProps {
  actorRole: PlatformRole;
  actorName?: string;
  getCurrentBackupInput: () => BusinessBackupStateInput | null;
  onApplyRestoredBackup: (payload: KsBusinessBackupPayload) => void;
  onNotify: (message: string) => void;
}

export const DatabaseBackupPanel: React.FC<DatabaseBackupPanelProps> = ({
  actorRole,
  actorName = 'Shop Admin',
  getCurrentBackupInput,
  onApplyRestoredBackup,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [pendingJsonText, setPendingJsonText] = useState<string | null>(null);
  const [pendingFileName, setPendingFileName] = useState<string>('');
  const [inspection, setInspection] = useState<BackupInspectionResult | null>(null);
  const [overrideOlderConfirmed, setOverrideOlderConfirmed] = useState(false);

  const canRestore = actorRole !== 'cashier' && actorRole !== 'owner';
  const snapshotInput = useMemo(() => {
    void refreshTick;
    return getCurrentBackupInput();
  }, [getCurrentBackupInput, refreshTick]);

  const recordedBackupIso = snapshotInput
    ? loadRecordedBackupTimestamp(snapshotInput.businessId)
    : null;
  const latestStateTs = snapshotInput
    ? getLatestBusinessDataTimestamp(snapshotInput).latestIso
    : null;

  const auditHistory = useMemo(() => {
    void refreshTick;
    return snapshotInput ? loadBackupAuditLogs(snapshotInput.businessId) : [];
  }, [refreshTick, snapshotInput]);

  if (!snapshotInput) return null;

  const activeBizName =
    snapshotInput.settings?.businessName ||
    snapshotInput.store.businessUnits.find((u) => u.businessId === snapshotInput.businessId)?.name ||
    snapshotInput.businessId;
  const safeSlug = activeBizName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || 'shop';
  const todayStr = toIsoDateOnly(new Date());

  const handleExportJson = () => {
    const fresh = getCurrentBackupInput();
    if (!fresh) return;
    const { payload, jsonText } = createBusinessJsonBackup(fresh, {
      actorName,
      actorRole,
    });
    downloadTextExportFile(
      `ks-backup-${safeSlug}-${todayStr}.json`,
      jsonText,
      'application/json;charset=utf-8',
    );
    setRefreshTick((n) => n + 1);
    onNotify(
      `Exported SHA-256 verified JSON backup for ${payload.businessName} (${payload.checksumSha256.slice(0, 12)}…).`,
    );
  };

  const handleExportCsv = (which: 'invoices' | 'items' | 'parties') => {
    const fresh = getCurrentBackupInput();
    if (!fresh) return;
    const { invoicesCsv, itemsCsv, partiesCsv } = generateBusinessSpreadsheetCsvs({
      businessId: fresh.businessId,
      businessName: activeBizName,
      invoices: fresh.invoices,
      items: fresh.items,
      customers: fresh.customers,
      vendors: fresh.vendors,
      actorName,
      actorRole,
      recordAudit: true,
    });
    setRefreshTick((n) => n + 1);
    if (which === 'invoices') {
      downloadTextExportFile(
        `ks-invoices-${safeSlug}-${todayStr}.csv`,
        invoicesCsv,
        'text/csv;charset=utf-8',
      );
      onNotify(`Exported Invoices Excel/CSV for ${activeBizName}.`);
    } else if (which === 'items') {
      downloadTextExportFile(
        `ks-items-stock-${safeSlug}-${todayStr}.csv`,
        itemsCsv,
        'text/csv;charset=utf-8',
      );
      onNotify(`Exported Items & Stock Excel/CSV for ${activeBizName}.`);
    } else {
      downloadTextExportFile(
        `ks-customers-vendors-${safeSlug}-${todayStr}.csv`,
        partiesCsv,
        'text/csv;charset=utf-8',
      );
      onNotify(`Exported Customers & Vendors Excel/CSV for ${activeBizName}.`);
    }
  };

  const handleSelectRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const fresh = getCurrentBackupInput();
      if (!fresh) return;
      const result = inspectBusinessBackupJson({
        jsonText: text,
        activeStoreId: fresh.store.id,
        activeBusinessId: fresh.businessId,
        activeBusinessName: activeBizName,
        currentState: fresh,
      });
      setPendingJsonText(text);
      setPendingFileName(file.name);
      setInspection(result);
      setOverrideOlderConfirmed(false);
    };
    reader.onerror = () => {
      setPendingJsonText(null);
      setPendingFileName(file.name);
      setInspection({
        valid: false,
        error: 'Unable to read selected file from disk.',
        currentLatestIso: latestStateTs,
        currentLatestMs: null,
        isOlderThanCurrent: false,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmRestore = () => {
    if (!pendingJsonText || !inspection?.valid) return;
    const fresh = getCurrentBackupInput();
    if (!fresh) return;
    try {
      const res = restoreBusinessBackupFromJson(pendingJsonText, {
        activeStoreId: fresh.store.id,
        activeBusinessId: fresh.businessId,
        activeBusinessName: activeBizName,
        actorName,
        actorRole,
        currentState: fresh,
        allowOlderOverride: overrideOlderConfirmed,
        applyRestoredData: onApplyRestoredBackup,
      });
      if (res.requiresOverride) {
        setInspection(res.inspection);
        return;
      }
      setPendingJsonText(null);
      setPendingFileName('');
      setInspection(null);
      setOverrideOlderConfirmed(false);
      setRefreshTick((n) => n + 1);
      onNotify(`Restored database backup for ${activeBizName}.`);
    } catch (err) {
      setInspection({
        valid: false,
        error: err instanceof Error ? err.message : 'Restore failed safely with no changes.',
        currentLatestIso: latestStateTs,
        currentLatestMs: null,
        isOlderThanCurrent: false,
      });
    }
  };

  return (
    <section
      data-testid="database-backup-panel"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 text-xs mt-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-700" aria-hidden="true" />
            <span>Database Backup &amp; Export</span>
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Business-scoped backup for <strong>{activeBizName}</strong> (With-GST &amp; Without-GST
            data stay strictly separated).
          </p>
        </div>

        <div className="text-right font-mono text-[10.5px] text-slate-500">
          <div>
            Latest Data: <strong>{latestStateTs ? latestStateTs.slice(0, 19).replace('T', ' ') : '—'}</strong>
          </div>
          <div>
            Last Export/Restore:{' '}
            <strong>{recordedBackupIso ? recordedBackupIso.slice(0, 19).replace('T', ' ') : 'Never'}</strong>
          </div>
        </div>
      </div>

      {/* Export Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5">
            <FileJson className="w-4 h-4 text-blue-700" aria-hidden="true" />
            <span>JSON Full Business Backup</span>
          </div>
          <p className="text-[11px] text-slate-500">
            Includes schema version, timestamp, invoices, items/stock, customers, vendors, ledgers,
            and business settings.
          </p>
          <button
            type="button"
            data-testid="backup-export-json-btn"
            onClick={handleExportJson}
            className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export JSON Backup</span>
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <span>Excel / CSV Exports</span>
          </div>
          <p className="text-[11px] text-slate-500">
            UTF-8 spreadsheets scoped strictly to {activeBizName}, ready to open in Excel.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              data-testid="backup-export-invoices-csv-btn"
              onClick={() => handleExportCsv('invoices')}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Invoices CSV
            </button>
            <button
              type="button"
              data-testid="backup-export-items-csv-btn"
              onClick={() => handleExportCsv('items')}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Items &amp; Stock CSV
            </button>
            <button
              type="button"
              data-testid="backup-export-parties-csv-btn"
              onClick={() => handleExportCsv('parties')}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Customers &amp; Vendors CSV
            </button>
          </div>
        </div>
      </div>

      {/* Import & Restore (Admin only) */}
      {canRestore && (
        <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-indigo-700" aria-hidden="true" />
                <span>Import &amp; Restore from JSON Backup</span>
              </div>
              <p className="text-[11px] text-slate-500">
                Validates business identity and compares backup timestamp against latest data before
                restoring.
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                data-testid="backup-import-file-input"
                onChange={handleSelectRestoreFile}
                className="hidden"
              />
              <button
                type="button"
                data-testid="backup-select-file-btn"
                onClick={() => fileInputRef.current?.click()}
                className="h-8 px-3 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Select Backup JSON</span>
              </button>
            </div>
          </div>

          {inspection && !inspection.valid && (
            <div
              role="alert"
              data-testid="backup-import-error"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-rose-900 font-medium flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 text-rose-700 mt-0.5" />
              <span>{inspection.error}</span>
            </div>
          )}

          {inspection && inspection.valid && inspection.payload && inspection.summary && (
            <div
              data-testid="backup-restore-preview"
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900">
                    Ready to Restore: {pendingFileName || 'Backup JSON'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-600">
                    Business: {inspection.payload.businessName} ({inspection.payload.gstType}) ·
                    Backup Time: {inspection.payload.exportedAt.slice(0, 19).replace('T', ' ')}
                  </div>
                </div>
                {inspection.isOlderThanCurrent ? (
                  <span
                    data-testid="backup-older-badge"
                    className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 font-bold text-[10.5px]"
                  >
                    Older Backup Warning
                  </span>
                ) : (
                  <span
                    data-testid="backup-newer-badge"
                    className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10.5px] inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Latest / Valid Timestamp</span>
                  </span>
                )}
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-mono text-emerald-800 font-semibold">
                  SHA-256 Checksum Verified: {inspection.payload.checksumSha256.slice(0, 16)}…
                </div>
                <div
                  data-testid="backup-preview-counts"
                  className="text-[11px] text-slate-700 font-mono"
                >
                  Records: {inspection.summary.itemCount} items · {inspection.summary.invoiceCount}{' '}
                  invoices · {inspection.summary.purchaseBillCount} purchases ·{' '}
                  {inspection.summary.customerCount} customers · {inspection.summary.vendorCount}{' '}
                  vendors · {inspection.summary.movementCount} movements
                </div>
              </div>

              {inspection.isOlderThanCurrent && (
                <div
                  data-testid="backup-older-warning"
                  className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-950 space-y-2"
                >
                  <div className="flex items-start gap-2 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                    <span>{inspection.warningMessage}</span>
                  </div>
                  <label className="flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="backup-override-older-checkbox"
                      checked={overrideOlderConfirmed}
                      onChange={(e) => setOverrideOlderConfirmed(e.target.checked)}
                    />
                    <span>
                      Override warning and overwrite current/latest data with this older backup
                    </span>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingJsonText(null);
                    setInspection(null);
                    setOverrideOlderConfirmed(false);
                  }}
                  className="h-8 px-3 rounded-lg border border-slate-300 bg-white font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="backup-confirm-restore-btn"
                  disabled={inspection.isOlderThanCurrent && !overrideOlderConfirmed}
                  onClick={handleConfirmRestore}
                  className="h-8 px-3.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {inspection.isOlderThanCurrent
                      ? 'Restore Older Backup (Override)'
                      : 'Confirm Restore'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {/* Export & Restore Audit Log */}
      {auditHistory.length > 0 && (
        <div
          data-testid="backup-audit-log"
          className="rounded-xl border border-slate-200 overflow-hidden"
        >
          <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
            Export &amp; Restore Audit Trail ({auditHistory.length})
          </div>
          <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 text-[11px]">
            {auditHistory.slice(0, 10).map((row) => (
              <div
                key={row.id}
                className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span className="font-bold text-slate-900">{row.who}</span>{' '}
                  <span className="text-slate-500">({row.actorRole})</span> —{' '}
                  <span className="text-slate-700">{row.scope}</span>
                </div>
                <div className="font-mono text-slate-500 shrink-0">
                  {row.when.slice(0, 19).replace('T', ' ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
