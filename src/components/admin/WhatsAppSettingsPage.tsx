import React from 'react';
import { Download, ExternalLink, Info, MessageCircle, Share2 } from 'lucide-react';
import {
  BusinessInvoiceConfig,
  DetectedDeviceCapabilities,
  InvoiceFormat,
  InvoiceLanguage,
  PreviewInvoiceData,
  SharePdfStyle,
} from '../../types/adminSettings';
import {
  buildWhatsAppShareUrl,
  DEFAULT_WHATSAPP_TEMPLATE_EN,
  DEFAULT_WHATSAPP_TEMPLATE_TA,
  renderWhatsAppMessage,
} from '../../utils/adminSettings';

interface WhatsAppSettingsPageProps {
  config: BusinessInvoiceConfig;
  sampleInvoice: PreviewInvoiceData;
  capabilities: DetectedDeviceCapabilities;
  onUpdateConfig: (updater: (prev: BusinessInvoiceConfig) => BusinessInvoiceConfig) => void;
  onPreviewFormatChange: (format: InvoiceFormat) => void;
  onPreviewLanguageChange: (lang: InvoiceLanguage) => void;
  onSharePdf: (format: InvoiceFormat, language: InvoiceLanguage, message: string) => void;
  onDownloadPdf: (format: InvoiceFormat, language: InvoiceLanguage) => void;
  isExportingPdf: boolean;
}

const PLACEHOLDERS = [
  '{{customerName}}',
  '{{invoiceNumber}}',
  '{{total}}',
  '{{paidAmount}}',
  '{{balance}}',
] as const;

export const WhatsAppSettingsPage: React.FC<WhatsAppSettingsPageProps> = ({
  config,
  sampleInvoice,
  capabilities,
  onUpdateConfig,
  onPreviewFormatChange,
  onPreviewLanguageChange,
  onSharePdf,
  onDownloadPdf,
  isExportingPdf,
}) => {
  const { whatsapp } = config;

  const updateWhatsApp = <K extends keyof typeof whatsapp>(
    key: K,
    value: (typeof whatsapp)[K],
  ) => {
    onUpdateConfig((prev) => ({
      ...prev,
      whatsapp: { ...prev.whatsapp, [key]: value },
    }));
  };

  const renderedMessage = renderWhatsAppMessage(
    whatsapp.messageTemplate,
    sampleInvoice,
    config.businessName,
  );
  const waHref = buildWhatsAppShareUrl(sampleInvoice.customerPhone, renderedMessage);

  const effectivePdfFormat: InvoiceFormat =
    whatsapp.pdfStyle === 'a4'
      ? 'a4'
      : whatsapp.defaultFormat === 'thermal58'
        ? 'thermal58'
        : 'thermal80';

  return (
    <div className="space-y-4">
      {/* Main Toggle & Format Preferences */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">WhatsApp Invoice Sharing</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Prepare customer invoice messages and PDF files for WhatsApp sharing.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
            <input
              type="checkbox"
              data-testid="whatsapp-enabled-toggle"
              checked={whatsapp.enabled}
              onChange={(e) => updateWhatsApp('enabled', e.target.checked)}
            />
            <span>{whatsapp.enabled ? 'Enabled' : 'Disabled'}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Default Invoice Format
            </label>
            <select
              value={whatsapp.defaultFormat}
              onChange={(e) => {
                const next = e.target.value as InvoiceFormat;
                updateWhatsApp('defaultFormat', next);
                updateWhatsApp('pdfStyle', next === 'a4' ? 'a4' : 'thermal');
                onPreviewFormatChange(next);
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              <option value="a4">A4 Invoice</option>
              <option value="thermal80">Thermal 80mm</option>
              <option value="thermal58">Thermal 58mm</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              PDF Style
            </label>
            <select
              value={whatsapp.pdfStyle}
              onChange={(e) => {
                const style = e.target.value as SharePdfStyle;
                updateWhatsApp('pdfStyle', style);
                onPreviewFormatChange(style === 'a4' ? 'a4' : 'thermal80');
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              <option value="a4">A4 PDF</option>
              <option value="thermal">Thermal-Style PDF</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Invoice Language
            </label>
            <select
              value={whatsapp.language}
              onChange={(e) => {
                const lang = e.target.value as InvoiceLanguage;
                updateWhatsApp('language', lang);
                onPreviewLanguageChange(lang);
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              <option value="en">English</option>
              <option value="ta">தமிழ் (Tamil)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Editable WhatsApp Message Template */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Message Template
          </h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateWhatsApp('messageTemplate', DEFAULT_WHATSAPP_TEMPLATE_EN)}
              className="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer"
            >
              English Preset
            </button>
            <button
              type="button"
              onClick={() => updateWhatsApp('messageTemplate', DEFAULT_WHATSAPP_TEMPLATE_TA)}
              className="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium font-tamil text-slate-700 cursor-pointer"
            >
              தமிழ் Preset
            </button>
          </div>
        </div>

        <textarea
          rows={5}
          data-testid="whatsapp-template-textarea"
          value={whatsapp.messageTemplate}
          onChange={(e) => updateWhatsApp('messageTemplate', e.target.value)}
          className="w-full p-2.5 rounded-lg border border-slate-300 text-xs font-tamil text-slate-900 focus:border-blue-600 focus:outline-none"
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-500 mr-1">Insert token:</span>
          {PLACEHOLDERS.map((token) => (
            <button
              key={token}
              type="button"
              onClick={() =>
                updateWhatsApp('messageTemplate', `${whatsapp.messageTemplate} ${token}`)
              }
              className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 font-mono text-[11px] text-slate-700 cursor-pointer"
            >
              {token}
            </button>
          ))}
        </div>
      </section>

      {/* Live Message Preview & Share Actions */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <MessageCircle className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            <span>Message Preview (Sample Data)</span>
          </h3>
        </div>

        <div
          data-testid="whatsapp-message-preview"
          className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 text-xs text-slate-800 whitespace-pre-line font-tamil leading-relaxed"
        >
          {renderedMessage}
        </div>

        {/* Honest Share / Attachment Disclosure */}
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex items-start gap-2 text-[11px] text-slate-600">
          <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {capabilities.webShareFilesSupported
              ? 'This device supports native file sharing. You can send the PDF via your system share sheet or open WhatsApp with the message above.'
              : 'WhatsApp web links open with the prepared text message only and cannot auto-attach a PDF from a browser. Use Download PDF below to attach the file manually.'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!whatsapp.enabled || isExportingPdf}
            data-testid="whatsapp-share-pdf-btn"
            onClick={() => onSharePdf(effectivePdfFormat, whatsapp.language, renderedMessage)}
            className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isExportingPdf ? 'Preparing PDF...' : 'Share PDF'}</span>
          </button>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="whatsapp-open-link"
            aria-disabled={!whatsapp.enabled}
            onClick={(e) => {
              if (!whatsapp.enabled) e.preventDefault();
            }}
            className={`h-9 px-3.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 ${
              !whatsapp.enabled ? 'opacity-45 pointer-events-none' : ''
            }`}
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open WhatsApp Message</span>
          </a>

          <button
            type="button"
            disabled={isExportingPdf}
            onClick={() => onDownloadPdf(effectivePdfFormat, whatsapp.language)}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download PDF Fallback</span>
          </button>
        </div>
      </section>
    </div>
  );
};
