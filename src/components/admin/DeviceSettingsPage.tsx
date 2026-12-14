import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  Laptop,
  MonitorSmartphone,
  Network,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { ksBillingRepository } from '../../repositories/localBillingRepository';
import { MigrationStatusInfo, StorageUsageInfo } from '../../repositories/types';
import {
  BusinessInvoiceConfig,
  DetectedDeviceCapabilities,
} from '../../types/adminSettings';
import { BillingMode } from '../../types/billing';
import { HybridSyncStatus } from '../../types/hybrid';
import { PRINTER_OPTIONS } from '../../utils/adminSettings';

interface DeviceSettingsPageProps {
  config: BusinessInvoiceConfig;
  capabilities: DetectedDeviceCapabilities;
  onUpdateConfig: (updater: (prev: BusinessInvoiceConfig) => BusinessInvoiceConfig) => void;
  hybridStatus?: HybridSyncStatus;
  pendingSyncCount?: number;
  unresolvedConflictCount?: number;
  onOpenHybridManager?: () => void;
  onBackupImported?: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DeviceSettingsPage: React.FC<DeviceSettingsPageProps> = ({
  config,
  capabilities,
  onUpdateConfig,
  hybridStatus,
  pendingSyncCount = 0,
  unresolvedConflictCount = 0,
  onOpenHybridManager,
  onBackupImported,
}) => {
  const { device } = config;
  const allPrinters = [
    ...PRINTER_OPTIONS.thermal80,
    ...PRINTER_OPTIONS.thermal58,
    ...PRINTER_OPTIONS.a4,
  ];

  const [storageUsage, setStorageUsage] = useState<StorageUsageInfo | null>(null);
  const [migrationStatus, setMigrationStatus] = useState<MigrationStatusInfo>(() =>
    ksBillingRepository.getMigrationStatus(),
  );
  const [storageBusy, setStorageBusy] = useState(false);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const refreshStorageInfo = useCallback(async () => {
    try {
      const usage = await ksBillingRepository.getStorageUsage();
      setStorageUsage(usage);
      setMigrationStatus(ksBillingRepository.getMigrationStatus());
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : 'Could not read storage usage.');
    }
  }, []);

  useEffect(() => {
    void refreshStorageInfo();
  }, [refreshStorageInfo]);

  const handleRequestPersist = async () => {
    setStorageBusy(true);
    setStorageError(null);
    try {
      const granted = await ksBillingRepository.requestPersistentStorage();
      await refreshStorageInfo();
      setStorageNotice(
        granted
          ? 'Browser granted persistent IndexedDB storage for this device.'
          : granted === false
            ? 'Browser kept best-effort storage (install as PWA or bookmark for stronger persistence).'
            : 'Persistent Storage API is not supported in this browser.',
      );
    } finally {
      setStorageBusy(false);
    }
  };

  const handleConfirmLegacyMigration = async () => {
    setStorageBusy(true);
    setStorageError(null);
    try {
      await ksBillingRepository.confirmLegacyMigrationAndClearBackup();
      setMigrationStatus(ksBillingRepository.getMigrationStatus());
      setStorageNotice('Confirmed IndexedDB migration and removed old localStorage backup.');
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : 'Failed to clear legacy backup.');
    } finally {
      setStorageBusy(false);
    }
  };

  const handleExportBackup = async () => {
    setStorageBusy(true);
    setStorageError(null);
    try {
      const json = await ksBillingRepository.exportBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ks-billing-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStorageNotice('Exported full KS Billing JSON backup.');
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : 'Failed to export backup.');
    } finally {
      setStorageBusy(false);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStorageBusy(true);
    setStorageError(null);
    try {
      const text = await file.text();
      const summary = await ksBillingRepository.importBackupJson(text);
      await refreshStorageInfo();
      onBackupImported?.();
      setStorageNotice(
        `Imported backup: ${summary.businessCount} businesses, ${summary.itemCount} items, ${summary.invoiceCount} invoices, ${summary.purchaseBillCount} purchase bills.`,
      );
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : 'Failed to import JSON backup.');
    } finally {
      setStorageBusy(false);
    }
  };

  const updateDevice = <K extends keyof typeof device>(key: K, value: (typeof device)[K]) => {
    onUpdateConfig((prev) => ({
      ...prev,
      device: { ...prev.device, [key]: value },
    }));
  };

  return (
    <div className="space-y-4">
      {onOpenHybridManager && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Network className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Hybrid Network, Registered Devices &amp; Offline Sync
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Status:{' '}
                <span className="font-mono font-bold text-slate-900">
                  {hybridStatus || 'ONLINE'}
                </span>{' '}
                · Pending Offline Queue:{' '}
                <span className="font-mono font-bold">{pendingSyncCount}</span> · Conflicts:{' '}
                <span className="font-mono font-bold">{unresolvedConflictCount}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="device-settings-open-hybrid"
            onClick={onOpenHybridManager}
            className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            Open Hybrid Device Manager
          </button>
        </section>
      )}

      {/* IndexedDB Storage, Persistence & JSON Backup */}
      <section
        data-testid="admin-storage-section"
        className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Local Database Storage &amp; Backup / சேமிப்பகம் &amp; காப்புப்பிரதி
              </h2>
              <p className="text-xs text-slate-500">
                IndexedDB (Dexie) normalized tables per business with dedicated OCR image blob
                storage.
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="storage-refresh-btn"
            disabled={storageBusy}
            onClick={() => void refreshStorageInfo()}
            className="h-8 px-2.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${storageBusy ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {storageUsage && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-slate-700">
                <HardDrive className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span data-testid="storage-usage-text">
                  Used: <strong className="font-mono">{formatBytes(storageUsage.usageBytes)}</strong>{' '}
                  of <strong className="font-mono">{formatBytes(storageUsage.quotaBytes)}</strong> (
                  {storageUsage.percentUsed}%)
                </span>
              </div>
              <span
                data-testid="storage-persisted-badge"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                  storageUsage.persisted
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                {storageUsage.persisted === true
                  ? 'Persistent Storage Active'
                  : storageUsage.persisted === false
                    ? 'Best-Effort Storage'
                    : 'Persistence API Unavailable'}
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all"
                style={{ width: `${Math.max(2, Math.min(100, storageUsage.percentUsed))}%` }}
              />
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center text-[11px]">
              <div className="rounded-lg bg-slate-50 border border-slate-200 py-1.5 px-1">
                <div className="font-mono font-bold text-slate-900">
                  {storageUsage.tableCounts.items}
                </div>
                <div className="text-slate-500">Items</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 py-1.5 px-1">
                <div className="font-mono font-bold text-slate-900">
                  {storageUsage.tableCounts.invoices}
                </div>
                <div className="text-slate-500">Invoices</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 py-1.5 px-1">
                <div className="font-mono font-bold text-slate-900">
                  {storageUsage.tableCounts.purchaseBills}
                </div>
                <div className="text-slate-500">Purchases</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 py-1.5 px-1">
                <div className="font-mono font-bold text-slate-900">
                  {storageUsage.tableCounts.movements}
                </div>
                <div className="text-slate-500">Movements</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 py-1.5 px-1">
                <div className="font-mono font-bold text-slate-900">
                  {storageUsage.tableCounts.vendors}
                </div>
                <div className="text-slate-500">Vendors</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 py-1.5 px-1">
                <div className="font-mono font-bold text-slate-900">
                  {storageUsage.tableCounts.blobs}
                </div>
                <div className="text-slate-500">
                  Blobs ({formatBytes(storageUsage.blobBytes)})
                </div>
              </div>
            </div>
          </div>
        )}

        {migrationStatus.migratedFromLocalStorage && migrationStatus.legacyBackupPresent && (
          <div
            data-testid="legacy-migration-banner"
            className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950"
          >
            <div>
              <strong>Migrated from localStorage:</strong> A safety backup of your old browser
              storage is kept until you confirm everything looks right.
            </div>
            <button
              type="button"
              data-testid="confirm-legacy-migration-btn"
              disabled={storageBusy}
              onClick={() => void handleConfirmLegacyMigration()}
              className="h-8 px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Confirm &amp; Clear Old Backup</span>
            </button>
          </div>
        )}

        {storageNotice && (
          <div
            role="status"
            data-testid="storage-action-notice"
            className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900"
          >
            {storageNotice}
          </div>
        )}

        {storageError && (
          <div
            role="alert"
            data-testid="storage-action-error"
            className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-900"
          >
            {storageError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            data-testid="storage-export-backup-btn"
            disabled={storageBusy}
            onClick={() => void handleExportBackup()}
            className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON Backup / காப்புப்பிரதி</span>
          </button>

          <button
            type="button"
            data-testid="storage-import-backup-btn"
            disabled={storageBusy}
            onClick={() => importInputRef.current?.click()}
            className="h-9 px-3.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import JSON Backup / மீட்டெடு</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            data-testid="storage-import-file-input"
            onChange={(e) => void handleImportBackup(e)}
            className="hidden"
          />

          {!storageUsage?.persisted && (
            <button
              type="button"
              data-testid="storage-request-persist-btn"
              disabled={storageBusy}
              onClick={() => void handleRequestPersist()}
              className="h-9 px-3 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Request Persistent Storage</span>
            </button>
          )}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex items-center gap-2">
          <MonitorSmartphone className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">Terminal &amp; Device Preferences</h2>
            <p className="text-xs text-slate-500">
              Configure billing counter identity, default printer, and local behavior for this
              device.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="device-name-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Device / Counter Name
            </label>
            <input
              id="device-name-input"
              data-testid="device-name-input"
              type="text"
              value={device.deviceName}
              onChange={(e) => updateDevice('deviceName', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="device-id-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Terminal ID
            </label>
            <input
              id="device-id-input"
              type="text"
              value={device.deviceId}
              onChange={(e) => updateDevice('deviceId', e.target.value.toUpperCase())}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="device-default-printer"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Default Printer on This Device
            </label>
            <select
              id="device-default-printer"
              value={device.defaultPrinterId}
              onChange={(e) => {
                const next = e.target.value;
                onUpdateConfig((prev) => ({
                  ...prev,
                  device: { ...prev.device, defaultPrinterId: next },
                  printer: { ...prev.printer, defaultDevicePrinter: next },
                }));
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {allPrinters.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="device-preferred-mode"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Preferred Billing Mode
            </label>
            <select
              id="device-preferred-mode"
              value={device.preferredBillingMode}
              onChange={(e) =>
                updateDevice('preferredBillingMode', e.target.value as BillingMode)
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="touch">Touch Billing</option>
              <option value="machine">Machine Billing</option>
              <option value="normal">Normal Billing</option>
              <option value="scan">Scan Billing</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={device.autoOpenPrintPreview}
              onChange={(e) => updateDevice('autoOpenPrintPreview', e.target.checked)}
            />
            <span>Auto-open invoice preview after checkout</span>
          </label>

          <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={device.soundFeedback}
              onChange={(e) => updateDevice('soundFeedback', e.target.checked)}
            />
            <span>Enable subtle keypad &amp; scan sound feedback</span>
          </label>
        </div>
      </section>

      {/* Honest Browser & Hardware Capabilities Readout */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Laptop className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Detected Browser Capabilities
            </h3>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Live browser check
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-600">Viewport Class</span>
            <span className="font-mono font-semibold text-slate-900">
              {capabilities.deviceCategory}
            </span>
          </div>
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-600">App Mode</span>
            <span className="font-mono font-semibold text-slate-900">
              {capabilities.isStandalonePwa ? 'Installed PWA' : 'Browser Tab'}
            </span>
          </div>
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-600">Browser Print Dialog</span>
            <span className="font-mono font-semibold text-slate-900">
              {capabilities.browserPrintSupported ? 'Available' : 'Unavailable'}
            </span>
          </div>
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-600">Native PDF Share Sheet</span>
            <span className="font-mono font-semibold text-slate-900">
              {capabilities.webShareFilesSupported ? 'Supported' : 'Download Fallback'}
            </span>
          </div>
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-600">WebUSB / Serial APIs</span>
            <span className="font-mono font-semibold text-slate-700">
              {capabilities.webUsbApiAvailable || capabilities.webSerialApiAvailable
                ? 'API Present (Unpaired)'
                : 'Not Available'}
            </span>
          </div>
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-600">Web Bluetooth API</span>
            <span className="font-mono font-semibold text-slate-700">
              {capabilities.webBluetoothApiAvailable ? 'API Present (Unpaired)' : 'Not Available'}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};
