export type BillingMode = 'touch' | 'machine' | 'normal' | 'scan';

export type QuantityInputMode = 'DIRECT' | 'PLUS' | 'MINUS';

export interface Category {
  id: string;
  code: string;
  shortCode: string;
  name: string;
  accentBg: string;
  accentText: string;
}

export interface Product {
  id: string;
  plu: string;
  shortcutCode: string;
  sku: string;
  barcode: string;
  name: string;
  shortName: string;
  tamilName: string;
  categoryId: string;
  price: number;
  taxRate: number;
  unit: string;
  stock: number;
  image?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  gstin?: string;
  city?: string;
  type: 'Cash Bill' | 'Retail' | 'Business';
}

export interface CartItem {
  productId: string;
  plu: string;
  shortcutCode: string;
  sku: string;
  barcode: string;
  name: string;
  shortName: string;
  unit: string;
  rate: number;
  qty: number;
  discountPercent: number;
  taxRate: number;
  categoryId: string;
}

export interface BillDiscount {
  type: 'percent' | 'flat';
  value: number;
}

export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Split' | 'Credit';

export interface LineMetrics {
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface BillSummary {
  itemCount: number;
  totalQty: number;
  subtotal: number;
  lineDiscountTotal: number;
  billDiscountAmount: number;
  taxableTotal: number;
  taxTotal: number;
  rawGrandTotal: number;
  roundOff: number;
  grandTotal: number;
}

export interface HeldBill {
  id: string;
  label: string;
  createdAt: string;
  customer: Customer;
  items: CartItem[];
  billDiscount: BillDiscount;
  taxEnabled: boolean;
  roundOffEnabled: boolean;
  note: string;
}

export interface CompletedBill {
  invoiceNumber: string;
  createdAt: string;
  customer: Customer;
  items: CartItem[];
  summary: BillSummary;
  billDiscount: BillDiscount;
  taxEnabled: boolean;
  paymentMethod: PaymentMethod;
  amountTendered: number;
  changeDue: number;
  note: string;
  modeUsed: BillingMode;
}

export interface ScanLogEntry {
  id: string;
  timestamp: string;
  rawCode: string;
  status: 'added' | 'not_found';
  productName?: string;
  qtyAdded?: number;
  unitPrice?: number;
}
