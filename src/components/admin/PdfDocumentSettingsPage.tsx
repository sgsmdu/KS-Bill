import React from 'react';
import { Download, Eye, FileCheck2, Info, Share2 } from 'lucide-react';
import {
  BusinessInvoiceConfig,
  DetectedDeviceCapabilities,
  InvoiceFormat,
  InvoiceLanguage,
  SharePdfStyle,
} from '../../types/adminSettings';

interface PdfDocumentSettingsPageProps {
  config: BusinessInvoiceConfig;
  capabilities: DetectedDeviceCapabilities;
  previewLanguage: InvoiceLanguage;
  onUpdateConfig: (updater: (prev: BusinessInvoiceConfig) => BusinessInvoiceConfig) => void;
  onPreviewFormatChange: (format: InvoiceFormat) => void;
  onOpenPreviewModal: () => void;
  onDownloadPdf: (format: InvoiceFormat, language: InvoiceLanguage) => void;
  onSharePdf: (format: InvoiceFormat, language: InvoiceLanguage, message: string) => void;
  isExportingPdf: boolean;
}

export const PdfDocumentSettingsPage: React.FC<PdfDocumentSettingsPageProps> = ({
  config,
  capabilities,
  previewLanguage,
  onUpdateConfig,
  onPreviewFormatChange,
  onOpenPreviewModal,
  onDownloadPdf,
  onSharePdf,
  isExportingPdf,
}) => {
  const { pdf } = config;

  const updatePdf = <K extends keyof typeof pdf>(key: K, value: (typeof pdf)[K]) => {
    onUpdateConfig((prev) => ({
      ...prev,
      pdf: { ...prev.pdf, [key]: value },
    }));
  };

  const targetFormat: InvoiceFormat =
    pdf.customerPdfStyle === 'a4'
      ? 'a4'
      : config.defaultFormat === 'thermal58'
        ? 'thermal58'
        : 'thermal80';

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">PDF &amp; Document Output</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Generate downloadable A4 or compact thermal-style invoice PDFs using your active
            business template and exact bill calculations.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="pdf-style-select"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Default Customer PDF Format
            </label>
            <select
              id="pdf-style-select"
              data-testid="pdf-style-select"
              value={pdf.customerPdfStyle}
              onChange={(e) => {
                const style = e.target.value as SharePdfStyle;
                onUpdateConfig((prev) => ({
                  ...prev,
                  customerShareFormat: style,
                  pdf: { ...prev.pdf, customerPdfStyle: style },
                  whatsapp: { ...prev.whatsapp, pdfStyle: style },
                }));
                onPreviewFormatChange(style === 'a4' ? 'a4' : 'thermal80');
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="a4">A4 Invoice PDF (210 × 297 mm)</option>
              <option value="thermal">Compact Thermal Receipt PDF</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="pdf-prefix-input"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              PDF File Name Prefix
            </label>
            <input
              id="pdf-prefix-input"
              type="text"
              value={pdf.fileNamePrefix}
              onChange={(e) => updatePdf('fileNamePrefix', e.target.value)}
              placeholder="KS-Invoice"
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {(
            [
              { key: 'includeLogo', label: 'Include business logo in PDF' },
              { key: 'enableTamilFont', label: 'Enable Tamil font support (Noto Sans Tamil)' },
              { key: 'showTaxBreakup', label: 'Include CGST / SGST tax breakup' },
              { key: 'autoPreviewBeforeShare', label: 'Preview invoice before sharing PDF' },
            ] as const
          ).map((opt) => (
            <label
              key={opt.key}
              className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={pdf[opt.key]}
                onChange={(e) => updatePdf(opt.key, e.target.checked)}
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <FileCheck2 className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Generate, Preview &amp; Share Sample PDF
          </h3>
        </div>

        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex items-start gap-2 text-[11px] text-slate-600">
          <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Sample PDFs use isolated sample invoice data so your live billing totals, invoice
            sequence, and recent bills are never modified.{' '}
            {capabilities.webShareFilesSupported
              ? 'Native Share Sheet is supported on this browser.'
              : 'On desktop browsers without Web Share file support, Share PDF downloads the PDF directly.'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="pdf-preview-btn"
            onClick={onOpenPreviewModal}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preview Before Sharing</span>
          </button>

          <button
            type="button"
            disabled={isExportingPdf}
            data-testid="pdf-download-btn"
            onClick={() => onDownloadPdf(targetFormat, previewLanguage)}
            className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isExportingPdf ? 'Generating...' : 'Download PDF'}</span>
          </button>

          <button
            type="button"
            disabled={isExportingPdf}
            data-testid="pdf-share-btn"
            onClick={() =>
              onSharePdf(
                targetFormat,
                previewLanguage,
                `Invoice PDF from ${config.businessName}`,
              )
            }
            className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Share PDF</span>
          </button>
        </div>
      </section>
    </div>
  );
};
