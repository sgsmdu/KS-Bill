import React from 'react';
import { Laptop, MonitorSmartphone, Network, ShieldCheck } from 'lucide-react';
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
}

export const DeviceSettingsPage: React.FC<DeviceSettingsPageProps> = ({
  config,
  capabilities,
  onUpdateConfig,
  hybridStatus,
  pendingSyncCount = 0,
  unresolvedConflictCount = 0,
  onOpenHybridManager,
}) => {
  const { device } = config;
  const allPrinters = [
    ...PRINTER_OPTIONS.thermal80,
    ...PRINTER_OPTIONS.thermal58,
    ...PRINTER_OPTIONS.a4,
  ];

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
                · Pending Offline Queue: <span className="font-mono font-bold">{pendingSyncCount}</span>{' '}
                · Conflicts:{' '}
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
