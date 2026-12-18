import React from 'react';
import {
  BusinessInvoiceConfig,
  InvoiceFormat,
  InvoiceLanguage,
  PreviewInvoiceData,
} from '../../types/adminSettings';
import { calculateLineMetrics, formatCurrency } from '../../utils/billing';

interface InvoiceDocumentPreviewProps {
  config: BusinessInvoiceConfig;
  invoice: PreviewInvoiceData;
  format: InvoiceFormat;
  language: InvoiceLanguage;
  documentVariant?: 'billing' | 'quotation';
  printableId?: string;
}

const A4_THEMES = {
  slate: {
    badgeBg: 'bg-slate-900',
    titleText: 'text-slate-900',
    tableHead: 'bg-slate-100 text-slate-700',
    border: 'border-slate-200',
  },
  blue: {
    badgeBg: 'bg-blue-700',
    titleText: 'text-blue-700',
    tableHead: 'bg-blue-50 text-blue-900',
    border: 'border-blue-200',
  },
  emerald: {
    badgeBg: 'bg-emerald-700',
    titleText: 'text-emerald-700',
    tableHead: 'bg-emerald-50 text-emerald-900',
    border: 'border-emerald-200',
  },
} as const;

const COPY = {
  en: {
    taxInvoice: 'TAX INVOICE',
    billTo: 'Bill To',
    invoiceNo: 'Invoice #',
    date: 'Date & Time',
    item: 'Item Description',
    hsn: 'HSN/SAC',
    qty: 'Qty',
    rate: 'Rate',
    disc: 'Disc',
    tax: 'Tax',
    amount: 'Amount',
    subtotal: 'Subtotal',
    discount: 'Total Discount',
    cgst: 'CGST',
    sgst: 'SGST',
    gst: 'GST Tax',
    roundOff: 'Round Off',
    grandTotal: 'Grand Total',
    paymentMode: 'Payment Mode',
    paymentStatus: 'Status',
    received: 'Amount Received',
    balance: 'Balance Due',
    terms: 'Terms & Conditions',
    returnPolicy: 'Return / Warranty Policy',
    customer: 'Customer',
  },
  ta: {
    taxInvoice: 'வரி ரசீது',
    billTo: 'வாடிக்கையாளர் விவரம்',
    invoiceNo: 'ரசீது எண்',
    date: 'தேதி / நேரம்',
    item: 'பொருள் விவரம்',
    hsn: 'HSN',
    qty: 'அளவு',
    rate: 'விலை',
    disc: 'தள்ளுபடி',
    tax: 'வரி',
    amount: 'தொகை',
    subtotal: 'கூட்டுத்தொகை',
    discount: 'மொத்த தள்ளுபடி',
    cgst: 'CGST',
    sgst: 'SGST',
    gst: 'GST வரி',
    roundOff: 'ரவுண்ட் ஆஃப்',
    grandTotal: 'மொத்த தொகை',
    paymentMode: 'செலுத்தும் முறை',
    paymentStatus: 'நிலை',
    received: 'பெற்ற தொகை',
    balance: 'பாக்கி தொகை',
    terms: 'விதிமுறைகள்',
    returnPolicy: 'மாற்று / உத்தரவாதம்',
    customer: 'வாடிக்கையாளர்',
  },
} as const;

const MiniQrSvg: React.FC<{ size?: number }> = ({ size = 56 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 25 25"
    aria-label="Invoice QR code preview"
    className="shrink-0 bg-white p-1 border border-slate-300 rounded"
  >
    <rect x="1" y="1" width="7" height="7" fill="none" stroke="#0F172A" strokeWidth="1.8" />
    <rect x="3" y="3" width="3" height="3" fill="#0F172A" />
    <rect x="17" y="1" width="7" height="7" fill="none" stroke="#0F172A" strokeWidth="1.8" />
    <rect x="19" y="3" width="3" height="3" fill="#0F172A" />
    <rect x="1" y="17" width="7" height="7" fill="none" stroke="#0F172A" strokeWidth="1.8" />
    <rect x="3" y="19" width="3" height="3" fill="#0F172A" />
    <rect x="10" y="2" width="2" height="2" fill="#0F172A" />
    <rect x="13" y="4" width="2" height="2" fill="#0F172A" />
    <rect x="10" y="7" width="3" height="2" fill="#0F172A" />
    <rect x="2" y="10" width="2" height="3" fill="#0F172A" />
    <rect x="6" y="11" width="3" height="2" fill="#0F172A" />
    <rect x="11" y="11" width="3" height="3" fill="#0F172A" />
    <rect x="16" y="10" width="2" height="4" fill="#0F172A" />
    <rect x="20" y="11" width="3" height="2" fill="#0F172A" />
    <rect x="10" y="16" width="2" height="3" fill="#0F172A" />
    <rect x="14" y="16" width="3" height="2" fill="#0F172A" />
    <rect x="19" y="15" width="4" height="2" fill="#0F172A" />
    <rect x="13" y="20" width="2" height="3" fill="#0F172A" />
    <rect x="17" y="19" width="2" height="4" fill="#0F172A" />
    <rect x="21" y="19" width="2" height="2" fill="#0F172A" />
  </svg>
);

export const InvoiceDocumentPreview: React.FC<InvoiceDocumentPreviewProps> = ({
  config,
  invoice,
  format,
  language,
  documentVariant = 'billing',
  printableId,
}) => {
  const t = COPY[language];
  const docMeta =
    documentVariant === 'quotation'
      ? config.printer.quotationDocMeta
      : config.printer.billingDocMeta;
  const fontScaleClass =
    config.printer.fontSize === 'small'
      ? 'text-[10.5px]'
      : config.printer.fontSize === 'large'
        ? 'text-[13px]'
        : 'text-[11.5px]';

  const a4PaddingClass =
    config.printer.margins === 'compact'
      ? 'p-3.5 sm:p-4'
      : config.printer.margins === 'wide'
        ? 'p-6 sm:p-8'
        : 'p-4 sm:p-6';

  const totalDiscount =
    invoice.summary.lineDiscountTotal + invoice.summary.billDiscountAmount;

  if (format === 'a4') {
    const tpl = config.templates.a4;
    const theme = A4_THEMES[tpl.colorTheme ?? 'slate'];
    const align = tpl.headerAlignment ?? 'left';
    const shopName =
      language === 'ta' && tpl.shopNameTamil.trim() ? tpl.shopNameTamil : tpl.shopName;
    const thankYou =
      docMeta?.footerText?.trim() ||
      (language === 'ta' && tpl.thankYouNoteTamil.trim()
        ? tpl.thankYouNoteTamil
        : tpl.thankYouNote);
    const showLogo = tpl.showLogo && config.printer.showLogo;
    const effectiveQrVisible = docMeta ? docMeta.showQrCode : tpl.showQrCode;
    const effectiveQrLabel = docMeta?.qrCodeLabel || tpl.qrCodeLabel;
    const effectiveDocTitle =
      docMeta?.headerTitle?.trim() ||
      (documentVariant === 'quotation' ? 'QUOTATION / ESTIMATE' : t.taxInvoice);

    return (
      <div
        id={printableId}
        data-testid="invoice-preview-a4"
        data-a4-theme={tpl.colorTheme ?? 'slate'}
        data-a4-align={align}
        data-doc-variant={documentVariant}
        className={`bg-white border ${theme.border} rounded-xl shadow-xs text-slate-900 w-full ${a4PaddingClass} ${fontScaleClass} ${
          language === 'ta' ? 'font-tamil' : ''
        }`}
      >
        {/* A4 Header */}
        {config.printer.showHeader && (
          <div
            className={`pb-3.5 border-b ${theme.border} ${
              align === 'center'
                ? 'flex flex-col items-center text-center gap-2'
                : align === 'right'
                  ? 'flex flex-row-reverse flex-wrap items-start justify-between gap-3 text-right'
                  : 'flex flex-wrap items-start justify-between gap-3'
            }`}
          >
            <div
              className={`flex items-start gap-3 min-w-0 ${
                align === 'center'
                  ? 'flex-col items-center'
                  : align === 'right'
                    ? 'flex-row-reverse flex-1'
                    : 'flex-1'
              }`}
            >
              {showLogo && (
                <div
                  className={`w-11 h-11 rounded-lg ${theme.badgeBg} text-white flex items-center justify-center font-bold text-sm tracking-tight shrink-0 overflow-hidden`}
                >
                  {tpl.logoDataUrl ? (
                    <img
                      src={tpl.logoDataUrl}
                      alt={shopName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{(tpl.logoText || 'KS').slice(0, 3)}</span>
                  )}
                </div>
              )}
              <div className="min-w-0">
                <h3 className="text-base font-extrabold tracking-tight text-slate-900 leading-tight">
                  {shopName}
                </h3>
                {docMeta?.headerSubtext && (
                  <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                    {docMeta.headerSubtext}
                  </p>
                )}
                <p className="text-slate-600 mt-0.5 leading-snug">{tpl.fullAddress}</p>
                <div
                  className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600 mt-1 ${
                    align === 'center'
                      ? 'justify-center'
                      : align === 'right'
                        ? 'justify-end'
                        : ''
                  }`}
                >
                  <span>Ph: {tpl.phone}</span>
                  {tpl.whatsappNumber && <span>WhatsApp: {tpl.whatsappNumber}</span>}
                </div>
                <div
                  className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 ${
                    align === 'center'
                      ? 'justify-center'
                      : align === 'right'
                        ? 'justify-end'
                        : ''
                  }`}
                >
                  {tpl.showGstin && tpl.gstin && (
                    <span className="font-mono font-semibold text-slate-800">
                      GSTIN: {tpl.gstin}
                    </span>
                  )}
                  {tpl.showRegistrationDetails && tpl.registrationDetails && (
                    <span className="text-slate-500">{tpl.registrationDetails}</span>
                  )}
                </div>
              </div>
            </div>

            <div
              className={
                align === 'center'
                  ? 'text-center'
                  : align === 'right'
                    ? 'text-left shrink-0'
                    : 'text-left sm:text-right shrink-0'
              }
            >
              <div className={`text-xs font-extrabold uppercase tracking-wider ${theme.titleText}`}>
                {effectiveDocTitle}
              </div>
              <div className="font-mono font-bold text-sm text-slate-900 mt-0.5">
                {invoice.invoiceNumber}
              </div>
              <div className="font-mono text-[10.5px] text-slate-500 mt-0.5">
                {invoice.dateTime}
              </div>
            </div>
          </div>
        )}

        {/* Customer Info */}
        <div className="py-3 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t.billTo}
            </div>
            <div className="font-bold text-slate-900 mt-0.5">{invoice.customerName}</div>
            {invoice.customerPhone && (
              <div className="text-slate-600 font-mono text-[11px]">{invoice.customerPhone}</div>
            )}
            {invoice.customerAddress && (
              <div className="text-slate-600 leading-snug">{invoice.customerAddress}</div>
            )}
            {invoice.customerGstin && (
              <div className="font-mono text-[10.5px] text-slate-700 mt-0.5">
                GSTIN: {invoice.customerGstin}
              </div>
            )}
          </div>

          <div className="text-left sm:text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t.paymentStatus}
            </div>
            <span
              className={`inline-block mt-1 px-2 py-0.5 rounded font-semibold text-[10.5px] ${
                invoice.paymentStatus === 'Paid'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {invoice.paymentStatus} · {invoice.paymentMode}
            </span>
          </div>
        </div>

        {/* A4 Items Table */}
        <div className="overflow-x-auto my-3">
          <table className="w-full border-collapse">
            <thead>
              <tr className={`${theme.tableHead} border-y ${theme.border} text-[10px] font-bold uppercase tracking-wide`}>
                <th className="py-1.5 px-2 text-left">{t.item}</th>
                {tpl.showHsnSac && <th className="py-1.5 px-1.5 text-left">{t.hsn}</th>}
                <th className="py-1.5 px-1.5 text-right">{t.qty}</th>
                <th className="py-1.5 px-1.5 text-right">{t.rate}</th>
                {tpl.showDiscountColumn && <th className="py-1.5 px-1.5 text-right">{t.disc}</th>}
                <th className="py-1.5 px-1.5 text-right">{t.tax}</th>
                <th className="py-1.5 px-2 text-right">{t.amount}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoice.items.map((item) => {
                const m = calculateLineMetrics(item, invoice.taxEnabled);
                const label = language === 'ta' && item.tamilName ? item.tamilName : item.name;
                return (
                  <tr key={`${item.productId}-${item.rate}`}>
                    <td className="py-2 px-2 font-medium text-slate-900">{label}</td>
                    {tpl.showHsnSac && (
                      <td className="py-2 px-1.5 font-mono text-slate-500">{item.hsnSac}</td>
                    )}
                    <td className="py-2 px-1.5 text-right font-mono tabular-nums">{item.qty}</td>
                    <td className="py-2 px-1.5 text-right font-mono tabular-nums">
                      {formatCurrency(item.rate, false)}
                    </td>
                    {tpl.showDiscountColumn && (
                      <td className="py-2 px-1.5 text-right font-mono tabular-nums text-emerald-700">
                        {item.discountPercent > 0 ? `${item.discountPercent}%` : '—'}
                      </td>
                    )}
                    <td className="py-2 px-1.5 text-right font-mono tabular-nums text-slate-600">
                      {invoice.taxEnabled ? `${item.taxRate}%` : '0%'}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(m.lineTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Totals & Payment Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
          <div className="space-y-1 text-slate-600">
            {tpl.showPaymentSummary && (
              <>
                <div className="flex justify-between sm:justify-start sm:gap-2">
                  <span className="text-slate-500">{t.paymentMode}:</span>
                  <span className="font-semibold text-slate-800">{invoice.paymentMode}</span>
                </div>
                <div className="flex justify-between sm:justify-start sm:gap-2">
                  <span className="text-slate-500">{t.received}:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                    {formatCurrency(invoice.amountReceived)}
                  </span>
                </div>
                {invoice.balanceDue > 0 && (
                  <div className="flex justify-between sm:justify-start sm:gap-2 text-amber-800 font-semibold">
                    <span>{t.balance}:</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(invoice.balanceDue)}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-slate-600">
              <span>{t.subtotal}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(invoice.summary.subtotal)}
              </span>
            </div>
            {totalDiscount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{t.discount}</span>
                <span className="font-mono tabular-nums">−{formatCurrency(totalDiscount)}</span>
              </div>
            )}
            {invoice.taxEnabled && tpl.showTaxBreakup ? (
              <>
                <div className="flex justify-between text-slate-600">
                  <span>{t.cgst}</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(invoice.summary.taxTotal / 2)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t.sgst}</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(invoice.summary.taxTotal / 2)}
                  </span>
                </div>
              </>
            ) : (
              invoice.taxEnabled && (
                <div className="flex justify-between text-slate-600">
                  <span>{t.gst}</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(invoice.summary.taxTotal)}
                  </span>
                </div>
              )
            )}
            {Math.abs(invoice.summary.roundOff) > 0.001 && (
              <div className="flex justify-between text-slate-500">
                <span>{t.roundOff}</span>
                <span className="font-mono tabular-nums">
                  {invoice.summary.roundOff >= 0 ? '+' : ''}
                  {invoice.summary.roundOff.toFixed(2)}
                </span>
              </div>
            )}
            <div className="flex justify-between pt-1.5 border-t border-slate-300 text-sm font-extrabold text-slate-900">
              <span>{t.grandTotal}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(invoice.summary.grandTotal)}
              </span>
            </div>
          </div>
        </div>

        {/* A4 Footer */}
        {config.printer.showFooter && (
          <div className="mt-4 pt-3 border-t border-dashed border-slate-300 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="font-semibold text-slate-800">{thankYou}</div>
              {tpl.returnPolicyNote && (
                <div className="text-[10.5px] text-slate-600">
                  <strong className="text-slate-700">{t.returnPolicy}:</strong>{' '}
                  {tpl.returnPolicyNote}
                </div>
              )}
              {tpl.termsAndConditions && (
                <div className="text-[10px] text-slate-500 whitespace-pre-line leading-snug">
                  <strong className="text-slate-600">{t.terms}:</strong>
                  {'\n'}
                  {tpl.termsAndConditions}
                </div>
              )}
            </div>

            <div className="flex items-end gap-4 shrink-0">
              {effectiveQrVisible && (
                <div className="flex flex-col items-center text-center">
                  <MiniQrSvg size={54} />
                  <span className="text-[9.5px] text-slate-500 mt-1 max-w-[90px] leading-tight">
                    {effectiveQrLabel}
                  </span>
                </div>
              )}
              {tpl.showSignature && (
                <div className="text-center min-w-[110px]">
                  <div className="h-8 border-b border-slate-400" />
                  <div className="text-[10px] font-semibold text-slate-600 mt-1">
                    {tpl.signatureLabel}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Thermal 80mm or Thermal 58mm
  const is58 = format === 'thermal58';
  const tpl = is58 ? config.templates.thermal58 : config.templates.thermal80;
  const shopName =
    language === 'ta' && tpl.shopNameTamil.trim() ? tpl.shopNameTamil : tpl.shopName;
  const thankYou =
    docMeta?.footerText?.trim() ||
    (language === 'ta' && tpl.thankYouNoteTamil.trim()
      ? tpl.thankYouNoteTamil
      : tpl.thankYouNote);
  const thermalTitle =
    documentVariant === 'quotation'
      ? docMeta?.headerTitle?.trim() || 'QUOTATION'
      : tpl.receiptTitle?.trim() || docMeta?.headerTitle?.trim() || '';
  const thermalQrVisible = docMeta ? docMeta.showQrCode : tpl.showQrCode;
  const thermalQrLabel = docMeta?.qrCodeLabel || tpl.qrCodeLabel;
  const showLogo = tpl.showLogo && config.printer.showLogo;

  return (
    <div className="flex justify-center">
      <div
        id={printableId}
        data-testid={is58 ? 'invoice-preview-thermal58' : 'invoice-preview-thermal80'}
        className={`bg-white border border-slate-300 rounded-lg shadow-xs text-slate-900 w-full ${
          is58 ? 'max-w-[244px] p-2.5 text-[10.5px]' : 'max-w-[324px] p-3.5 text-[11.5px]'
        } ${language === 'ta' ? 'font-tamil' : ''}`}
      >
        {/* Thermal Header */}
        {config.printer.showHeader && (
          <div className="text-center pb-2 border-b border-dashed border-slate-400 space-y-0.5">
            {showLogo && (
              <div className="mx-auto mb-1 w-8 h-8 rounded bg-slate-900 text-white font-bold text-xs flex items-center justify-center">
                {(config.templates.a4.logoText || 'KS').slice(0, 3)}
              </div>
            )}
            <div className={`font-extrabold tracking-tight text-slate-900 ${is58 ? 'text-xs' : 'text-sm'}`}>
              {shopName}
            </div>
            {thermalTitle && (
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-800">
                {thermalTitle}
              </div>
            )}
            <div className="text-slate-600 leading-tight">{tpl.shortAddress}</div>
            <div className="font-mono text-slate-600">Ph: {tpl.phone}</div>
            {tpl.showGstin && tpl.gstin && (
              <div className="font-mono text-[10px] font-semibold text-slate-800">
                GSTIN: {tpl.gstin}
              </div>
            )}
            <div className="font-mono text-[10px] text-slate-500">{invoice.dateTime}</div>
          </div>
        )}

        {/* Invoice & Customer Meta */}
        <div className="py-2 border-b border-dashed border-slate-400 space-y-0.5">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t.invoiceNo}</span>
            <span className="font-mono font-bold text-slate-900">{invoice.invoiceNumber}</span>
          </div>
          {tpl.showCustomerInfo && (
            <>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t.customer}</span>
                <span className="font-semibold text-slate-900 text-right truncate">
                  {invoice.customerName}
                </span>
              </div>
              {invoice.customerPhone && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Ph</span>
                  <span className="font-mono text-slate-700">{invoice.customerPhone}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Thermal Items List */}
        <div className="py-2 border-b border-dashed border-slate-400 space-y-1.5">
          <div className="flex justify-between text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200 pb-1">
            <span>{t.item}</span>
            <span>{t.amount}</span>
          </div>
          {invoice.items.map((item) => {
            const m = calculateLineMetrics(item, invoice.taxEnabled);
            const label = language === 'ta' && item.tamilName ? item.tamilName : item.shortName;
            return (
              <div key={`${item.productId}-${item.rate}`} className="leading-tight">
                <div className="font-semibold text-slate-900">{label}</div>
                <div className="flex justify-between items-baseline font-mono tabular-nums text-slate-600 mt-0.5">
                  <span>
                    {item.qty} × {formatCurrency(item.rate, false)}
                    {item.discountPercent > 0 ? ` (-${item.discountPercent}%)` : ''}
                  </span>
                  <span className="font-bold text-slate-900">
                    {formatCurrency(m.lineTotal)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Thermal Totals */}
        <div className="py-2 border-b border-dashed border-slate-400 space-y-1">
          <div className="flex justify-between text-slate-600">
            <span>{t.subtotal}</span>
            <span className="font-mono tabular-nums">
              {formatCurrency(invoice.summary.subtotal)}
            </span>
          </div>
          {tpl.showDiscountSummary && totalDiscount > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>{t.discount}</span>
              <span className="font-mono tabular-nums">−{formatCurrency(totalDiscount)}</span>
            </div>
          )}
          {tpl.showTaxSummary && invoice.taxEnabled && (
            <div className="flex justify-between text-slate-600">
              <span>{t.gst}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(invoice.summary.taxTotal)}
              </span>
            </div>
          )}
          <div className="flex justify-between pt-1 border-t border-slate-300 font-extrabold text-slate-900 text-xs sm:text-sm">
            <span>{t.grandTotal}</span>
            <span className="font-mono tabular-nums">
              {formatCurrency(invoice.summary.grandTotal)}
            </span>
          </div>
          {tpl.showPaymentDetails && (
            <div className="pt-1 space-y-0.5 text-[10px] text-slate-600">
              <div className="flex justify-between">
                <span>{t.paymentMode}</span>
                <span className="font-semibold text-slate-800">
                  {invoice.paymentMode} ({invoice.paymentStatus})
                </span>
              </div>
              {invoice.balanceDue > 0 && (
                <div className="flex justify-between text-amber-800 font-semibold">
                  <span>{t.balance}</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(invoice.balanceDue)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Thermal Footer */}
        {config.printer.showFooter && (
          <div className="pt-2.5 text-center space-y-1.5">
            <div className="font-semibold text-slate-800">{thankYou}</div>
            {tpl.showReturnNote && tpl.returnNote && (
              <div className="text-[10px] text-slate-500">{tpl.returnNote}</div>
            )}
            {thermalQrVisible && (
              <div className="flex flex-col items-center pt-1">
                <MiniQrSvg size={is58 ? 46 : 54} />
                <span className="text-[9.5px] text-slate-500 mt-1">{thermalQrLabel}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
