import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  PlusCircle,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import {
  BusinessInvoiceConfig,
  InvoiceFormat,
} from '../types/adminSettings';
import { CompletedBill } from '../types/billing';
import {
  buildWhatsAppShareUrl,
  mapCompletedBillToPreviewData,
  renderWhatsAppMessage,
} from '../utils/adminSettings';
import {
  downloadPdfBlob,
  generateInvoicePdf,
  shareOrDownloadInvoicePdf,
} from '../utils/invoicePdf';
import { InvoiceDocumentPreview } from './admin/InvoiceDocumentPreview';

interface ReceiptModalProps {
  bill: CompletedBill | null;
  businessConfig: BusinessInvoiceConfig;
  onClose: () => void;
  onStartNewBill: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  bill,
  businessConfig,
  onClose,
  onStartNewBill,
}) => {
  const [selectedFormat, setSelectedFormat] = useState<InvoiceFormat>(
    businessConfig.defaultFormat,
  );
  const [isExporting, setIsExporting] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  useEffect(() => {
    if (bill) {
      setSelectedFormat(businessConfig.defaultFormat);
      setShareStatus(null);
    }
  }, [bill, businessConfig.defaultFormat]);

  const invoiceData = useMemo(
    () => (bill ? mapCompletedBillToPreviewData(bill) : null),
    [bill],
  );

  if (!bill || !invoiceData) return null;

  const language = businessConfig.defaultLanguage;
  const whatsappMessage = renderWhatsAppMessage(
    businessConfig.whatsapp.messageTemplate,
    invoiceData,
    businessConfig.businessName,
  );
  const whatsappUrl = buildWhatsAppShareUrl(invoiceData.customerPhone, whatsappMessage);

  const customerPdfFormat: InvoiceFormat =
    businessConfig.customerShareFormat === 'a4'
      ? 'a4'
      : selectedFormat === 'thermal58'
        ? 'thermal58'
        : 'thermal80';

  const handleDownloadPdf = async () => {
    setIsExporting(true);
    try {
      const { blob, fileName } = await generateInvoicePdf({
        config: businessConfig,
        invoice: invoiceData,
        format: selectedFormat,
        language,
      });
      downloadPdfBlob(blob, fileName);
      setShareStatus(`Downloaded ${fileName}`);
    } catch {
      setShareStatus('Could not generate PDF in this browser. Use Print Receipt instead.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSharePdf = async () => {
    setIsExporting(true);
    try {
      const { blob, fileName } = await generateInvoicePdf({
        config: businessConfig,
        invoice: invoiceData,
        format: customerPdfFormat,
        language: businessConfig.whatsapp.language,
      });
      const result = await shareOrDownloadInvoicePdf({
        blob,
        fileName,
        title: `${businessConfig.businessName} — ${bill.invoiceNumber}`,
        text: whatsappMessage,
      });
      setShareStatus(result.message);
    } catch {
      setShareStatus('Unable to share PDF directly. Use Download PDF instead.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div
        className={`bg-white border border-slate-200 rounded-2xl w-full shadow-xl overflow-hidden flex flex-col max-h-[92vh] ${
          selectedFormat === 'a4' ? 'max-w-2xl' : 'max-w-lg'
        }`}
      >
        {/* Top confirmation banner */}
        <div className="px-4 sm:px-5 py-3 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-emerald-900 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <h2 id="receipt-modal-title" className="text-xs sm:text-sm font-bold truncate">
              Bill Completed · {bill.invoiceNumber}
              {bill.reissuedFromInvoiceNumber
                ? ` · Reissued from #${bill.reissuedFromInvoiceNumber}`
                : ''}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Read-only preview format switcher (editing stays exclusively in Admin Panel) */}
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-emerald-100/80 border border-emerald-200">
              {(
                [
                  { id: 'a4', label: 'A4' },
                  { id: 'thermal80', label: '80mm' },
                  { id: 'thermal58', label: '58mm' },
                ] as { id: InvoiceFormat; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedFormat(f.id)}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-semibold cursor-pointer ${
                    selectedFormat === f.id
                      ? 'bg-white text-emerald-900 shadow-xs'
                      : 'text-emerald-800/80 hover:text-emerald-950'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice receipt"
              className="w-7 h-7 rounded-lg hover:bg-emerald-100 flex items-center justify-center text-emerald-800 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Preview (uses saved Admin Panel template) */}
        <div className="p-4 sm:p-5 bg-slate-100/80 overflow-y-auto ks-scroll-y flex-1 space-y-2.5">
          <InvoiceDocumentPreview
            config={businessConfig}
            invoice={invoiceData}
            format={selectedFormat}
            language={language}
            printableId="ks-printable-receipt"
          />

          {bill.note && (
            <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
              <strong>Bill Note:</strong> {bill.note}
            </div>
          )}

          {shareStatus && (
            <div
              role="status"
              className="rounded-lg bg-slate-900 text-white px-3 py-2 text-[11px] font-medium"
            >
              {shareStatus}
            </div>
          )}
        </div>

        {/* Footer Actions: Print, Download PDF, Optional WhatsApp, New Bill */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print</span>
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={handleDownloadPdf}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>PDF</span>
            </button>

            {businessConfig.whatsapp.enabled && (
              <>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleSharePdf}
                  className="h-9 px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-45 text-xs font-semibold text-blue-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Share</span>
                </button>

                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-900 inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>WhatsApp</span>
                </a>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onStartNewBill}
            className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            <span>New Bill</span>
          </button>
        </div>
      </div>
    </div>
  );
};
