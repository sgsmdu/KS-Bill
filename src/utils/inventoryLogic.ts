import {
  ManagedProduct,
  MarginType,
  OcrInvoiceDraft,
  OcrValidationWarning,
  StockMovement,
  StockMovementType,
  StockStatus,
  StockSyncStatus,
} from '../types/inventory';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Generates a 2-3 character shortcut name from product initials (e.g., Dell Laptop -> DL,
 * HP Laptop -> HL, Dell Monitor -> DM) and guarantees uniqueness against existing codes.
 */
export function suggestShortcutCode(name: string, existingCodes: string[]): string {
  const taken = new Set(existingCodes.map((c) => c.trim().toUpperCase()).filter(Boolean));
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let base = 'PR';
  if (words.length >= 2) {
    base = `${words[0][0]}${words[1][0]}`.toUpperCase();
  } else if (words.length === 1) {
    base = words[0].slice(0, 2).toUpperCase().padEnd(2, 'X');
  }

  if (!taken.has(base)) return base;

  // Try first + 3rd word initial or 2nd char of word 1
  if (words.length >= 3) {
    const alt3 = `${words[0][0]}${words[2][0]}`.toUpperCase();
    if (!taken.has(alt3)) return alt3;
  }
  if (words.length >= 1 && words[0].length >= 2) {
    const altWord = `${words[0][0]}${words[0][1]}`.toUpperCase();
    if (!taken.has(altWord)) return altWord;
  }

  for (let i = 2; i <= 99; i++) {
    const numbered = `${base}${i}`;
    if (!taken.has(numbered)) return numbered;
  }
  return `${base}${Date.now().toString().slice(-2)}`;
}

export function suggestNextPlu(products: { plu: string }[]): string {
  const maxNum = products.reduce((max, p) => {
    const n = parseInt(p.plu, 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 100);
  return String(maxNum + 1);
}

export function isDuplicateBarcode(
  barcode: string,
  products: { id: string; barcode: string }[],
  excludeProductId?: string,
): boolean {
  const clean = barcode.trim().toLowerCase();
  if (!clean) return false;
  return products.some(
    (p) => p.id !== excludeProductId && p.barcode.trim().toLowerCase() === clean,
  );
}

export function computeSellingPriceFromMargin(
  purchasePrice: number,
  marginType: MarginType,
  marginValue: number,
): number {
  const cost = Math.max(0, Number(purchasePrice) || 0);
  const val = Number(marginValue) || 0;
  if (marginType === 'percent') {
    return roundMoney(cost * (1 + val / 100));
  }
  return roundMoney(cost + val);
}

/**
 * Computes Selling Price from Buying Cost + Margin while respecting GST Mode:
 * - For GST Inclusive items, adds GST% on top of (Buying Cost + Margin) so the sticker price preserves full net margin.
 * - For Exclusive / Exempt items, returns Buying Cost + Margin.
 */
export function computeSellingPriceForGstMode(
  purchasePrice: number,
  marginType: MarginType,
  marginValue: number,
  gstMode: 'exclusive' | 'inclusive' | 'exempt',
  gstRate: number,
): number {
  const basePrice = computeSellingPriceFromMargin(purchasePrice, marginType, marginValue);
  if (gstMode === 'inclusive' && gstRate > 0) {
    return roundMoney(basePrice * (1 + gstRate / 100));
  }
  return basePrice;
}

export function getStockStatus(stock: number, minStock: number): StockStatus {
  if (stock < 0) return 'Negative Stock';
  if (stock === 0) return 'Out of Stock';
  if (stock <= minStock) return 'Low Stock';
  return 'In Stock';
}

export function getProductAvatarTone(shortcutCode: string): { bg: string; text: string } {
  const palette = [
    { bg: 'bg-blue-100', text: 'text-blue-800' },
    { bg: 'bg-emerald-100', text: 'text-emerald-800' },
    { bg: 'bg-indigo-100', text: 'text-indigo-800' },
    { bg: 'bg-amber-100', text: 'text-amber-900' },
    { bg: 'bg-cyan-100', text: 'text-cyan-900' },
    { bg: 'bg-violet-100', text: 'text-violet-800' },
    { bg: 'bg-rose-100', text: 'text-rose-800' },
    { bg: 'bg-teal-100', text: 'text-teal-800' },
  ];
  const seed = (shortcutCode || 'KS')
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return palette[seed % palette.length];
}

export interface ApplyStockMovementInput {
  productId: string;
  businessId?: string;
  invoiceId?: string;
  type: StockMovementType;
  deltaQty: number;
  reference: string;
  employee: string;
  notes: string;
  reason?: string;
  unitCostPaise?: number;
  totalCostPaise?: number;
  allowNegativeStock?: boolean;
  syncStatus?: StockSyncStatus;
  reversedMovementId?: string;
}

/**
 * Immutable stock update: never silently overwrites stock.
 * Appends a full StockMovement record with previous -> changed -> new quantities.
 */
export function applyStockMovement(
  products: ManagedProduct[],
  movements: StockMovement[],
  input: ApplyStockMovementInput,
): { products: ManagedProduct[]; movements: StockMovement[]; movement: StockMovement | null } {
  const target = products.find((p) => p.id === input.productId);
  if (!target) {
    return { products, movements, movement: null };
  }

  const previousQty = target.stock;
  const changedQty = Math.round((input.deltaQty + Number.EPSILON) * 10000) / 10000;
  const rawNewQty = Math.round((previousQty + changedQty + Number.EPSILON) * 10000) / 10000;
  const newQty = input.allowNegativeStock ? rawNewQty : Math.max(0, rawNewQty);
  const actualDelta = Math.round((newQty - previousQty + Number.EPSILON) * 10000) / 10000;

  const movement: StockMovement = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    businessId: input.businessId ?? target.businessId,
    invoiceId: input.invoiceId,
    reference: input.reference,
    productId: target.id,
    productName: target.shortName || target.name,
    type: input.type,
    previousQty,
    changedQty: actualDelta,
    newQty,
    unit: target.unitConfig?.stockUnit || target.unit,
    employee: input.employee,
    timestamp: new Date().toLocaleString([], {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    notes: input.notes,
    reason: input.reason,
    unitCostPaise: input.unitCostPaise,
    totalCostPaise: input.totalCostPaise,
    syncStatus: input.syncStatus ?? 'Synced',
    reversedMovementId: input.reversedMovementId,
  };

  const nextProducts = products.map((p) =>
    p.id === target.id
      ? { ...p, stock: newQty, updatedAt: new Date().toISOString() }
      : p,
  );

  const nextMovements = [
    movement,
    ...movements.map((m) =>
      input.reversedMovementId && m.id === input.reversedMovementId
        ? { ...m, isReversed: true }
        : m,
    ),
  ];

  return { products: nextProducts, movements: nextMovements, movement };
}

export function calculateOcrTotals(draft: OcrInvoiceDraft): {
  subtotal: number;
  expectedGstTotal: number;
  enteredGstTotal: number;
  calculatedGrandTotal: number;
} {
  let subtotal = 0;
  let expectedGstTotal = 0;
  let enteredGstTotal = 0;

  for (const item of draft.items) {
    const lineBase = roundMoney(item.quantity * item.purchasePrice);
    const expectedLineGst = roundMoney(lineBase * (item.gstRate / 100));
    subtotal = roundMoney(subtotal + lineBase);
    expectedGstTotal = roundMoney(expectedGstTotal + expectedLineGst);
    enteredGstTotal = roundMoney(enteredGstTotal + item.gstAmount);
  }

  const calculatedGrandTotal = roundMoney(subtotal + enteredGstTotal);
  return { subtotal, expectedGstTotal, enteredGstTotal, calculatedGrandTotal };
}

export function validateOcrDraft(
  draft: OcrInvoiceDraft,
  existingPurchaseInvoiceNumbers: string[],
): OcrValidationWarning[] {
  const warnings: OcrValidationWarning[] = [];
  const normalizedExisting = new Set(
    existingPurchaseInvoiceNumbers.map((n) => n.trim().toLowerCase()),
  );

  if (
    draft.invoiceNumber.trim() &&
    normalizedExisting.has(draft.invoiceNumber.trim().toLowerCase())
  ) {
    warnings.push({
      id: 'warn-dup-inv',
      severity: 'error',
      code: 'DUPLICATE_INVOICE',
      message: `Duplicate invoice number detected: "${draft.invoiceNumber}" already exists in confirmed purchase bills.`,
    });
  }

  const totals = calculateOcrTotals(draft);

  if (Math.abs(totals.expectedGstTotal - totals.enteredGstTotal) > 0.5) {
    warnings.push({
      id: 'warn-gst-mismatch',
      severity: 'warning',
      code: 'GST_MISMATCH',
      message: `GST mismatch: line GST amounts sum to ₹${totals.enteredGstTotal.toFixed(2)}, but rate-based GST calculates to ₹${totals.expectedGstTotal.toFixed(2)}.`,
    });
  }

  if (Math.abs(totals.calculatedGrandTotal - draft.declaredInvoiceTotal) > 0.5) {
    warnings.push({
      id: 'warn-total-mismatch',
      severity: 'warning',
      code: 'TOTAL_MISMATCH',
      message: `Invoice total mismatch: extracted invoice total is ₹${draft.declaredInvoiceTotal.toFixed(2)}, whereas line items + GST total ₹${totals.calculatedGrandTotal.toFixed(2)}.`,
    });
  }

  const lowConfidenceItems = draft.items.filter(
    (i) => i.confidence === 'low' || i.lowConfidenceFields.length > 0,
  );
  if (draft.lowConfidenceHeaderFields.length > 0 || lowConfidenceItems.length > 0) {
    warnings.push({
      id: 'warn-low-conf',
      severity: 'warning',
      code: 'LOW_CONFIDENCE',
      message: `Low-confidence OCR fields highlighted (${draft.lowConfidenceHeaderFields.length} header, ${lowConfidenceItems.length} item row${lowConfidenceItems.length === 1 ? '' : 's'}) — verify before confirming.`,
    });
  }

  const unmapped = draft.items.filter(
    (i) => i.matchAction !== 'create_new' && !i.matchedProductId,
  );
  if (unmapped.length > 0) {
    warnings.push({
      id: 'warn-unmapped',
      severity: 'error',
      code: 'UNMAPPED_ITEM',
      message: `${unmapped.length} item(s) must be mapped to an existing product or set to "Create New Product".`,
    });
  }

  return warnings;
}

export function parseProductCsv(
  csvText: string,
  existingProducts: ManagedProduct[],
  businessId?: string,
): {
  imported: ManagedProduct[];
  skipped: { row: number; reason: string }[];
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { imported: [], skipped: [] };

  const startIdx = lines[0].toLowerCase().includes('name') ? 1 : 0;
  const imported: ManagedProduct[] = [];
  const skipped: { row: number; reason: string }[] = [];
  const workingList: ManagedProduct[] = [...existingProducts];

  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const [name, priceStr, purchaseStr, stockStr, unitStr, barcodeStr, categoryStr] = cols;
    const sellingPrice = parseFloat(priceStr || '');
    if (!name || !Number.isFinite(sellingPrice) || sellingPrice <= 0) {
      skipped.push({ row: i + 1, reason: 'Missing valid Product Name or Selling Price' });
      continue;
    }

    const barcode = (barcodeStr || '').trim();
    if (barcode && isDuplicateBarcode(barcode, workingList)) {
      skipped.push({ row: i + 1, reason: `Duplicate barcode "${barcode}" skipped` });
      continue;
    }

    const plu = suggestNextPlu(workingList);
    const shortcutCode = suggestShortcutCode(
      name,
      workingList.map((p) => p.shortcutCode),
    );
    const purchasePrice = Number.isFinite(parseFloat(purchaseStr || ''))
      ? roundMoney(parseFloat(purchaseStr || '0'))
      : roundMoney(sellingPrice * 0.8);
    const stock = Number.isFinite(parseFloat(stockStr || ''))
      ? Math.max(0, parseFloat(stockStr || '0'))
      : 0;
    const now = new Date().toISOString();
    const unit = unitStr || 'Nos';

    const product: ManagedProduct = {
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `p-csv-${Date.now()}-${i}`,
      businessId: businessId ?? existingProducts[0]?.businessId ?? 'biz-ks-electronics',
      plu,
      shortcutCode,
      sku: `SKU-${plu}`,
      // Never fabricate fake barcodes when the CSV column is blank
      barcode,
      name,
      shortName: name.length > 18 ? `${name.slice(0, 16)}…` : name,
      tamilName: name,
      categoryId: (categoryStr || 'other').toLowerCase(),
      price: roundMoney(sellingPrice),
      purchasePrice,
      taxRate: 18,
      gstMode: 'exclusive',
      unit,
      stock,
      minStock: 5,
      trackStock: true,
      sellable: true,
      sellMode: 'direct',
      brand: 'General',
      rackNumber: 'R-01',
      marginType: 'percent',
      marginValue:
        purchasePrice > 0 ? roundMoney(((sellingPrice - purchasePrice) / purchasePrice) * 100) : 0,
      description: 'Imported via CSV',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    workingList.push(product);
    imported.push(product);
  }

  return { imported, skipped };
}
