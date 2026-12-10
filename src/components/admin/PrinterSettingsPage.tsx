import React from 'react';
import { Eye, Info, Printer } from 'lucide-react';
import {
  BusinessInvoiceConfig,
  DetectedDeviceCapabilities,
  InvoiceFormat,
  PrintFontSize,
  PrintMarginPreset,
  PrintOrientation,
} from '../../types/adminSettings';
import { PRINTER_OPTIONS } from '../../utils/adminSettings';

interface PrinterSettingsPageProps {
  config: BusinessInvoiceConfig;
  capabilities: DetectedDeviceCapabilities;
  onUpdateConfig: (updater: (prev: BusinessInvoiceConfig) => BusinessInvoiceConfig) => void;
  onPreviewFormatChange: (format: InvoiceFormat) => void;
  onPrintTest: () => void;
  onOpenPrintPreview: () => void;
}

export const PrinterSettingsPage: React.FC<PrinterSettingsPageProps> = ({
  config,
  capabilities,
  onUpdateConfig,
  onPreviewFormatChange,
  onPrintTest,
  onOpenPrintPreview,
}) => {
  const { printer } = config;
  const allPrinters = [
    ...PRINTER_OPTIONS.thermal80,
    ...PRINTER_OPTIONS.thermal58,
    ...PRINTER_OPTIONS.a4,
  ];

  const updatePrinter = <K extends keyof typeof printer>(
    key: K,
    value: (typeof printer)[K],
  ) => {
    onUpdateConfig((prev) => ({
      ...prev,
      printer: { ...prev.printer, [key]: value },
    }));
  };

  return (
    <div className="space-y-4">
      {/* Honest Browser Printing & Hardware Notice (Never shows fake connected status) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-start gap-2.5 text-xs text-slate-700">
        <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <div className="font-semibold text-slate-900">
            Browser Print &amp; PDF Fallback Active
          </div>
          <p className="text-slate-600 leading-relaxed">
            Standard web browsers print through your operating system print queue or Save as PDF.
            Live USB or Bluetooth thermal printer connection status cannot be verified until paired
            with a tested device driver.
          </p>
          <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px]">
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
              Browser Print: {capabilities.browserPrintSupported ? 'Available' : 'Unavailable'}
            </span>
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
              Direct USB/BT Status: Not detectable in browser
            </span>
          </div>
        </div>
      </div>

      {/* Printer Assignments */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Printer Assignments</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              A4 Printer
            </label>
            <select
              value={printer.a4Printer}
              onChange={(e) => updatePrinter('a4Printer', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {PRINTER_OPTIONS.a4.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              80mm Thermal Printer
            </label>
            <select
              value={printer.thermal80Printer}
              onChange={(e) => updatePrinter('thermal80Printer', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {PRINTER_OPTIONS.thermal80.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              58mm Thermal Printer
            </label>
            <select
              value={printer.thermal58Printer}
              onChange={(e) => updatePrinter('thermal58Printer', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {PRINTER_OPTIONS.thermal58.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Default Printer for This Device ({config.device.deviceId})
            </label>
            <select
              value={printer.defaultDevicePrinter}
              onChange={(e) => {
                const next = e.target.value;
                onUpdateConfig((prev) => ({
                  ...prev,
                  printer: { ...prev.printer, defaultDevicePrinter: next },
                  device: { ...prev.device, defaultPrinterId: next },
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
        </div>
      </section>

      {/* Page Layout & Visibility */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Paper Size, Margins &amp; Visibility
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Paper Size</label>
            <select
              value={printer.paperSize}
              onChange={(e) => {
                const next = e.target.value as InvoiceFormat;
                updatePrinter('paperSize', next);
                onPreviewFormatChange(next);
              }}
              className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              <option value="a4">A4 (210mm)</option>
              <option value="thermal80">Thermal 80mm</option>
              <option value="thermal58">Thermal 58mm</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Orientation</label>
            <select
              value={printer.orientation}
              onChange={(e) => updatePrinter('orientation', e.target.value as PrintOrientation)}
              className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape (A4)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Margins</label>
            <select
              value={printer.margins}
              onChange={(e) => updatePrinter('margins', e.target.value as PrintMarginPreset)}
              className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              <option value="compact">Compact</option>
              <option value="standard">Standard</option>
              <option value="wide">Wide</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Font Size</label>
            <select
              value={printer.fontSize}
              onChange={(e) => updatePrinter('fontSize', e.target.value as PrintFontSize)}
              className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
          {(
            [
              { key: 'showLogo', label: 'Logo Visibility' },
              { key: 'showHeader', label: 'Header Visibility' },
              { key: 'showFooter', label: 'Footer Visibility' },
            ] as const
          ).map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={printer[item.key]}
                onChange={(e) => updatePrinter(item.key, e.target.checked)}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </section>

      {/* Tamil Font Print Preview + Actions */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Tamil Font Preview &amp; Print Test
          </h3>
          <span className="font-mono text-[11px] text-slate-500">Noto Sans Tamil</span>
        </div>

        <div
          data-testid="printer-tamil-preview"
          className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 font-tamil space-y-1 text-slate-900"
        >
          <div className="text-sm font-bold">{config.templates.a4.shopNameTamil}</div>
          <div className="text-xs text-slate-700">
            டெல் லேப்டாப் × 1 · 4K சிசிடிவி கேமரா × 2 · மொத்த தொகை: ₹59,862.00
          </div>
          <div className="text-xs text-slate-500">{config.templates.a4.thankYouNoteTamil}</div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="printer-test-btn"
            onClick={onPrintTest}
            className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print Test (Browser Print)</span>
          </button>

          <button
            type="button"
            data-testid="printer-preview-btn"
            onClick={onOpenPrintPreview}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Invoice Print Preview</span>
          </button>
        </div>
      </section>
    </div>
  );
};
