import { PricingCalcMode, OcrProviderType } from '../types/adminSettings';
import {
  ManagedProduct,
  OcrInvoiceDraft,
  OcrLineItem,
  OcrValidationWarning,
  PurchaseBill,
  PurchaseBillLine,
} from '../types/inventory';
import { roundMoney } from './inventoryLogic';
import { generateUuid } from './money';
import {
  PurchaseBillDraftInput,
  calcPricingFromPercent,
  calcPricingFromSalePrice,
  findDuplicateVendorBill,
  recalculatePurchaseLine,
} from './purchaseBillLogic';

import { getFirebaseIdToken } from '../lib/firebaseClient';

export interface OcrQuotaSummary {
  pagesUsedToday: number;
  dailyLimit: number;
  remainingPages: number;
  resetAt?: string;
}

export class ApiQuotaOrAuthError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly retryAfterSeconds?: number;
  readonly remaining?: number;
  readonly dailyLimit?: number;

  constructor(
    message: string,
    info: {
      status: number;
      code?: string;
      retryAfterSeconds?: number;
      remaining?: number;
      dailyLimit?: number;
    },
  ) {
    super(message);
    this.name = 'ApiQuotaOrAuthError';
    this.status = info.status;
    this.code = info.code;
    this.retryAfterSeconds = info.retryAfterSeconds;
    this.remaining = info.remaining;
    this.dailyLimit = info.dailyLimit;
  }
}

export interface OcrImagePage {
  id: string;
  name: string;
  mimeType: string;
  base64Data: string;
  dataUrl: string;
  sizeBytes: number;
}

export interface OcrExtractOptions {
  signal?: AbortSignal;
  onProgress?: (percent: number, stage: string) => void;
  onQuotaInfo?: (quota: OcrQuotaSummary) => void;
  existingProducts?: ManagedProduct[];
  method?: 'camera' | 'upload';
  businessId?: string;
  getIdToken?: () => Promise<string | null>;
}

export interface OcrProvider {
  readonly id: OcrProviderType;
  readonly label: string;
  readonly isOffline: boolean;
  extract(pages: OcrImagePage[], options?: OcrExtractOptions): Promise<OcrInvoiceDraft>;
}

export interface RawGeminiOcrItem {
  name: string;
  nameConfidence?: number;
  barcode?: string;
  hsnCode?: string;
  qty: number;
  qtyConfidence?: number;
  unit?: string;
  rate: number;
  rateConfidence?: number;
  discount?: number;
  discountType?: string;
  gstRate: number;
  gstRateConfidence?: number;
  lineTotal: number;
  lineTotalConfidence?: number;
}

export interface RawGeminiOcrPayload {
  vendorName?: string;
  vendorNameConfidence?: number;
  vendorGstin?: string;
  vendorGstinConfidence?: number;
  vendorPhone?: string;
  billNumber?: string;
  billNumberConfidence?: number;
  billDate?: string;
  billDateConfidence?: number;
  otherCharges?: number;
  taxTotal?: number;
  grandTotal?: number;
  grandTotalConfidence?: number;
  items?: RawGeminiOcrItem[];
}

const LOW_CONFIDENCE_THRESHOLD = 0.75;

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0B80-\u0BFF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSimilarity(a: string, b: string): number {
  const ta = new Set(normalizeForMatch(a).split(' ').filter((t) => t.length >= 2));
  const tb = new Set(normalizeForMatch(b).split(' ').filter((t) => t.length >= 2));
  if (ta.size === 0 || tb.size === 0) return 0;
  let overlap = 0;
  for (const tok of ta) {
    if (tb.has(tok)) overlap += 1;
  }
  return overlap / Math.max(ta.size, tb.size);
}

/**
 * Matches an extracted OCR item to existing catalog products using barcode first, then fuzzy name/alias similarity.
 * Never fabricates a barcode when not printed on the invoice.
 */
export function matchOcrItemToProduct(
  extractedName: string,
  extractedBarcode: string | undefined,
  products: ManagedProduct[],
): {
  matchedProduct?: ManagedProduct;
  matchAction: OcrLineItem['matchAction'];
  score: number;
} {
  const cleanBarcode = (extractedBarcode || '').trim().toLowerCase();
  if (cleanBarcode) {
    const byBarcode = products.find(
      (p) => p.barcode && p.barcode.trim().toLowerCase() === cleanBarcode,
    );
    if (byBarcode) {
      return { matchedProduct: byBarcode, matchAction: 'matched', score: 1 };
    }
  }

  let best: ManagedProduct | undefined;
  let bestScore = 0;
  for (const p of products) {
    const nameScore = tokenSimilarity(extractedName, `${p.name} ${p.shortName} ${p.brand || ''}`);
    const aliasScore = (p.aliases || []).reduce(
      (max, alias) => Math.max(max, tokenSimilarity(extractedName, alias)),
      0,
    );
    const score = Math.max(nameScore, aliasScore);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }

  if (best && bestScore >= 0.5) {
    return { matchedProduct: best, matchAction: 'matched', score: bestScore };
  }
  return { matchedProduct: undefined, matchAction: 'create_new', score: bestScore };
}

/**
 * Normalizes a structured JSON payload (from Gemini server endpoint) into an OcrInvoiceDraft.
 */
export function mapGeminiPayloadToOcrDraft(
  payload: RawGeminiOcrPayload,
  products: ManagedProduct[],
  meta: {
    method: 'camera' | 'upload';
    sourceLabel: string;
    attachmentDataUrl?: string;
  },
): OcrInvoiceDraft {
  const lowHeader: OcrInvoiceDraft['lowConfidenceHeaderFields'] = [];
  if (
    !payload.vendorName?.trim() ||
    (payload.vendorNameConfidence !== undefined &&
      payload.vendorNameConfidence < LOW_CONFIDENCE_THRESHOLD)
  ) {
    lowHeader.push('vendorName');
  }
  if (
    !payload.billNumber?.trim() ||
    (payload.billNumberConfidence !== undefined &&
      payload.billNumberConfidence < LOW_CONFIDENCE_THRESHOLD)
  ) {
    lowHeader.push('invoiceNumber');
  }
  if (
    !payload.billDate?.trim() ||
    (payload.billDateConfidence !== undefined &&
      payload.billDateConfidence < LOW_CONFIDENCE_THRESHOLD)
  ) {
    lowHeader.push('invoiceDate');
  }
  if (
    payload.grandTotalConfidence !== undefined &&
    payload.grandTotalConfidence < LOW_CONFIDENCE_THRESHOLD
  ) {
    lowHeader.push('declaredInvoiceTotal');
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items: OcrLineItem[] = rawItems.map((raw) => {
    const lowFields: OcrLineItem['lowConfidenceFields'] = [];
    if ((raw.nameConfidence ?? 1) < LOW_CONFIDENCE_THRESHOLD) lowFields.push('name');
    if ((raw.qtyConfidence ?? 1) < LOW_CONFIDENCE_THRESHOLD) lowFields.push('quantity');
    if ((raw.rateConfidence ?? 1) < LOW_CONFIDENCE_THRESHOLD) lowFields.push('purchasePrice');
    if ((raw.gstRateConfidence ?? 1) < LOW_CONFIDENCE_THRESHOLD) lowFields.push('gstRate');
    if ((raw.lineTotalConfidence ?? 1) < LOW_CONFIDENCE_THRESHOLD) lowFields.push('lineTotal');

    const qty = Math.max(0.01, Number(raw.qty) || 1);
    const rate = Math.max(0, roundMoney(Number(raw.rate) || 0));
    const gstRate = Math.max(0, Number(raw.gstRate) || 0);
    const discountValue = Math.max(0, roundMoney(Number(raw.discount) || 0));
    const discountType: 'percent' | 'amount' =
      raw.discountType === 'percent' ? 'percent' : 'amount';

    const gross = roundMoney(qty * rate);
    const discAmt =
      discountType === 'percent' ? roundMoney((gross * discountValue) / 100) : discountValue;
    const taxable = Math.max(0, roundMoney(gross - discAmt));
    const gstAmount = roundMoney((taxable * gstRate) / 100);
    const lineTotal =
      typeof raw.lineTotal === 'number' && raw.lineTotal > 0
        ? roundMoney(raw.lineTotal)
        : roundMoney(taxable + gstAmount);

    const match = matchOcrItemToProduct(raw.name || '', raw.barcode, products);
    const matchedProd = match.matchedProduct;

    return {
      id: generateUuid(),
      extractedName: (raw.name || '').trim() || 'Unnamed Invoice Item',
      barcode: (raw.barcode || '').trim(), // Never fabricate if empty
      hsnCode: (raw.hsnCode || '').trim(),
      quantity: qty,
      unit: (raw.unit || matchedProd?.unit || 'Nos').trim(),
      purchasePrice: rate,
      discountType,
      discountValue,
      gstRate,
      gstAmount,
      lineTotal,
      confidence: lowFields.length > 0 ? 'low' : 'high',
      lowConfidenceFields: lowFields,
      matchAction: match.matchAction,
      matchedProductId: matchedProd?.id,
      setPricingNow: false,
      pendingSalePrice: !(matchedProd && matchedProd.price > 0),
      pendingRack: !(matchedProd && matchedProd.rackNumber?.trim()),
      pendingStockPutAway: true,
    };
  });

  const computedTotal = roundMoney(
    items.reduce((sum, i) => sum + i.lineTotal, 0) + (Number(payload.otherCharges) || 0),
  );

  return {
    id: generateUuid(),
    provider: 'gemini',
    sourceMethod: meta.method,
    sourceLabel: meta.sourceLabel,
    vendorName: (payload.vendorName || '').trim(),
    vendorGstin: (payload.vendorGstin || '').trim().toUpperCase(),
    vendorPhone: (payload.vendorPhone || '').trim(),
    invoiceNumber: (payload.billNumber || '').trim(),
    invoiceDate:
      payload.billDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.billDate.trim())
        ? payload.billDate.trim()
        : new Date().toISOString().slice(0, 10),
    otherCharges: Math.max(0, roundMoney(Number(payload.otherCharges) || 0)),
    declaredInvoiceTotal:
      typeof payload.grandTotal === 'number' && payload.grandTotal > 0
        ? roundMoney(payload.grandTotal)
        : computedTotal,
    lowConfidenceHeaderFields: lowHeader,
    attachmentDataUrl: meta.attachmentDataUrl,
    items,
  };
}

/**
 * Real offline invoice text parser for Tesseract.js ("Basic (offline)") output.
 * Extracts vendor name, GSTIN, invoice/bill number, date, line items, and totals.
 */
export function parseInvoiceTextToOcrDraft(
  rawText: string,
  products: ManagedProduct[],
  meta: {
    method: 'camera' | 'upload';
    sourceLabel: string;
    averageConfidence?: number; // 0-100 from Tesseract
    attachmentDataUrl?: string;
  },
): OcrInvoiceDraft {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const gstinMatch = rawText.match(
    /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/i,
  );
  const billNoMatch = rawText.match(
    /(?:inv(?:oice)?|bill)\s*(?:no|number|#)?\s*[:.-]?\s*([A-Z0-9][A-Z0-9/-]{2,24})/i,
  );
  const dateMatch = rawText.match(
    /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/,
  );
  const grandTotalMatch = rawText.match(
    /(?:grand\s*total|net\s*total|invoice\s*total|total\s*amount)\s*[:₹Rs.\s]*([0-9,]+\.?\d{0,2})/i,
  );
  const phoneMatch = rawText.match(/\b([6-9]\d{9})\b/);

  // Normalize date to YYYY-MM-DD if DD/MM/YYYY or DD-MM-YYYY
  let invoiceDate = new Date().toISOString().slice(0, 10);
  if (dateMatch?.[1]) {
    const rawDate = dateMatch[1];
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      invoiceDate = rawDate;
    } else {
      const parts = rawDate.split(/[/-]/);
      if (parts.length === 3) {
        const dd = parts[0].padStart(2, '0');
        const mm = parts[1].padStart(2, '0');
        const yyyy = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
        if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
          invoiceDate = `${yyyy}-${mm}-${dd}`;
        }
      }
    }
  }

  // First non-header meaningful line is typically supplier name
  const vendorName =
    lines.find(
      (l) =>
        l.length >= 3 &&
        !/^(tax\s*invoice|gst\s*invoice|cash\s*bill|original|duplicate|date|gstin|bill)/i.test(l),
    ) || '';

  // Extract tabular item lines: "<name> <qty> <rate> [gst%] <total>" or "<name> <qty> x <rate>"
  const items: OcrLineItem[] = [];
  const lineItemRegex =
    /^([A-Za-z0-9\u0B80-\u0BFF][A-Za-z0-9\u0B80-\u0BFF\s"'.-]{2,55}?)\s+(\d+(?:\.\d+)?)\s*(?:nos|pcs|kg|g|l|ml|box|pack|set|x)?\s+(?:₹|rs\.?)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?:\s+(\d{1,2})%)?(?:\s+(?:₹|rs\.?)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?))?$/i;

  for (const line of lines) {
    if (
      /^(total|sub\s*total|subtotal|grand\s*total|cgst|sgst|igst|tax|round\s*off|gstin|invoice|bill\s*no|date|phone|mobile|address)/i.test(
        line,
      )
    ) {
      continue;
    }
    const m = line.match(lineItemRegex);
    if (!m) continue;
    const extractedName = m[1].trim();
    const quantity = Math.max(0.01, parseFloat(m[2]) || 1);
    const purchasePrice = roundMoney(parseFloat(m[3].replace(/,/g, '')) || 0);
    const gstRate = m[4] ? parseFloat(m[4]) : 18;
    const parsedLineTotal = m[5] ? roundMoney(parseFloat(m[5].replace(/,/g, ''))) : 0;
    const base = roundMoney(quantity * purchasePrice);
    const gstAmount = roundMoney((base * gstRate) / 100);
    const lineTotal = parsedLineTotal > 0 ? parsedLineTotal : roundMoney(base + gstAmount);

    const match = matchOcrItemToProduct(extractedName, undefined, products);
    const isLowConf = (meta.averageConfidence ?? 65) < 75;

    items.push({
      id: generateUuid(),
      extractedName,
      barcode: '',
      hsnCode: '',
      quantity,
      unit: match.matchedProduct?.unit || 'Nos',
      purchasePrice,
      discountType: 'amount',
      discountValue: 0,
      gstRate,
      gstAmount,
      lineTotal,
      confidence: isLowConf ? 'low' : 'high',
      lowConfidenceFields: isLowConf ? ['name', 'purchasePrice'] : [],
      matchAction: match.matchAction,
      matchedProductId: match.matchedProduct?.id,
      setPricingNow: false,
      pendingSalePrice: !(match.matchedProduct && match.matchedProduct.price > 0),
      pendingRack: !(match.matchedProduct && match.matchedProduct.rackNumber?.trim()),
      pendingStockPutAway: true,
    });
  }

  const parsedGrandTotal = grandTotalMatch?.[1]
    ? roundMoney(parseFloat(grandTotalMatch[1].replace(/,/g, '')) || 0)
    : roundMoney(items.reduce((s, i) => s + i.lineTotal, 0));

  const lowHeader: OcrInvoiceDraft['lowConfidenceHeaderFields'] = [];
  if (!vendorName) lowHeader.push('vendorName');
  if (!billNoMatch?.[1]) lowHeader.push('invoiceNumber');
  if (!dateMatch?.[1]) lowHeader.push('invoiceDate');
  if (!grandTotalMatch?.[1] || (meta.averageConfidence ?? 65) < 75) {
    lowHeader.push('declaredInvoiceTotal');
  }

  return {
    id: generateUuid(),
    provider: 'tesseract',
    sourceMethod: meta.method,
    sourceLabel: `${meta.sourceLabel} (Basic offline OCR)`,
    vendorName,
    vendorGstin: (gstinMatch?.[1] || '').toUpperCase(),
    vendorPhone: phoneMatch?.[1] || '',
    invoiceNumber: (billNoMatch?.[1] || '').trim(),
    invoiceDate,
    otherCharges: 0,
    declaredInvoiceTotal: parsedGrandTotal,
    lowConfidenceHeaderFields: lowHeader,
    attachmentDataUrl: meta.attachmentDataUrl,
    items,
  };
}

/**
 * Provider A: Server-side Gemini OCR via POST /api/ocr/extract (default).
 * Keeps GEMINI_API_KEY strictly on the server.
 */
export class GeminiOcrProvider implements OcrProvider {
  readonly id: OcrProviderType = 'gemini';
  readonly label = 'Gemini AI OCR (Server)';
  readonly isOffline = false;

  async extract(pages: OcrImagePage[], options?: OcrExtractOptions): Promise<OcrInvoiceDraft> {
    if (pages.length === 0) {
      throw new Error('Attach at least one invoice photo or PDF page.');
    }
    const tokenGetter = options?.getIdToken ?? (() => getFirebaseIdToken());
    const idToken = await tokenGetter();
    if (!idToken) {
      throw new ApiQuotaOrAuthError(
        'Sign in with Google is required to use Gemini AI OCR. Click "Sign in with Google" above, or switch to "Basic (offline)" OCR.',
        { status: 401, code: 'AUTH_REQUIRED' },
      );
    }

    const businessId = options?.businessId || 'biz-ks-electronics';
    options?.onProgress?.(18, 'Uploading optimized invoice pages...');

    const response = await fetch('/api/ocr/extract', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Business-Id': businessId,
      },
      signal: options?.signal,
      body: JSON.stringify({
        businessId,
        pages: pages.map((p) => ({
          mimeType: p.mimeType,
          base64Data: p.base64Data,
          name: p.name,
        })),
      }),
    });

    options?.onProgress?.(72, 'Reading supplier header, HSN, rates & GST...');

    const json = (await response.json().catch(() => ({}))) as {
      code?: string;
      error?: string;
      retryAfterSeconds?: number;
      remaining?: number;
      dailyLimit?: number;
      data?: RawGeminiOcrPayload;
      quota?: OcrQuotaSummary;
    };

    if (!response.ok || !json.data) {
      if (response.status === 401 || response.status === 429) {
        throw new ApiQuotaOrAuthError(
          json.error ||
            (response.status === 429
              ? 'Rate limit or daily OCR page quota reached (HTTP 429). Please wait or use Basic (offline) OCR.'
              : 'Sign in with Google is required for Gemini AI OCR.'),
          {
            status: response.status,
            code: json.code,
            retryAfterSeconds: json.retryAfterSeconds,
            remaining: json.remaining,
            dailyLimit: json.dailyLimit,
          },
        );
      }
      throw new Error(
        json.error || `OCR server request failed (HTTP ${response.status}). Please retry.`,
      );
    }

    if (json.quota) {
      options?.onQuotaInfo?.(json.quota);
    }

    options?.onProgress?.(95, 'Matching items against your Product Master...');
    const draft = mapGeminiPayloadToOcrDraft(json.data, options?.existingProducts ?? [], {
      method: options?.method ?? 'upload',
      sourceLabel: pages.length > 1 ? `${pages[0].name} (+${pages.length - 1} pages)` : pages[0].name,
      attachmentDataUrl: pages[0].dataUrl,
    });
    options?.onProgress?.(100, 'Ready for verification');
    return draft;
  }
}

/**
 * Provider B: On-device Tesseract.js ("Basic (offline)") OCR with English + Tamil recognition.
 */
export class TesseractOcrProvider implements OcrProvider {
  readonly id: OcrProviderType = 'tesseract';
  readonly label = 'Basic (offline) — Tesseract';
  readonly isOffline = true;

  async extract(pages: OcrImagePage[], options?: OcrExtractOptions): Promise<OcrInvoiceDraft> {
    const imagePages = pages.filter((p) => p.mimeType.startsWith('image/'));
    if (imagePages.length === 0) {
      throw new Error(
        'Basic (offline) OCR supports JPG/PNG/WebP images directly. For PDFs, use Gemini AI OCR or upload a photo of the invoice.',
      );
    }

    options?.onProgress?.(10, 'Loading on-device OCR engine (English + Tamil)...');
    const tesseract = await import('tesseract.js');
    if (options?.signal?.aborted) {
      throw new DOMException('OCR cancelled by user', 'AbortError');
    }

    const combinedTexts: string[] = [];
    let confidenceSum = 0;

    for (let i = 0; i < imagePages.length; i++) {
      if (options?.signal?.aborted) {
        throw new DOMException('OCR cancelled by user', 'AbortError');
      }
      const page = imagePages[i];
      const basePct = Math.round((i / imagePages.length) * 80) + 12;
      options?.onProgress?.(basePct, `Scanning page ${i + 1} of ${imagePages.length} offline...`);

      const result = await tesseract.recognize(page.dataUrl, 'eng+tam', {
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            const pageProgress = Math.round(
              basePct + (m.progress * 80) / imagePages.length,
            );
            options?.onProgress?.(
              Math.min(94, pageProgress),
              `Recognizing text (page ${i + 1}/${imagePages.length})...`,
            );
          }
        },
      });
      combinedTexts.push(result.data.text || '');
      confidenceSum += result.data.confidence || 60;
    }

    const avgConf = confidenceSum / imagePages.length;
    options?.onProgress?.(96, 'Parsing vendor details & line items...');

    const draft = parseInvoiceTextToOcrDraft(
      combinedTexts.join('\n'),
      options?.existingProducts ?? [],
      {
        method: options?.method ?? 'upload',
        sourceLabel:
          imagePages.length > 1
            ? `${imagePages[0].name} (+${imagePages.length - 1} pages)`
            : imagePages[0].name,
        averageConfidence: avgConf,
        attachmentDataUrl: imagePages[0].dataUrl,
      },
    );
    options?.onProgress?.(100, 'Ready for verification');
    return draft;
  }
}

export function createOcrProvider(type: OcrProviderType): OcrProvider {
  return type === 'tesseract' ? new TesseractOcrProvider() : new GeminiOcrProvider();
}

/**
 * Client-side image resize, compress, and EXIF auto-rotate before OCR upload.
 * Passes PDF files directly as base64 without lossy rasterization.
 */
export async function preprocessOcrFile(file: File, maxDimension = 1800, quality = 0.82): Promise<OcrImagePage> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Could not read PDF "${file.name}".`));
      reader.readAsDataURL(file);
    });
    const base64Data = dataUrl.split(',')[1] || '';
    return {
      id: generateUuid(),
      name: file.name,
      mimeType: 'application/pdf',
      base64Data,
      dataUrl,
      sizeBytes: file.size,
    };
  }

  // Image auto-rotate + resize + JPEG compression via Canvas
  try {
    let width = 0;
    let height = 0;
    let drawSource: CanvasImageSource;

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      } as ImageBitmapOptions);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
    } else {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const el = new Image();
        el.onload = () => {
          URL.revokeObjectURL(url);
          resolve(el);
        };
        el.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error(`Could not decode image "${file.name}".`));
        };
        el.src = url;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
    }

    const scale = Math.min(1, maxDimension / Math.max(1, width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    if ('close' in drawSource && typeof drawSource.close === 'function') {
      drawSource.close();
    }

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64Data = dataUrl.split(',')[1] || '';
    return {
      id: generateUuid(),
      name: file.name,
      mimeType: 'image/jpeg',
      base64Data,
      dataUrl,
      sizeBytes: Math.round((base64Data.length * 3) / 4),
    };
  } catch {
    // Fallback to raw DataURL if canvas/createImageBitmap is unavailable (e.g. headless)
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
      reader.readAsDataURL(file);
    });
    const base64Data = dataUrl.split(',')[1] || '';
    return {
      id: generateUuid(),
      name: file.name,
      mimeType: file.type || 'image/jpeg',
      base64Data,
      dataUrl,
      sizeBytes: file.size,
    };
  }
}

/**
 * Validates an extracted OCR draft against existing purchase bills for duplicate vendor+bill numbers
 * and totals mismatches.
 */
export function validateOcrExtraction(
  draft: OcrInvoiceDraft,
  existingBills: PurchaseBill[],
): OcrValidationWarning[] {
  const warnings: OcrValidationWarning[] = [];

  if (!draft.vendorName.trim()) {
    warnings.push({
      id: 'warn-vendor-missing',
      severity: 'error',
      code: 'MISSING_FIELD',
      message: 'Vendor name is missing. Select or quick-add the supplier before continuing.',
    });
  }

  if (!draft.invoiceNumber.trim()) {
    warnings.push({
      id: 'warn-billno-missing',
      severity: 'error',
      code: 'MISSING_FIELD',
      message: 'Vendor bill / invoice number is required.',
    });
  } else if (draft.vendorId) {
    const dup = findDuplicateVendorBill(existingBills, draft.vendorId, draft.invoiceNumber);
    if (dup) {
      warnings.push({
        id: 'warn-duplicate-vendor-bill',
        severity: 'error',
        code: 'DUPLICATE_INVOICE',
        message: `Duplicate bill warning: Vendor already has bill "${dup.billNumber}" (${dup.billDate}, ₹${dup.grandTotal.toFixed(2)}).`,
      });
    }
  } else {
    // Also warn if invoiceNumber matches any non-cancelled bill for same vendor name
    const dupByName = existingBills.find(
      (b) =>
        b.status !== 'Cancelled' &&
        b.vendorName.trim().toLowerCase() === draft.vendorName.trim().toLowerCase() &&
        b.billNumber.trim().toLowerCase() === draft.invoiceNumber.trim().toLowerCase(),
    );
    if (dupByName) {
      warnings.push({
        id: 'warn-duplicate-vendor-name-bill',
        severity: 'error',
        code: 'DUPLICATE_INVOICE',
        message: `Duplicate bill warning: "${dupByName.vendorName}" already has bill "${dupByName.billNumber}".`,
      });
    }
  }

  if (draft.items.length === 0) {
    warnings.push({
      id: 'warn-no-items',
      severity: 'warning',
      code: 'NO_ITEMS',
      message: 'No line items were detected automatically. Add items manually below or in Purchase Bill Entry.',
    });
  }

  const computedTotal = roundMoney(
    draft.items.reduce((sum, i) => sum + i.lineTotal, 0) + (draft.otherCharges || 0),
  );
  const diff = roundMoney(Math.abs(computedTotal - draft.declaredInvoiceTotal));
  if (draft.declaredInvoiceTotal > 0 && diff > 1) {
    warnings.push({
      id: 'warn-total-mismatch',
      severity: 'warning',
      code: 'TOTAL_MISMATCH',
      message: `Totals mismatch: Line items + charges total ₹${computedTotal.toFixed(2)}, but invoice printed total is ₹${draft.declaredInvoiceTotal.toFixed(2)} (diff ₹${diff.toFixed(2)}).`,
    });
  }

  const lowCount = draft.items.filter((i) => i.confidence === 'low').length;
  if (lowCount > 0 || draft.lowConfidenceHeaderFields.length > 0) {
    warnings.push({
      id: 'warn-low-confidence',
      severity: 'warning',
      code: 'LOW_CONFIDENCE',
      message: `${lowCount} line(s) and ${draft.lowConfidenceHeaderFields.length} header field(s) have low OCR confidence (highlighted in amber). Verify carefully.`,
    });
  }

  return warnings;
}

/**
 * Converts a verified OcrInvoiceDraft into a PurchaseBillDraftInput for the Purchase Bill module.
 * Never fabricates barcodes or hardcoded rack/margin values.
 */
export function convertOcrDraftToPurchaseBillInput(params: {
  draft: OcrInvoiceDraft;
  businessId: string;
  pricingMode: PricingCalcMode;
  products: ManagedProduct[];
  vendorId: string;
  vendorName: string;
  vendorPhone: string;
  vendorGstin: string;
}): PurchaseBillDraftInput {
  const today = new Date().toISOString().slice(0, 10);
  const productMap = new Map(params.products.map((p) => [p.id, p]));

  const lines: PurchaseBillLine[] = params.draft.items.map((item) => {
    const existing =
      item.matchAction !== 'create_new' && item.matchedProductId
        ? productMap.get(item.matchedProductId)
        : undefined;

    const setNow = Boolean(item.setPricingNow && typeof item.salePrice === 'number' && item.salePrice > 0);
    const calc = setNow
      ? calcPricingFromSalePrice(item.purchasePrice, item.salePrice!, params.pricingMode)
      : item.setPricingNow && typeof item.pricingPercent === 'number' && item.pricingPercent > 0
        ? calcPricingFromPercent(item.purchasePrice, item.pricingPercent, params.pricingMode)
        : undefined;

    const resolvedSalePrice = calc?.salePrice ?? (existing && existing.price > 0 ? existing.price : undefined);
    const pendingSalePrice =
      item.pendingSalePrice !== undefined
        ? item.pendingSalePrice
        : !(resolvedSalePrice && resolvedSalePrice > 0);

    return recalculatePurchaseLine({
      id: generateUuid(),
      productId: existing?.id,
      isNewProduct: !existing,
      itemName: existing?.name || item.extractedName.trim(),
      // GLOBAL RULE: never auto-generate fake barcodes
      barcode: (item.barcode || existing?.barcode || '').trim(),
      hsnCode: (item.hsnCode || existing?.hsnCode || '').trim(),
      qty: item.quantity,
      unit: item.unit || existing?.unit || 'Nos',
      purchaseRate: item.purchasePrice,
      discountType: item.discountType || 'amount',
      discountValue: item.discountValue || 0,
      gstRate: item.gstRate,
      taxInclusive: false,
      taxableAmount: 0,
      gstAmount: 0,
      lineTotal: 0,
      setPricingNow: setNow,
      salePrice: resolvedSalePrice,
      pricingPercent: calc?.percent ?? item.pricingPercent,
      profitPerUnit: calc?.profitPerUnit,
      pendingSalePrice,
      pendingRack: item.pendingRack ?? !(existing?.rackNumber?.trim()),
      pendingStockPutAway: item.pendingStockPutAway ?? true,
      rackNumber: (item.rackNumber ?? existing?.rackNumber ?? '').trim(),
      putAwayLocation: (item.putAwayLocation ?? existing?.putAwayLocation ?? '').trim(),
    });
  });

  return {
    businessId: params.businessId,
    vendorId: params.vendorId,
    vendorName: params.vendorName,
    vendorPhone: params.vendorPhone,
    vendorGstin: params.vendorGstin,
    billNumber: params.draft.invoiceNumber.trim(),
    billDate: params.draft.invoiceDate || today,
    entryDate: today,
    dueDate: today,
    notes: `Imported from ${params.draft.sourceLabel}`,
    attachmentDataUrl: params.draft.attachmentDataUrl,
    attachmentName: params.draft.sourceLabel,
    source: params.draft.provider === 'tesseract' ? 'OCR Offline' : 'OCR Gemini',
    pricingModeUsed: params.pricingMode,
    lines,
    otherCharges: params.draft.otherCharges || 0,
    enableRoundOff: true,
    payments: [
      {
        id: generateUuid(),
        mode: 'Credit',
        amount: 0,
        referenceNo: '',
        paidAt: today,
      },
    ],
  };
}
