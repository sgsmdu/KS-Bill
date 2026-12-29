import React, { useState } from 'react';
import { Eye, Info, Palette, Printer, Volume2, VolumeX } from 'lucide-react';
import { playPaymentSuccessChime } from '../../utils/soundCues';
import {
  A4ColorTheme,
  A4HeaderAlignment,
  BusinessInvoiceConfig,
  DetectedDeviceCapabilities,
  DocumentPrintMeta,
  InvoiceFormat,
  PrintFontSize,
  PrintMarginPreset,
  PrintOrientation,
} from '../../types/adminSettings';
import { PRINTER_OPTIONS } from '../../utils/adminSettings';
import { resolveCounterPrinterName, triggerDirectPrint } from '../../utils/directPrint';

interface PrinterSettingsPageProps {
  config: BusinessInvoiceConfig;
  capabilities: DetectedDeviceCapabilities;
  previewDocumentVariant?: 'billing' | 'quotation';
  onPreviewDocumentVariantChange?: (variant: 'billing' | 'quotation') => void;
  onUpdateConfig: (updater: (prev: BusinessInvoiceConfig) => BusinessInvoiceConfig) => void;
  onPreviewFormatChange: (format: InvoiceFormat) => void;
  onPrintTest: () => void;
  onOpenPrintPreview: () => void;
}

export const PrinterSettingsPage: React.FC<PrinterSettingsPageProps> = ({
  config,
  capabilities,
  previewDocumentVariant = 'billing',
  onPreviewDocumentVariantChange,
  onUpdateConfig,
  onPreviewFormatChange,
  onPrintTest,
  onOpenPrintPreview,
}) => {
  const { printer } = config;
  const [thermalRoll, setThermalRoll] = useState<'thermal80' | 'thermal58'>('thermal80');
  const [docMetaTab, setDocMetaTab] = useState<'billing' | 'quotation'>(previewDocumentVariant);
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

  const updateDocMeta = (
    variant: 'billing' | 'quotation',
    patch: Partial<DocumentPrintMeta>,
  ) => {
    const targetKey = variant === 'quotation' ? 'quotationDocMeta' : 'billingDocMeta';
    onUpdateConfig((prev) => {
      const currentMeta = prev.printer[targetKey] ?? {
        headerTitle: variant === 'quotation' ? 'QUOTATION / ESTIMATE' : 'TAX INVOICE',
        headerSubtext: '',
        footerText: '',
        showQrCode: variant === 'billing',
        qrCodeLabel: 'Scan QR',
      };
      return {
        ...prev,
        printer: {
          ...prev.printer,
          [targetKey]: { ...currentMeta, ...patch },
        },
      };
    });
  };

  const activeDocMeta =
    (docMetaTab === 'quotation' ? printer.quotationDocMeta : printer.billingDocMeta) ?? {
      headerTitle: docMetaTab === 'quotation' ? 'QUOTATION / ESTIMATE' : 'TAX INVOICE',
      headerSubtext: '',
      footerText: '',
      showQrCode: docMetaTab === 'billing',
      qrCodeLabel: 'Scan QR',
    };

  const activeThermalTpl = config.templates[thermalRoll];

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

        {/* Counter Printer Pre-Binding & Direct Print */}
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Pre-Configured Counter Printer (Local Direct Print)
            </label>
            <input
              type="text"
              data-testid="counter-printer-name-input"
              value={printer.counterPrinterName ?? ''}
              onChange={(e) => updatePrinter('counterPrinterName', e.target.value)}
              placeholder={resolveCounterPrinterName(config)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                data-testid="direct-print-enabled-toggle"
                checked={Boolean(printer.directPrintEnabled)}
                onChange={(e) => updatePrinter('directPrintEnabled', e.target.checked)}
              />
              <span>Direct Print (Bypass Preview)</span>
            </label>
            <button
              type="button"
              data-testid="counter-direct-print-test-btn"
              onClick={() => {
                const res = triggerDirectPrint({
                  target: 'counter',
                  printerName: resolveCounterPrinterName(config),
                  content: `TEST COUNTER RECEIPT\nBusiness: ${config.businessName}\nPrinter: ${resolveCounterPrinterName(config)}`,
                  directPrintEnabled: printer.directPrintEnabled,
                });
                if (!res.ok) {
                  alert(res.error || 'Counter printer test failed.');
                } else {
                  onPrintTest();
                }
              }}
              className="h-8 px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-bold text-blue-800 cursor-pointer"
            >
              Test Direct Print
            </button>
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

      {/* A4 Colour Themes & Header Alignment (Shop Admin Controlled) */}
      <section
        data-testid="printer-a4-theme-section"
        className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-blue-700" />
            A4 Colour Theme &amp; Header Alignment
          </h3>
          <button
            type="button"
            onClick={() => onPreviewFormatChange('a4')}
            className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            Preview A4
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">A4 Colour Theme</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'slate', label: 'Classic Slate', dot: 'bg-slate-900' },
                  { id: 'blue', label: 'Royal Blue', dot: 'bg-blue-700' },
                  { id: 'emerald', label: 'Emerald', dot: 'bg-emerald-700' },
                ] as { id: A4ColorTheme; label: string; dot: string }[]
              ).map((theme) => {
                const active = (config.templates.a4.colorTheme ?? 'slate') === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    data-testid={`a4-theme-${theme.id}`}
                    onClick={() =>
                      onUpdateConfig((prev) => ({
                        ...prev,
                        templates: {
                          ...prev.templates,
                          a4: { ...prev.templates.a4, colorTheme: theme.id },
                        },
                      }))
                    }
                    className={`h-9 px-2 rounded-lg border flex items-center gap-1.5 font-semibold cursor-pointer ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${theme.dot}`} />
                    <span className="truncate">{theme.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">A4 Header Alignment</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['left', 'center', 'right'] as A4HeaderAlignment[]).map((align) => {
                const active = (config.templates.a4.headerAlignment ?? 'left') === align;
                return (
                  <button
                    key={align}
                    type="button"
                    data-testid={`a4-align-${align}`}
                    onClick={() =>
                      onUpdateConfig((prev) => ({
                        ...prev,
                        templates: {
                          ...prev.templates,
                          a4: { ...prev.templates.a4, headerAlignment: align },
                        },
                      }))
                    }
                    className={`h-9 px-2 rounded-lg border capitalize font-semibold cursor-pointer ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {align}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Separate Billing vs Quotation Header, Footer & QR Controls */}
      <section
        data-testid="printer-billing-quotation-meta"
        className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Separate Billing &amp; Quotation Header, Footer &amp; QR
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Customize Billing receipts and Quotation estimates independently without mixing them.
            </p>
          </div>
          <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
            {(['billing', 'quotation'] as const).map((v) => (
              <button
                key={v}
                type="button"
                data-testid={`doc-meta-tab-${v}`}
                onClick={() => {
                  setDocMetaTab(v);
                  onPreviewDocumentVariantChange?.(v);
                }}
                className={`px-2.5 py-1 rounded-md font-semibold capitalize cursor-pointer ${
                  docMetaTab === v
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              {docMetaTab === 'quotation' ? 'Quotation Header Title' : 'Billing Header Title'}
            </label>
            <input
              type="text"
              data-testid={`doc-meta-title-${docMetaTab}`}
              value={activeDocMeta.headerTitle}
              onChange={(e) =>
                updateDocMeta(docMetaTab, { headerTitle: e.target.value })
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Header Subtext</label>
            <input
              type="text"
              value={activeDocMeta.headerSubtext}
              onChange={(e) =>
                updateDocMeta(docMetaTab, { headerSubtext: e.target.value })
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Footer Text</label>
            <input
              type="text"
              value={activeDocMeta.footerText}
              onChange={(e) =>
                updateDocMeta(docMetaTab, { footerText: e.target.value })
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={activeDocMeta.showQrCode}
                onChange={(e) =>
                  updateDocMeta(docMetaTab, { showQrCode: e.target.checked })
                }
              />
              <span>
                Show QR Code on {docMetaTab === 'quotation' ? 'Quotations' : 'Bills'}
              </span>
            </label>
            {activeDocMeta.showQrCode && (
              <input
                type="text"
                value={activeDocMeta.qrCodeLabel}
                onChange={(e) =>
                  updateDocMeta(docMetaTab, { qrCodeLabel: e.target.value })
                }
                placeholder="QR caption"
                className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
              />
            )}
          </div>
        </div>
      </section>

      {/* Thermal Header, Title & Footer Editing */}
      <section
        data-testid="printer-thermal-editor"
        className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Thermal Receipt Header, Title &amp; Footer Editor
          </h3>
          <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
            {(['thermal80', 'thermal58'] as const).map((roll) => (
              <button
                key={roll}
                type="button"
                onClick={() => {
                  setThermalRoll(roll);
                  onPreviewFormatChange(roll);
                }}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  thermalRoll === roll
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {roll === 'thermal80' ? '80mm Roll' : '58mm Roll'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Receipt Title (e.g. TAX INVOICE / CASH RECEIPT)
            </label>
            <input
              type="text"
              data-testid="thermal-receipt-title-input"
              value={activeThermalTpl.receiptTitle ?? ''}
              onChange={(e) =>
                onUpdateConfig((prev) => ({
                  ...prev,
                  templates: {
                    ...prev.templates,
                    [thermalRoll]: {
                      ...prev.templates[thermalRoll],
                      receiptTitle: e.target.value,
                    },
                  },
                }))
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Thermal Shop Header Name
            </label>
            <input
              type="text"
              value={activeThermalTpl.shopName}
              onChange={(e) =>
                onUpdateConfig((prev) => ({
                  ...prev,
                  templates: {
                    ...prev.templates,
                    [thermalRoll]: {
                      ...prev.templates[thermalRoll],
                      shopName: e.target.value,
                    },
                  },
                }))
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Thermal Short Header Address
            </label>
            <input
              type="text"
              value={activeThermalTpl.shortAddress}
              onChange={(e) =>
                onUpdateConfig((prev) => ({
                  ...prev,
                  templates: {
                    ...prev.templates,
                    [thermalRoll]: {
                      ...prev.templates[thermalRoll],
                      shortAddress: e.target.value,
                    },
                  },
                }))
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Thermal Footer Thank-You Note
            </label>
            <input
              type="text"
              data-testid="thermal-footer-note-input"
              value={activeThermalTpl.thankYouNote}
              onChange={(e) =>
                onUpdateConfig((prev) => ({
                  ...prev,
                  templates: {
                    ...prev.templates,
                    [thermalRoll]: {
                      ...prev.templates[thermalRoll],
                      thankYouNote: e.target.value,
                    },
                  },
                }))
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
          </div>
        </div>
      </section>

      {/* Billing Sound Cues Toggle */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              {config.device.soundFeedback ? (
                <Volume2 className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              )}
              <span>Billing Sound Cues</span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Keypad tap cue, payment completion chime, and blocked/error warning tone.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="shop-sound-cues-toggle"
              role="switch"
              aria-checked={Boolean(config.device.soundFeedback)}
              onClick={() => {
                const nextEnabled = !config.device.soundFeedback;
                onUpdateConfig((prev) => ({
                  ...prev,
                  device: { ...prev.device, soundFeedback: nextEnabled },
                }));
                if (nextEnabled) {
                  playPaymentSuccessChime(true);
                }
              }}
              className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                config.device.soundFeedback
                  ? 'border-blue-600 bg-blue-700 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {config.device.soundFeedback ? 'Sound ON' : 'Sound OFF'}
            </button>
          </div>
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
