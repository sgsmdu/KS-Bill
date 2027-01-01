import {
  BillDiscount,
  BillingMode,
  BillSummary,
  CartItem,
  Category,
  Customer,
  LineMetrics,
  Product,
  QuantityInputMode,
} from '../types/billing';
import { CASH_BILL_CUSTOMER } from '../data/catalog';

export function getDefaultBillingMode(viewportWidth: number): BillingMode {
  return viewportWidth < 1024 ? 'touch' : 'normal';
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function addProductToCart(
  cart: CartItem[],
  product: Product,
  qtyToAdd = 1,
  rateOverride?: number,
): CartItem[] {
  const safeQty = Math.max(1, Math.floor(qtyToAdd));
  const rate = rateOverride !== undefined && rateOverride >= 0 ? round2(rateOverride) : product.price;

  const existingIndex = cart.findIndex(
    (item) => item.productId === product.id && item.rate === rate,
  );

  if (existingIndex >= 0) {
    return cart.map((item, idx) =>
      idx === existingIndex
        ? {
            ...item,
            qty: item.qty + safeQty,
            gstMode: item.gstMode ?? product.gstMode,
            taxInclusive:
              item.taxInclusive ?? (product.taxInclusive ?? product.gstMode === 'inclusive'),
          }
        : item,
    );
  }

  return [
    ...cart,
    {
      productId: product.id,
      plu: product.plu,
      shortcutCode: product.shortcutCode,
      sku: product.sku,
      barcode: product.barcode,
      name: product.name,
      shortName: product.shortName,
      unit: product.unit,
      rate,
      qty: safeQty,
      discountPercent: 0,
      taxRate: product.gstMode === 'exempt' ? 0 : product.taxRate,
      gstMode: product.gstMode,
      taxInclusive: Boolean(product.taxInclusive || product.gstMode === 'inclusive'),
      categoryId: product.categoryId,
    },
  ];
}

export function updateCartItemQty(
  cart: CartItem[],
  productId: string,
  newQty: number,
  rate?: number,
): CartItem[] {
  if (newQty <= 0) {
    return removeCartItem(cart, productId, rate);
  }
  const safeQty = Math.min(9999, Math.floor(newQty));
  return cart.map((item) =>
    item.productId === productId && (rate === undefined || item.rate === rate)
      ? { ...item, qty: safeQty }
      : item,
  );
}

export function updateCartItemRate(
  cart: CartItem[],
  productId: string,
  newRate: number,
): CartItem[] {
  const safeRate = Math.max(0, round2(Number.isFinite(newRate) ? newRate : 0));
  return cart.map((item) =>
    item.productId === productId ? { ...item, rate: safeRate } : item,
  );
}

export function updateCartItemDiscount(
  cart: CartItem[],
  productId: string,
  discountPercent: number,
): CartItem[] {
  const clamped = Math.max(0, Math.min(100, round2(Number.isFinite(discountPercent) ? discountPercent : 0)));
  return cart.map((item) =>
    item.productId === productId ? { ...item, discountPercent: clamped } : item,
  );
}

export function removeCartItem(
  cart: CartItem[],
  productId: string,
  rate?: number,
): CartItem[] {
  return cart.filter(
    (item) => !(item.productId === productId && (rate === undefined || item.rate === rate)),
  );
}

export function restoreCartItem(cart: CartItem[], item: CartItem): CartItem[] {
  const exists = cart.some((c) => c.productId === item.productId && c.rate === item.rate);
  if (exists) {
    return cart.map((c) =>
      c.productId === item.productId && c.rate === item.rate ? { ...c, qty: item.qty } : c,
    );
  }
  return [...cart, item];
}

/**
 * Pure quantity keypad calculation supporting DIRECT, PLUS, and MINUS modes.
 * Never produces a negative quantity (clamped at 0).
 */
export function computeKeypadQuantity(
  baseQty: number,
  mode: QuantityInputMode,
  digitBuffer: string,
): number {
  const trimmed = digitBuffer.trim();
  if (!trimmed) {
    return Math.max(0, Math.floor(baseQty));
  }
  const entered = parseInt(trimmed, 10);
  if (!Number.isFinite(entered) || entered < 0) {
    return Math.max(0, Math.floor(baseQty));
  }

  if (mode === 'DIRECT') {
    return Math.min(9999, Math.max(0, entered));
  }
  if (mode === 'PLUS') {
    return Math.min(9999, Math.max(0, Math.floor(baseQty) + entered));
  }
  // MINUS mode — never allow negative quantity
  return Math.max(0, Math.floor(baseQty) - entered);
}

/**
 * Touch tile click behavior:
 * - First click (not in cart): adds product with qty 1 and selects it.
 * - Click on existing cart item: selects it WITHOUT increasing quantity.
 */
export function handleTouchProductSelect(
  cart: CartItem[],
  product: Product,
): { nextCart: CartItem[]; selectedProductId: string; currentQty: number; addedNew: boolean } {
  const existing = cart.find((item) => item.productId === product.id);
  if (existing) {
    return {
      nextCart: cart,
      selectedProductId: product.id,
      currentQty: existing.qty,
      addedNew: false,
    };
  }

  const nextCart = addProductToCart(cart, product, 1);
  return {
    nextCart,
    selectedProductId: product.id,
    currentQty: 1,
    addedNew: true,
  };
}

export function isItemTaxInclusive(
  item: Pick<CartItem, 'gstMode' | 'taxInclusive'>,
): boolean {
  return Boolean(item.taxInclusive || item.gstMode === 'inclusive');
}

export function calculateLineMetrics(item: CartItem, taxEnabled = true): LineMetrics {
  const grossAmount = round2(item.rate * item.qty);
  const discountAmount = round2(grossAmount * (item.discountPercent / 100));
  const afterDiscount = round2(Math.max(0, grossAmount - discountAmount));
  const effectiveRate =
    taxEnabled && item.gstMode !== 'exempt' ? Math.max(0, item.taxRate || 0) : 0;

  if (effectiveRate <= 0) {
    return {
      grossAmount,
      discountAmount,
      taxableAmount: afterDiscount,
      taxAmount: 0,
      lineTotal: afterDiscount,
    };
  }

  if (isItemTaxInclusive(item)) {
    const taxableAmount = round2(afterDiscount / (1 + effectiveRate / 100));
    const taxAmount = round2(afterDiscount - taxableAmount);
    return {
      grossAmount,
      discountAmount,
      taxableAmount,
      taxAmount,
      lineTotal: round2(taxableAmount + taxAmount),
    };
  }

  const taxableAmount = afterDiscount;
  const taxAmount = round2(taxableAmount * (effectiveRate / 100));
  const lineTotal = round2(taxableAmount + taxAmount);

  return {
    grossAmount,
    discountAmount,
    taxableAmount,
    taxAmount,
    lineTotal,
  };
}

export function calculateBillSummary(
  cart: CartItem[],
  billDiscount: BillDiscount,
  taxEnabled = true,
  roundOffEnabled = true,
): BillSummary {
  let subtotal = 0;
  let lineDiscountTotal = 0;
  let totalQty = 0;

  const lineBreakdown = cart.map((item) => {
    const metrics = calculateLineMetrics(item, taxEnabled);
    subtotal += metrics.grossAmount;
    lineDiscountTotal += metrics.discountAmount;
    totalQty += item.qty;
    return { item, metrics };
  });

  subtotal = round2(subtotal);
  lineDiscountTotal = round2(lineDiscountTotal);
  const afterLineDiscount = round2(Math.max(0, subtotal - lineDiscountTotal));

  let billDiscountAmount = 0;
  if (billDiscount.value > 0 && afterLineDiscount > 0) {
    if (billDiscount.type === 'percent') {
      const pct = Math.min(100, Math.max(0, billDiscount.value));
      billDiscountAmount = round2(afterLineDiscount * (pct / 100));
    } else {
      billDiscountAmount = round2(Math.min(afterLineDiscount, billDiscount.value));
    }
  }

  const discountRatio =
    afterLineDiscount > 0 ? Math.max(0, (afterLineDiscount - billDiscountAmount) / afterLineDiscount) : 1;

  let taxableTotal = 0;
  let taxTotal = 0;

  for (const { item, metrics } of lineBreakdown) {
    const effectiveRate =
      taxEnabled && item.gstMode !== 'exempt' ? Math.max(0, item.taxRate || 0) : 0;
    if (effectiveRate > 0 && isItemTaxInclusive(item)) {
      const adjustedInclusive = round2(metrics.lineTotal * discountRatio);
      const adjustedTaxable = round2(adjustedInclusive / (1 + effectiveRate / 100));
      const adjustedTax = round2(adjustedInclusive - adjustedTaxable);
      taxableTotal += adjustedTaxable;
      taxTotal += adjustedTax;
    } else {
      const adjustedTaxable = round2(metrics.taxableAmount * discountRatio);
      taxableTotal += adjustedTaxable;
      if (effectiveRate > 0) {
        taxTotal += round2(adjustedTaxable * (effectiveRate / 100));
      }
    }
  }

  taxableTotal = round2(taxableTotal);
  taxTotal = round2(taxTotal);

  const rawGrandTotal = round2(taxableTotal + taxTotal);
  const roundedGrand = roundOffEnabled ? Math.round(rawGrandTotal) : rawGrandTotal;
  const roundOff = round2(roundedGrand - rawGrandTotal);

  return {
    itemCount: cart.length,
    totalQty,
    subtotal,
    lineDiscountTotal,
    billDiscountAmount,
    taxableTotal,
    taxTotal,
    rawGrandTotal,
    roundOff,
    grandTotal: roundedGrand,
  };
}

export function filterCategories(categories: Category[], query: string): Category[] {
  const q = query.trim().toLowerCase();
  if (!q) return categories;
  return categories.filter(
    (cat) =>
      cat.name.toLowerCase().includes(q) ||
      cat.code.toLowerCase().includes(q) ||
      cat.shortCode.toLowerCase().includes(q),
  );
}

/**
 * Product search supporting:
 * - Shortcut number (PLU)
 * - Shortcut name (shortcutCode, shortName)
 * - Product name
 * - Tamil name
 * - Barcode & SKU
 */
export function filterProducts(
  products: Product[],
  categoryId: string,
  query = '',
): Product[] {
  const q = query.trim().toLowerCase();
  return products.filter((p) => {
    const matchesCategory = categoryId === 'all' || p.categoryId === categoryId;
    if (!matchesCategory) return false;
    if (!q) return true;
    return (
      p.plu.toLowerCase().includes(q) ||
      p.shortcutCode.toLowerCase().includes(q) ||
      p.shortName.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.tamilName.toLowerCase().includes(q) ||
      p.barcode.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q)
    );
  });
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export function searchCustomers(
  customers: Customer[],
  nameQuery: string,
  phoneQuery: string,
): Customer[] {
  const nq = nameQuery.trim().toLowerCase();
  const pq = normalizePhone(phoneQuery);
  if (!nq && !pq) return customers;

  return customers.filter((c) => {
    const matchesName = nq
      ? c.name.toLowerCase().includes(nq) || (c.gstin?.toLowerCase().includes(nq) ?? false)
      : false;
    const matchesPhone = pq ? normalizePhone(c.phone).includes(pq) : false;

    if (nq && pq) return matchesName || matchesPhone;
    return nq ? matchesName : matchesPhone;
  });
}

/**
 * Resolves customer entry without creating duplicate records.
 * - If name is empty (and no matching phone selected), resolves to Cash Bill.
 * - If an existing customer matches by phone or exact name, returns existing (updating optional GST if provided).
 * - Otherwise creates and returns a new customer record to be added to the list.
 */
export function resolveOrCreateCustomer(
  customers: Customer[],
  input: { name: string; phone: string; gstin?: string },
): { customer: Customer; nextCustomers: Customer[]; created: boolean } {
  const cleanName = input.name.trim();
  const cleanPhone = input.phone.trim();
  const normPhone = normalizePhone(cleanPhone);
  const cleanGstin = input.gstin?.trim().toUpperCase() || undefined;

  if (!cleanName) {
    // If mobile number matches an existing customer, return that customer
    if (normPhone.length >= 6) {
      const byPhone = customers.find((c) => normalizePhone(c.phone) === normPhone);
      if (byPhone) {
        return { customer: byPhone, nextCustomers: customers, created: false };
      }
    }
    return { customer: CASH_BILL_CUSTOMER, nextCustomers: customers, created: false };
  }

  // Check duplicate by exact phone (if provided) or exact case-insensitive name
  const existing = customers.find((c) => {
    const samePhone = normPhone.length >= 6 && normalizePhone(c.phone) === normPhone;
    const sameName = c.name.trim().toLowerCase() === cleanName.toLowerCase();
    return samePhone || (sameName && (!normPhone || !normalizePhone(c.phone)));
  });

  if (existing) {
    // Update optional fields if newly provided without duplicating
    const updated: Customer = {
      ...existing,
      phone: cleanPhone || existing.phone,
      gstin: cleanGstin || existing.gstin,
      type: cleanGstin || existing.gstin ? 'Business' : existing.type,
    };
    const nextCustomers = customers.map((c) => (c.id === existing.id ? updated : c));
    return { customer: updated, nextCustomers, created: false };
  }

  const newCustomer: Customer = {
    id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    phone: cleanPhone,
    gstin: cleanGstin,
    type: cleanGstin ? 'Business' : 'Retail',
  };

  return {
    customer: newCustomer,
    nextCustomers: [newCustomer, ...customers],
    created: true,
  };
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number,
): { pageItems: T[]; currentPage: number; totalPages: number } {
  const safePageSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safePageSize));
  const currentPage = Math.max(1, Math.min(page, totalPages));
  const start = (currentPage - 1) * safePageSize;
  return {
    pageItems: items.slice(start, start + safePageSize),
    currentPage,
    totalPages,
  };
}

export interface ParsedScanResult {
  matched: boolean;
  product?: Product;
  qty: number;
  normalizedCode: string;
}

export function parseScanInput(raw: string, products: Product[]): ParsedScanResult {
  const cleaned = raw.trim();
  if (!cleaned) {
    return { matched: false, qty: 1, normalizedCode: '' };
  }

  let qty = 1;
  let code = cleaned;

  const multMatch = cleaned.match(/^(\d{1,3})\s*[*xX]\s*(.+)$/);
  if (multMatch) {
    qty = Math.max(1, parseInt(multMatch[1], 10));
    code = multMatch[2].trim();
  }

  const lower = code.toLowerCase();
  const product = products.find(
    (p) =>
      p.barcode.toLowerCase() === lower ||
      p.plu.toLowerCase() === lower ||
      p.sku.toLowerCase() === lower ||
      p.shortcutCode.toLowerCase() === lower,
  );

  return {
    matched: Boolean(product),
    product,
    qty,
    normalizedCode: code,
  };
}

export interface MachineEntryResult {
  valid: boolean;
  error?: string;
  product?: Product;
  qty: number;
  rate: number;
}

export function resolveMachineEntry(
  codeInput: string,
  qtyInput: string,
  rateInput: string,
  products: Product[],
): MachineEntryResult {
  const code = codeInput.trim();
  const parsedQty = qtyInput.trim() ? parseInt(qtyInput.trim(), 10) : 1;
  const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;

  if (!code) {
    return { valid: false, error: 'Enter a PLU code (e.g. 101–135) or 000 for open item.', qty, rate: 0 };
  }

  const lower = code.toLowerCase();
  const found = products.find(
    (p) =>
      p.plu.toLowerCase() === lower ||
      p.barcode.toLowerCase() === lower ||
      p.sku.toLowerCase() === lower ||
      p.shortcutCode.toLowerCase() === lower,
  );

  if (found) {
    const overrideRate = rateInput.trim() ? parseFloat(rateInput.trim()) : undefined;
    const rate =
      overrideRate !== undefined && Number.isFinite(overrideRate) && overrideRate >= 0
        ? round2(overrideRate)
        : found.price;
    return { valid: true, product: found, qty, rate };
  }

  if (code === '000' || lower === 'open') {
    const customRate = parseFloat(rateInput.trim());
    if (!Number.isFinite(customRate) || customRate <= 0) {
      return { valid: false, error: 'Enter a price for Open Item (code 000).', qty, rate: 0 };
    }
    const openProduct: Product = {
      id: `open-${Date.now()}-${Math.round(customRate * 100)}`,
      plu: '000',
      shortcutCode: 'OP',
      sku: 'OPEN-ITEM',
      barcode: '0000000',
      name: `Open Counter Item (₹${round2(customRate)})`,
      shortName: 'Open Item',
      tamilName: 'பொது பொருள்',
      categoryId: 'other',
      price: round2(customRate),
      taxRate: 18,
      unit: 'Nos',
      stock: 999,
    };
    return { valid: true, product: openProduct, qty, rate: round2(customRate) };
  }

  return {
    valid: false,
    error: `Code "${code}" not found. Try PLU 101–135 or 000 for open item.`,
    qty,
    rate: 0,
  };
}

export function formatCurrency(amount: number, showDecimals = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(safe);
}

export function formatCompactPrice(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasCents = Math.abs(safe - Math.round(safe)) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(safe);
}

export function generateInvoiceNumber(sequence: number): string {
  const padded = String(sequence).padStart(4, '0');
  return `KS-2026-${padded}`;
}
