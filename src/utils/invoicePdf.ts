import { jsPDF } from 'jspdf';
import {
  BusinessInvoiceConfig,
  InvoiceFormat,
  InvoiceLanguage,
  PreviewInvoiceData,
} from '../types/adminSettings';
import { calculateLineMetrics, formatCurrency } from './billing';

const LABELS = {
  en: {
    taxInvoice: 'TAX INVOICE',
    invoiceNo: 'Invoice No',
    date: 'Date',
    billTo: 'Bill To',
    item: 'Item',
    hsn: 'HSN',
    qty: 'Qty',
    rate: 'Rate',
    disc: 'Disc',
    tax: 'Tax',
    amount: 'Amount',
    subtotal: 'Subtotal',
    discount: 'Discount',
    cgst: 'CGST',
    sgst: 'SGST',
    gstTotal: 'Total GST',
    roundOff: 'Round Off',
    grandTotal: 'Grand Total',
    paymentMode: 'Payment Mode',
    status: 'Status',
    received: 'Amount Received',
    balance: 'Balance Due',
    terms: 'Terms & Conditions',
    warranty: 'Return / Warranty',
  },
  ta: {
    taxInvoice: 'வரி ரசீது (TAX INVOICE)',
    invoiceNo: 'ரசீது எண்',
    date: 'தேதி',
    billTo: 'வாடிக்கையாளர்',
    item: 'பொருள்',
    hsn: 'HSN',
    qty: 'அளவு',
    rate: 'விலை',
    disc: 'தள்ளுபடி',
    tax: 'வரி',
    amount: 'தொகை',
    subtotal: 'கூட்டுத்தொகை',
    discount: 'தள்ளுபடி',
    cgst: 'CGST',
    sgst: 'SGST',
    gstTotal: 'மொத்த GST',
    roundOff: 'ரவுண்ட் ஆஃப்',
    grandTotal: 'மொத்த தொகை',
    paymentMode: 'செலுத்தும் முறை',
    status: 'நிலை',
    received: 'பெற்ற தொகை',
    balance: 'பாக்கி தொகை',
    terms: 'விதிமுறைகள்',
    warranty: 'மாற்று / உத்தரவாதம்',
  },
} as const;

/**
 * Renders the invoice onto a high-DPI HTML Canvas using the browser's native
 * typography engine (supporting Noto Sans Tamil + Latin cleanly) and packages it
 * into a genuine millimeter-sized PDF Blob via jsPDF.
 */
export async function generateInvoicePdf(params: {
  config: BusinessInvoiceConfig;
  invoice: PreviewInvoiceData;
  format: InvoiceFormat;
  language: InvoiceLanguage;
}): Promise<{ blob: Blob; fileName: string }> {
  const { config, invoice, format, language } = params;
  const L = LABELS[language];

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if font promise rejects
    }
  }

  const isA4 = format === 'a4';
  const is58 = format === 'thermal58';
  const pageWidthMm = isA4 ? 210 : is58 ? 58 : 80;

  // High-DPI canvas scale for sharp text in PDF
  const pxPerMm = isA4 ? 6 : 9;
  const canvasWidth = Math.round(pageWidthMm * pxPerMm);
  const estimatedHeightMm = isA4
    ? 297
    : Math.max(135, 108 + invoice.items.length * (is58 ? 14 : 11));
  const canvasHeight = Math.round(estimatedHeightMm * pxPerMm);

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for PDF generation.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const tamilFont = config.pdf.enableTamilFont
    ? '"Noto Sans Tamil", "DM Sans", sans-serif'
    : '"DM Sans", sans-serif';
  const monoFont = '"JetBrains Mono", monospace';

  const pad = isA4 ? 68 : is58 ? 22 : 30;
  const rightX = canvasWidth - pad;
  let y = pad;

  const drawDivider = (dashed = false) => {
    ctx.save();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = isA4 ? 2 : 1.5;
    if (dashed) ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(rightX, y);
    ctx.stroke();
    ctx.restore();
    y += isA4 ? 24 : 18;
  };

  if (isA4) {
    const tpl = config.templates.a4;
    const shopName = language === 'ta' && tpl.shopNameTamil ? tpl.shopNameTamil : tpl.shopName;

    // Header Row
    let headerStartX = pad;
    if (tpl.showLogo && config.pdf.includeLogo && config.printer.showLogo) {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(pad, y, 76, 76);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 32px ${tamilFont}`;
      ctx.textAlign = 'center';
      ctx.fillText((tpl.logoText || 'KS').slice(0, 3), pad + 38, y + 49);
      ctx.textAlign = 'left';
      headerStartX = pad + 96;
    }

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 32px ${tamilFont}`;
    ctx.fillText(shopName, headerStartX, y + 30);

    ctx.fillStyle = '#475569';
    ctx.font = `400 18px ${tamilFont}`;
    ctx.fillText(tpl.fullAddress, headerStartX, y + 58, rightX - headerStartX - 240);
    ctx.fillText(
      `Ph: ${tpl.phone}${tpl.whatsappNumber ? ` · WA: ${tpl.whatsappNumber}` : ''}`,
      headerStartX,
      y + 84,
    );
    if (tpl.showGstin && tpl.gstin) {
      ctx.font = `600 17px ${monoFont}`;
      ctx.fillStyle = '#1E293B';
      ctx.fillText(`GSTIN: ${tpl.gstin}`, headerStartX, y + 110);
    }
    if (tpl.showRegistrationDetails && tpl.registrationDetails) {
      ctx.font = `400 15px ${tamilFont}`;
      ctx.fillStyle = '#64748B';
      ctx.fillText(tpl.registrationDetails, headerStartX, y + 134);
    }

    // Right side Invoice badge
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1D4ED8';
    ctx.font = `700 24px ${tamilFont}`;
    ctx.fillText(L.taxInvoice, rightX, y + 30);
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 19px ${monoFont}`;
    ctx.fillText(invoice.invoiceNumber, rightX, y + 60);
    ctx.fillStyle = '#475569';
    ctx.font = `400 17px ${monoFont}`;
    ctx.fillText(invoice.dateTime, rightX, y + 86);
    ctx.textAlign = 'left';

    y += 160;
    drawDivider(false);

    // Customer block
    ctx.fillStyle = '#64748B';
    ctx.font = `700 16px ${tamilFont}`;
    ctx.fillText(L.billTo.toUpperCase(), pad, y);
    y += 26;
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 22px ${tamilFont}`;
    ctx.fillText(invoice.customerName, pad, y);
    y += 26;
    ctx.fillStyle = '#475569';
    ctx.font = `400 17px ${tamilFont}`;
    if (invoice.customerPhone) {
      ctx.fillText(invoice.customerPhone, pad, y);
      y += 24;
    }
    if (invoice.customerAddress) {
      ctx.fillText(invoice.customerAddress, pad, y);
      y += 24;
    }
    if (invoice.customerGstin) {
      ctx.font = `600 16px ${monoFont}`;
      ctx.fillText(`GSTIN: ${invoice.customerGstin}`, pad, y);
      y += 24;
    }

    y += 14;
    // Table Header
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(pad, y, rightX - pad, 44);
    ctx.fillStyle = '#334155';
    ctx.font = `700 16px ${tamilFont}`;
    ctx.fillText(L.item, pad + 14, y + 28);
    if (tpl.showHsnSac) ctx.fillText(L.hsn, pad + 420, y + 28);
    ctx.textAlign = 'right';
    ctx.fillText(L.qty, pad + 560, y + 28);
    ctx.fillText(L.rate, pad + 710, y + 28);
    if (tpl.showDiscountColumn) ctx.fillText(L.disc, pad + 820, y + 28);
    ctx.fillText(L.tax, pad + 920, y + 28);
    ctx.fillText(L.amount, rightX - 14, y + 28);
    ctx.textAlign = 'left';
    y += 66;

    // Line items
    for (const item of invoice.items) {
      const m = calculateLineMetrics(item, invoice.taxEnabled);
      const itemLabel = language === 'ta' && item.tamilName ? item.tamilName : item.name;
      ctx.fillStyle = '#0F172A';
      ctx.font = `600 18px ${tamilFont}`;
      ctx.fillText(itemLabel, pad + 14, y, 390);
      ctx.fillStyle = '#475569';
      ctx.font = `400 16px ${monoFont}`;
      if (tpl.showHsnSac) ctx.fillText(item.hsnSac, pad + 420, y);
      ctx.textAlign = 'right';
      ctx.fillText(String(item.qty), pad + 560, y);
      ctx.fillText(formatCurrency(item.rate, false), pad + 710, y);
      if (tpl.showDiscountColumn) {
        ctx.fillText(item.discountPercent > 0 ? `${item.discountPercent}%` : '—', pad + 820, y);
      }
      ctx.fillText(invoice.taxEnabled ? `${item.taxRate}%` : '0%', pad + 920, y);
      ctx.fillStyle = '#0F172A';
      ctx.font = `700 18px ${monoFont}`;
      ctx.fillText(formatCurrency(m.lineTotal), rightX - 14, y);
      ctx.textAlign = 'left';
      y += 40;
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, y - 14);
      ctx.lineTo(rightX, y - 14);
      ctx.stroke();
    }

    y += 18;
    // Summary block on right + Payment summary on left
    const summaryLeftX = pad + 640;
    const summaryStartY = y;

    if (tpl.showPaymentSummary) {
      ctx.fillStyle = '#475569';
      ctx.font = `700 16px ${tamilFont}`;
      ctx.fillText(`${L.paymentMode}: ${invoice.paymentMode}`, pad, y + 6);
      ctx.fillText(`${L.status}: ${invoice.paymentStatus}`, pad, y + 34);
      ctx.fillText(`${L.received}: ${formatCurrency(invoice.amountReceived)}`, pad, y + 62);
      if (invoice.balanceDue > 0) {
        ctx.fillStyle = '#B45309';
        ctx.fillText(`${L.balance}: ${formatCurrency(invoice.balanceDue)}`, pad, y + 90);
      }
    }

    let sy = summaryStartY;
    const drawSummaryRow = (label: string, val: string, bold = false) => {
      ctx.fillStyle = bold ? '#0F172A' : '#475569';
      ctx.font = `${bold ? 700 : 500} ${bold ? 22 : 18}px ${tamilFont}`;
      ctx.fillText(label, summaryLeftX, sy);
      ctx.textAlign = 'right';
      ctx.font = `${bold ? 700 : 500} ${bold ? 22 : 18}px ${monoFont}`;
      ctx.fillText(val, rightX - 10, sy);
      ctx.textAlign = 'left';
      sy += bold ? 36 : 28;
    };

    drawSummaryRow(L.subtotal, formatCurrency(invoice.summary.subtotal));
    const totalDisc = invoice.summary.lineDiscountTotal + invoice.summary.billDiscountAmount;
    if (totalDisc > 0) {
      drawSummaryRow(L.discount, `-${formatCurrency(totalDisc)}`);
    }
    if (tpl.showTaxBreakup && config.pdf.showTaxBreakup && invoice.taxEnabled) {
      const halfTax = invoice.summary.taxTotal / 2;
      drawSummaryRow(L.cgst, formatCurrency(halfTax));
      drawSummaryRow(L.sgst, formatCurrency(halfTax));
    } else if (invoice.taxEnabled) {
      drawSummaryRow(L.gstTotal, formatCurrency(invoice.summary.taxTotal));
    }
    if (Math.abs(invoice.summary.roundOff) > 0.001) {
      drawSummaryRow(
        L.roundOff,
        `${invoice.summary.roundOff >= 0 ? '+' : ''}${invoice.summary.roundOff.toFixed(2)}`,
      );
    }
    sy += 8;
    drawSummaryRow(L.grandTotal, formatCurrency(invoice.summary.grandTotal), true);

    y = Math.max(y + 125, sy + 20);
    drawDivider(false);

    // Footer
    const thankYou = language === 'ta' && tpl.thankYouNoteTamil ? tpl.thankYouNoteTamil : tpl.thankYouNote;
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 18px ${tamilFont}`;
    ctx.fillText(thankYou, pad, y);
    y += 30;
    ctx.fillStyle = '#475569';
    ctx.font = `400 15px ${tamilFont}`;
    if (tpl.returnPolicyNote) {
      ctx.fillText(`${L.warranty}: ${tpl.returnPolicyNote}`, pad, y, rightX - pad - 220);
      y += 24;
    }
    if (tpl.termsAndConditions) {
      const termLines = tpl.termsAndConditions.split('\n').slice(0, 3);
      for (const line of termLines) {
        ctx.fillText(line, pad, y, rightX - pad - 220);
        y += 22;
      }
    }
    if (tpl.showSignature) {
      ctx.textAlign = 'right';
      ctx.strokeStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(rightX - 220, y + 26);
      ctx.lineTo(rightX, y + 26);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.font = `600 15px ${tamilFont}`;
      ctx.fillText(tpl.signatureLabel, rightX, y + 48);
      ctx.textAlign = 'left';
    }
  } else {
    // Thermal 80mm or 58mm PDF
    const tpl = is58 ? config.templates.thermal58 : config.templates.thermal80;
    const shopName = language === 'ta' && tpl.shopNameTamil ? tpl.shopNameTamil : tpl.shopName;
    const fsTitle = is58 ? 24 : 30;
    const fsBody = is58 ? 17 : 21;
    const fsSmall = is58 ? 15 : 18;
    const lineH = is58 ? 24 : 29;

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 ${fsTitle}px ${tamilFont}`;
    ctx.fillText(shopName, canvasWidth / 2, y + 14, canvasWidth - pad * 2);
    y += lineH + 12;

    ctx.fillStyle = '#334155';
    ctx.font = `400 ${fsSmall}px ${tamilFont}`;
    ctx.fillText(tpl.shortAddress, canvasWidth / 2, y, canvasWidth - pad * 2);
    y += lineH;
    ctx.fillText(`Ph: ${tpl.phone}`, canvasWidth / 2, y);
    y += lineH;
    if (tpl.showGstin && tpl.gstin) {
      ctx.font = `600 ${fsSmall}px ${monoFont}`;
      ctx.fillText(`GSTIN: ${tpl.gstin}`, canvasWidth / 2, y);
      y += lineH;
    }
    ctx.font = `400 ${fsSmall}px ${monoFont}`;
    ctx.fillText(invoice.dateTime, canvasWidth / 2, y);
    y += lineH;
    ctx.textAlign = 'left';

    drawDivider(true);

    ctx.font = `600 ${fsSmall}px ${monoFont}`;
    ctx.fillStyle = '#0F172A';
    ctx.fillText(`${L.invoiceNo}: ${invoice.invoiceNumber}`, pad, y);
    y += lineH;
    if (tpl.showCustomerInfo) {
      ctx.font = `500 ${fsSmall}px ${tamilFont}`;
      ctx.fillText(
        `${invoice.customerName}${invoice.customerPhone ? ` · ${invoice.customerPhone}` : ''}`,
        pad,
        y,
        rightX - pad,
      );
      y += lineH;
    }

    drawDivider(true);

    for (const item of invoice.items) {
      const m = calculateLineMetrics(item, invoice.taxEnabled);
      const itemLabel = language === 'ta' && item.tamilName ? item.tamilName : item.shortName;
      ctx.fillStyle = '#0F172A';
      ctx.font = `600 ${fsBody}px ${tamilFont}`;
      ctx.fillText(itemLabel, pad, y, rightX - pad);
      y += lineH;

      ctx.fillStyle = '#475569';
      ctx.font = `400 ${fsSmall}px ${monoFont}`;
      ctx.fillText(`${item.qty} x ${formatCurrency(item.rate, false)}`, pad, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0F172A';
      ctx.font = `700 ${fsBody}px ${monoFont}`;
      ctx.fillText(formatCurrency(m.lineTotal), rightX, y);
      ctx.textAlign = 'left';
      y += lineH + 4;
    }

    drawDivider(true);

    const drawThermalRow = (label: string, val: string, bold = false) => {
      ctx.fillStyle = bold ? '#0F172A' : '#334155';
      ctx.font = `${bold ? 700 : 500} ${bold ? fsTitle - 4 : fsSmall}px ${tamilFont}`;
      ctx.fillText(label, pad, y);
      ctx.textAlign = 'right';
      ctx.font = `${bold ? 700 : 500} ${bold ? fsTitle - 4 : fsSmall}px ${monoFont}`;
      ctx.fillText(val, rightX, y);
      ctx.textAlign = 'left';
      y += bold ? lineH + 8 : lineH;
    };

    drawThermalRow(L.subtotal, formatCurrency(invoice.summary.subtotal));
    const totalDisc = invoice.summary.lineDiscountTotal + invoice.summary.billDiscountAmount;
    if (tpl.showDiscountSummary && totalDisc > 0) {
      drawThermalRow(L.discount, `-${formatCurrency(totalDisc)}`);
    }
    if (tpl.showTaxSummary && invoice.taxEnabled) {
      drawThermalRow(L.gstTotal, formatCurrency(invoice.summary.taxTotal));
    }
    drawThermalRow(L.grandTotal, formatCurrency(invoice.summary.grandTotal), true);

    if (tpl.showPaymentDetails) {
      drawThermalRow(`${L.paymentMode}`, `${invoice.paymentMode} (${invoice.paymentStatus})`);
    }

    drawDivider(true);

    const thankYou = language === 'ta' && tpl.thankYouNoteTamil ? tpl.thankYouNoteTamil : tpl.thankYouNote;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F172A';
    ctx.font = `600 ${fsSmall}px ${tamilFont}`;
    ctx.fillText(thankYou, canvasWidth / 2, y, canvasWidth - pad * 2);
    y += lineH;
    if (tpl.showReturnNote && tpl.returnNote) {
      ctx.fillStyle = '#475569';
      ctx.font = `400 ${fsSmall - 2}px ${tamilFont}`;
      ctx.fillText(tpl.returnNote, canvasWidth / 2, y, canvasWidth - pad * 2);
      y += lineH;
    }
    ctx.textAlign = 'left';
  }

  const finalHeightMm = isA4 ? 297 : Math.max(120, Math.ceil((y + pad) / pxPerMm));
  const pdf = new jsPDF({
    orientation: isA4 && config.printer.orientation === 'landscape' ? 'landscape' : 'portrait',
    unit: 'mm',
    format: isA4 ? 'a4' : [pageWidthMm, finalHeightMm],
  });

  const dataUrl = canvas.toDataURL('image/png');
  const renderW = isA4 && config.printer.orientation === 'landscape' ? 297 : pageWidthMm;
  const renderH = isA4
    ? Math.min(297, (canvasHeight / canvasWidth) * renderW)
    : estimatedHeightMm;
  pdf.addImage(dataUrl, 'PNG', 0, 0, renderW, renderH);

  const blob = pdf.output('blob');
  const cleanPrefix = (config.pdf.fileNamePrefix || 'KS-Invoice').replace(/[^a-zA-Z0-9_-]/g, '');
  const formatTag = isA4 ? 'A4' : is58 ? '58mm' : '80mm';
  const fileName = `${cleanPrefix}-${invoice.invoiceNumber}-${formatTag}.pdf`;

  return { blob, fileName };
}

export function downloadPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Attempts native Web Share API file sharing ONLY when truly supported by the device/browser.
 * Never claims automatic WhatsApp attachment; falls back cleanly to PDF download.
 */
export async function shareOrDownloadInvoicePdf(params: {
  blob: Blob;
  fileName: string;
  title: string;
  text: string;
}): Promise<{ method: 'shared' | 'downloaded'; message: string }> {
  const { blob, fileName, title, text } = params;

  try {
    const file = new File([blob], fileName, { type: 'application/pdf' });
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({ title, text, files: [file] });
      return {
        method: 'shared',
        message: 'Opened native device share sheet with PDF file.',
      };
    }
  } catch (err) {
    // If user cancelled the share sheet, report cleanly without forced download
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        method: 'shared',
        message: 'Share sheet closed.',
      };
    }
  }

  downloadPdfBlob(blob, fileName);
  return {
    method: 'downloaded',
    message:
      'Direct PDF file sharing is not supported in this browser. PDF downloaded — attach it manually in WhatsApp or email.',
  };
}
