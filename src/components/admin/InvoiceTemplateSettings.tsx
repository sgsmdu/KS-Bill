import React from 'react';
import { Check, FileText, Receipt, RotateCcw, Upload } from 'lucide-react';
import {
  A4TemplateConfig,
  BusinessInvoiceConfig,
  InvoiceFormat,
  InvoiceLanguage,
  SharePdfStyle,
  ThermalTemplateConfig,
} from '../../types/adminSettings';
import { getFormatLabel, PRINTER_OPTIONS } from '../../utils/adminSettings';

interface InvoiceTemplateSettingsProps {
  config: BusinessInvoiceConfig;
  previewFormat: InvoiceFormat;
  previewLanguage: InvoiceLanguage;
  onPreviewFormatChange: (format: InvoiceFormat) => void;
  onPreviewLanguageChange: (lang: InvoiceLanguage) => void;
  onUpdateConfig: (updater: (prev: BusinessInvoiceConfig) => BusinessInvoiceConfig) => void;
  onRequestReset: (scope: InvoiceFormat | 'all') => void;
}

const FORMAT_TABS: {
  id: InvoiceFormat;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'a4', label: 'A4 Invoice', sub: '210 × 297 mm', icon: FileText },
  { id: 'thermal80', label: 'Thermal 80mm', sub: 'Standard POS roll', icon: Receipt },
  { id: 'thermal58', label: 'Thermal 58mm', sub: 'Compact mini roll', icon: Receipt },
];

export const InvoiceTemplateSettings: React.FC<InvoiceTemplateSettingsProps> = ({
  config,
  previewFormat,
  previewLanguage,
  onPreviewFormatChange,
  onPreviewLanguageChange,
  onUpdateConfig,
  onRequestReset,
}) => {
  const updateA4 = <K extends keyof A4TemplateConfig>(key: K, value: A4TemplateConfig[K]) => {
    onUpdateConfig((prev) => ({
      ...prev,
      templates: {
        ...prev.templates,
        a4: { ...prev.templates.a4, [key]: value },
      },
    }));
  };

  const updateThermal = <K extends keyof ThermalTemplateConfig>(
    format: 'thermal80' | 'thermal58',
    key: K,
    value: ThermalTemplateConfig[K],
  ) => {
    onUpdateConfig((prev) => ({
      ...prev,
      templates: {
        ...prev.templates,
        [format]: { ...prev.templates[format], [key]: value },
      },
    }));
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateA4('logoDataUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const formatPrinterKey =
    previewFormat === 'a4'
      ? 'a4Printer'
      : previewFormat === 'thermal80'
        ? 'thermal80Printer'
        : 'thermal58Printer';

  const printerChoices = PRINTER_OPTIONS[previewFormat];

  return (
    <div className="space-y-4">
      {/* Card 1: Format Defaults, Language & Customer PDF Share Format */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Invoice Format & Defaults</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure separate A4, 80mm, and 58mm templates for{' '}
              <strong className="text-slate-700">{config.businessName}</strong>.
            </p>
          </div>
          <button
            type="button"
            data-testid="reset-template-btn"
            onClick={() => onRequestReset(previewFormat)}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-slate-600 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset {getFormatLabel(previewFormat)}</span>
          </button>
        </div>

        {/* Format Selection Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {FORMAT_TABS.map((tab) => {
            const Icon = tab.icon;
            const isEditing = previewFormat === tab.id;
            const isDefault = config.defaultFormat === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`template-format-tab-${tab.id}`}
                onClick={() => onPreviewFormatChange(tab.id)}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  isEditing
                    ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600/30'
                    : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <Icon
                      className={`w-4 h-4 ${isEditing ? 'text-blue-700' : 'text-slate-500'}`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-bold text-slate-900">{tab.label}</span>
                  </div>
                  {isDefault && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      Active
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">{tab.sub}</div>
              </button>
            );
          })}
        </div>

        {/* Default Format, Language, Customer PDF Share Format, and Format Printer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label
              htmlFor="default-invoice-format"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Default Invoice Format
            </label>
            <select
              id="default-invoice-format"
              value={config.defaultFormat}
              onChange={(e) => {
                const next = e.target.value as InvoiceFormat;
                onUpdateConfig((prev) => ({
                  ...prev,
                  defaultFormat: next,
                  printer: { ...prev.printer, paperSize: next },
                }));
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="a4">A4 Invoice</option>
              <option value="thermal80">Thermal 80mm</option>
              <option value="thermal58">Thermal 58mm</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="format-default-printer"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Default Printer for {getFormatLabel(previewFormat)}
            </label>
            <select
              id="format-default-printer"
              value={config.printer[formatPrinterKey]}
              onChange={(e) =>
                onUpdateConfig((prev) => ({
                  ...prev,
                  printer: { ...prev.printer, [formatPrinterKey]: e.target.value },
                }))
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {printerChoices.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1">
              Invoice Language
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'en', label: 'English' },
                  { id: 'ta', label: 'தமிழ் (Tamil)' },
                ] as { id: InvoiceLanguage; label: string }[]
              ).map((lang) => {
                const active = previewLanguage === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    data-testid={`template-lang-${lang.id}`}
                    onClick={() => {
                      onPreviewLanguageChange(lang.id);
                      onUpdateConfig((prev) => ({ ...prev, defaultLanguage: lang.id }));
                    }}
                    className={`h-9 px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                      active
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>{lang.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1">
              Customer Shared PDF Format
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'a4', label: 'A4 PDF' },
                  { id: 'thermal', label: 'Thermal PDF' },
                ] as { id: SharePdfStyle; label: string }[]
              ).map((opt) => {
                const active = config.customerShareFormat === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onUpdateConfig((prev) => ({
                        ...prev,
                        customerShareFormat: opt.id,
                        pdf: { ...prev.pdf, customerPdfStyle: opt.id },
                        whatsapp: { ...prev.whatsapp, pdfStyle: opt.id },
                      }))
                    }
                    className={`h-9 px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                      active
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Card 2: Format-Specific Template Fields (A4 vs Thermal 80mm / 58mm) */}
      {previewFormat === 'a4' ? (
        <>
          {/* A4 Header Settings */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              A4 Header Settings
            </h3>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.templates.a4.showLogo}
                  onChange={(e) => updateA4('showLogo', e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>Show Shop Logo</span>
              </label>

              <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upload Logo</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={handleLogoFileChange}
                  className="sr-only"
                />
              </label>

              {config.templates.a4.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => updateA4('logoDataUrl', undefined)}
                  className="text-xs text-red-600 hover:underline cursor-pointer"
                >
                  Remove uploaded logo
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Shop / Business Name (English)
                </label>
                <input
                  type="text"
                  data-testid="a4-shop-name-input"
                  value={config.templates.a4.shopName}
                  onChange={(e) => updateA4('shopName', e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Shop Name (Tamil — தமிழ்)
                </label>
                <input
                  type="text"
                  value={config.templates.a4.shopNameTamil}
                  onChange={(e) => updateA4('shopNameTamil', e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-tamil text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Business Address
                </label>
                <input
                  type="text"
                  value={config.templates.a4.fullAddress}
                  onChange={(e) => updateA4('fullAddress', e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Phone Number
                </label>
                <input
                  type="text"
                  value={config.templates.a4.phone}
                  onChange={(e) => updateA4('phone', e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  WhatsApp Number
                </label>
                <input
                  type="text"
                  value={config.templates.a4.whatsappNumber}
                  onChange={(e) => updateA4('whatsappNumber', e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">GSTIN</label>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.templates.a4.showGstin}
                      onChange={(e) => updateA4('showGstin', e.target.checked)}
                    />
                    <span>Show</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={config.templates.a4.gstin}
                  onChange={(e) => updateA4('gstin', e.target.value.toUpperCase())}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    Business Registration Details
                  </label>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.templates.a4.showRegistrationDetails}
                      onChange={(e) => updateA4('showRegistrationDetails', e.target.checked)}
                    />
                    <span>Show</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={config.templates.a4.registrationDetails}
                  onChange={(e) => updateA4('registrationDetails', e.target.value)}
                  placeholder="Optional Udyam / CIN / FSSAI"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* A4 Body Columns */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              A4 Body & Tax Breakdown
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  { key: 'showHsnSac', label: 'Show HSN / SAC column' },
                  { key: 'showDiscountColumn', label: 'Show Discount column' },
                  { key: 'showTaxBreakup', label: 'Show CGST / SGST tax breakup' },
                  { key: 'showPaymentSummary', label: 'Show payment received & balance due' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50/50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={config.templates.a4[item.key]}
                    onChange={(e) => updateA4(item.key, e.target.checked)}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </section>

          {/* A4 Footer Settings */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              A4 Footer, Policy & Verification
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Thank-You Note (English)
                </label>
                <input
                  type="text"
                  value={config.templates.a4.thankYouNote}
                  onChange={(e) => updateA4('thankYouNote', e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Thank-You Note (Tamil)
                </label>
                <input
                  type="text"
                  value={config.templates.a4.thankYouNoteTamil}
                  onChange={(e) => updateA4('thankYouNoteTamil', e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-tamil text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Return Policy / Warranty Note
                </label>
                <input
                  type="text"
                  value={config.templates.a4.returnPolicyNote}
                  onChange={(e) => updateA4('returnPolicyNote', e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Terms & Conditions
                </label>
                <textarea
                  rows={2}
                  value={config.templates.a4.termsAndConditions}
                  onChange={(e) => updateA4('termsAndConditions', e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.templates.a4.showSignature}
                    onChange={(e) => updateA4('showSignature', e.target.checked)}
                  />
                  <span>Show Authorized Signature</span>
                </label>
                {config.templates.a4.showSignature && (
                  <input
                    type="text"
                    value={config.templates.a4.signatureLabel}
                    onChange={(e) => updateA4('signatureLabel', e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.templates.a4.showQrCode}
                    onChange={(e) => updateA4('showQrCode', e.target.checked)}
                  />
                  <span>Show Optional QR Code</span>
                </label>
                {config.templates.a4.showQrCode && (
                  <input
                    type="text"
                    value={config.templates.a4.qrCodeLabel}
                    onChange={(e) => updateA4('qrCodeLabel', e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                  />
                )}
              </div>
            </div>
          </section>
        </>
      ) : (
        /* Separate Thermal 80mm or Thermal 58mm Settings */
        (() => {
          const tFormat = previewFormat;
          const tpl = config.templates[tFormat];
          const label = tFormat === 'thermal58' ? 'Thermal 58mm' : 'Thermal 80mm';

          return (
            <>
              <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {label} Header Settings
                  </h3>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tpl.showLogo}
                      onChange={(e) => updateThermal(tFormat, 'showLogo', e.target.checked)}
                    />
                    <span>Show Logo</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Shop Name (English)
                    </label>
                    <input
                      type="text"
                      value={tpl.shopName}
                      onChange={(e) => updateThermal(tFormat, 'shopName', e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Shop Name (Tamil)
                    </label>
                    <input
                      type="text"
                      value={tpl.shopNameTamil}
                      onChange={(e) => updateThermal(tFormat, 'shopNameTamil', e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-tamil text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Short Address
                    </label>
                    <input
                      type="text"
                      value={tpl.shortAddress}
                      onChange={(e) => updateThermal(tFormat, 'shortAddress', e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      value={tpl.phone}
                      onChange={(e) => updateThermal(tFormat, 'phone', e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-slate-700">GSTIN</label>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tpl.showGstin}
                          onChange={(e) => updateThermal(tFormat, 'showGstin', e.target.checked)}
                        />
                        <span>Show</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={tpl.gstin}
                      onChange={(e) =>
                        updateThermal(tFormat, 'gstin', e.target.value.toUpperCase())
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {label} Body & Summary Options
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'showCustomerInfo', label: 'Show customer name & phone' },
                      { key: 'showDiscountSummary', label: 'Show discount summary' },
                      { key: 'showTaxSummary', label: 'Show GST tax summary' },
                      { key: 'showPaymentDetails', label: 'Show payment mode & status' },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.key}
                      className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50/50 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={tpl[opt.key]}
                        onChange={(e) => updateThermal(tFormat, opt.key, e.target.checked)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {label} Footer
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Short Thank-You Note (English)
                    </label>
                    <input
                      type="text"
                      value={tpl.thankYouNote}
                      onChange={(e) => updateThermal(tFormat, 'thankYouNote', e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Short Thank-You Note (Tamil)
                    </label>
                    <input
                      type="text"
                      value={tpl.thankYouNoteTamil}
                      onChange={(e) => updateThermal(tFormat, 'thankYouNoteTamil', e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-tamil text-slate-900"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tpl.showReturnNote}
                        onChange={(e) => updateThermal(tFormat, 'showReturnNote', e.target.checked)}
                      />
                      <span>Show Return / Warranty Note</span>
                    </label>
                    {tpl.showReturnNote && (
                      <input
                        type="text"
                        value={tpl.returnNote}
                        onChange={(e) => updateThermal(tFormat, 'returnNote', e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                      />
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tpl.showQrCode}
                        onChange={(e) => updateThermal(tFormat, 'showQrCode', e.target.checked)}
                      />
                      <span>Show Optional QR Code</span>
                    </label>
                    {tpl.showQrCode && (
                      <input
                        type="text"
                        value={tpl.qrCodeLabel}
                        onChange={(e) => updateThermal(tFormat, 'qrCodeLabel', e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                      />
                    )}
                  </div>
                </div>
              </section>
            </>
          );
        })()
      )}
    </div>
  );
};
