export type BillingMode = 'touch' | 'machine' | 'normal' | 'scan';

export type QuantityInputMode = 'DIRECT' | 'PLUS' | 'MINUS';

export interface Category {
  id: string;
  code: string;
  shortCode: string;
  name: string;
  accentBg: string;
  accentText: string;
  hidden?: boolean;
}

export type SellMode = 'direct' | 'recipe' | 'service';

export type ProductGstMode = 'exclusive' | 'inclusive' | 'exempt';

export interface Product {
  id: string;
  businessId?: string;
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
  gstMode?: ProductGstMode;
  taxInclusive?: boolean;
  unit: string;
  stock: number;
  image?: string;
  trackStock?: boolean;
  sellable?: boolean;
  sellMode?: SellMode;
  canMakePortions?: number | null;
  variantLabel?: string;
  hsnCode?: string;
  aliases?: string[];
  pendingSalePrice?: boolean;
  kotSoldOut?: boolean;
  pendingRack?: boolean;
  pendingStockPutAway?: boolean;
  putAwayLocation?: string;
}

export interface Customer {
  id: string;
  businessId?: string;
  name: string;
  phone: string;
  gstin?: string;
  city?: string;
  placeOfSupply?: string;
  type: 'Cash Bill' | 'Retail' | 'Business';
}

export interface IngredientConsumptionSnapshot {
  stockItemId: string;
  stockItemName: string;
  qtyPerPortion: number;
  usageUnit: string;
  wastagePercent: number;
  totalConsumedUsageQty: number;
  totalConsumedStockQty: number;
  stockUnit: string;
  unitCostPaise: number;
  totalCostPaise: number;
}

export interface InvoiceLineConsumptionSnapshot {
  sellMode: SellMode;
  trackStock: boolean;
  capturedAt: string;
  unitCostPaise: number;
  totalCostPaise: number;
  wastagePercent?: number;
  ingredients?: IngredientConsumptionSnapshot[];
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
  gstMode?: ProductGstMode;
  taxInclusive?: boolean;
  categoryId: string;
  sellMode?: SellMode;
  consumptionSnapshot?: InvoiceLineConsumptionSnapshot;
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
  businessId?: string;
  label: string;
  createdAt: string;
  customer: Customer;
  items: CartItem[];
  billDiscount: BillDiscount;
  taxEnabled: boolean;
  roundOffEnabled: boolean;
  note: string;
  stockDeductedOnKot?: boolean;
}

export type CompletedBillStatus = 'Confirmed' | 'Cancelled' | 'Returned';

export interface SplitPaymentBreakdown {
  cash: number;
  upi: number;
  extra: number;
}

export interface CompletedBill {
  id?: string;
  businessId?: string;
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
  splitBreakdown?: SplitPaymentBreakdown;
  note: string;
  modeUsed: BillingMode;
  status?: CompletedBillStatus;
  cancelledAt?: string;
  cancellationReason?: string;
  placeOfSupply?: string;
  originalInvoiceNumber?: string;
  originalInvoiceDate?: string;
  reissuedFromBillId?: string;
  reissuedFromInvoiceNumber?: string;
  reissuedToInvoiceNumber?: string;
  stockDeductedOn?: 'bill_save' | 'kot_confirm';
  stockDeductedOnKot?: boolean;
  negativeStockWarnings?: string[];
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
