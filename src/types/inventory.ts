import { Product, SellMode } from './billing';

export type MarginType = 'percent' | 'flat';

export type ProductStatus = 'active' | 'inactive';

export type StockStatus = 'In Stock' | 'Low Stock' | 'Out of Stock' | 'Negative Stock';

export type GstMode = 'exclusive' | 'inclusive' | 'exempt';

export interface ItemUnitConfig {
  purchaseUnit: string;
  stockUnit: string;
  usageUnit: string;
  /** 1 purchaseUnit = purchaseToStockFactor stockUnits (e.g., 1 box = 12 nos) */
  purchaseToStockFactor: number;
  /** 1 stockUnit = stockToUsageFactor usageUnits (e.g., 1 kg = 1000 g, 1 l = 1000 ml) */
  stockToUsageFactor: number;
}

export interface RecipeIngredient {
  id: string;
  stockItemId: string;
  stockItemName: string;
  qtyPerPortion: number;
  usageUnit: string;
}

export interface ItemRecipe {
  id: string;
  businessId: string;
  itemId: string;
  wastagePercent: number;
  ingredients: RecipeIngredient[];
  portionLabel?: string;
  baseItemId?: string;
  updatedAt: string;
}

export interface ManagedProduct extends Product {
  businessId?: string;
  trackStock: boolean;
  sellable: boolean;
  sellMode: SellMode;
  unitConfig?: ItemUnitConfig;
  recipe?: ItemRecipe;
  isMenuItem?: boolean;
  kotCategory?: string;
  kotCookTimeSec?: number;
  notKotMenuItem?: boolean;
  variantLabel?: string;
  parentRecipeName?: string;
  purchasePrice: number;
  minStock: number;
  brand: string;
  rackNumber: string;
  marginType: MarginType;
  marginValue: number;
  gstMode: GstMode;
  description: string;
  supplierId?: string;
  supplierName?: string;
  status: ProductStatus;
  createdAt: string;
  updatedAt: string;
}

export type StockMovementType =
  | 'Opening Stock'
  | 'Confirmed Purchase'
  | 'Confirmed Sales Invoice'
  | 'Recipe Consumption'
  | 'Sales Return'
  | 'Purchase Return'
  | 'Damage / Loss'
  | 'Wastage / Spoilage'
  | 'Physical Stock Count'
  | 'Stock Adjustment'
  | 'Stock Transfer'
  | 'Cancellation';

export type StockSyncStatus = 'Synced' | 'Pending Sync' | 'Offline Local';

export interface StockMovement {
  id: string;
  businessId?: string;
  invoiceId?: string;
  reference: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  previousQty: number;
  changedQty: number;
  newQty: number;
  unit: string;
  employee: string;
  timestamp: string;
  notes: string;
  reason?: string;
  unitCostPaise?: number;
  totalCostPaise?: number;
  syncStatus: StockSyncStatus;
  reversedMovementId?: string;
  isReversed?: boolean;
}

export interface PhysicalStockCountEntry {
  itemId: string;
  itemName: string;
  stockUnit: string;
  systemQty: number;
  countedQty: number;
  varianceQty: number;
  unitCostPaise: number;
  varianceValuePaise: number;
}

export interface PhysicalStockCountRecord {
  id: string;
  businessId: string;
  reference: string;
  countedAt: string;
  countedBy: string;
  notes: string;
  entries: PhysicalStockCountEntry[];
}

export type OcrMatchAction = 'matched' | 'map_existing' | 'create_new';

export interface OcrLineItem {
  id: string;
  extractedName: string;
  barcode?: string;
  hsnCode?: string;
  quantity: number;
  unit: string;
  purchasePrice: number;
  discountType?: 'percent' | 'amount';
  discountValue?: number;
  gstRate: number;
  gstAmount: number;
  lineTotal: number;
  confidence: 'high' | 'medium' | 'low';
  matchAction: OcrMatchAction;
  matchedProductId?: string;
  lowConfidenceFields: ('name' | 'quantity' | 'qty' | 'purchasePrice' | 'gstRate' | 'lineTotal')[];
  setPricingNow?: boolean;
  salePrice?: number;
  pricingPercent?: number;
  pendingSalePrice?: boolean;
  pendingRack?: boolean;
  pendingStockPutAway?: boolean;
  rackNumber?: string;
  putAwayLocation?: string;
}

export interface OcrInvoiceDraft {
  id?: string;
  sourceMethod: 'camera' | 'upload';
  sourceLabel: string;
  provider?: 'gemini' | 'tesseract';
  vendorId?: string;
  vendorName: string;
  vendorPhone?: string;
  vendorGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  otherCharges?: number;
  attachmentDataUrl?: string;
  items: OcrLineItem[];
  declaredInvoiceTotal: number;
  lowConfidenceHeaderFields: (
    | 'vendorName'
    | 'vendorGstin'
    | 'invoiceNumber'
    | 'invoiceDate'
    | 'declaredInvoiceTotal'
  )[];
}

export interface OcrValidationWarning {
  id: string;
  severity: 'error' | 'warning';
  code:
    | 'DUPLICATE_INVOICE'
    | 'GST_MISMATCH'
    | 'TOTAL_MISMATCH'
    | 'LOW_CONFIDENCE'
    | 'UNMAPPED_ITEM'
    | 'MISSING_FIELD'
    | 'NO_ITEMS';
  message: string;
}

export type PurchasePaymentMode =
  | 'Cash'
  | 'UPI'
  | 'Bank transfer'
  | 'Cheque'
  | 'Card'
  | 'Credit'
  | 'Advance';

export type PurchaseBillStatus = 'Draft' | 'Confirmed' | 'Cancelled';

export type PurchasePaymentStatus = 'Paid' | 'Partial' | 'Pending' | 'Overdue';

export interface PurchaseBillLine {
  id: string;
  productId?: string;
  isNewProduct?: boolean;
  itemName: string;
  barcode: string;
  hsnCode: string;
  qty: number;
  unit: string;
  purchaseRate: number;
  discountType: 'percent' | 'amount';
  discountValue: number;
  gstRate: number;
  taxInclusive: boolean;
  taxableAmount: number;
  gstAmount: number;
  lineTotal: number;
  // Optional immediate pricing setup
  setPricingNow: boolean;
  salePrice?: number;
  pricingPercent?: number;
  profitPerUnit?: number;
  // Pending setup flags
  pendingSalePrice: boolean;
  pendingRack: boolean;
  pendingStockPutAway: boolean;
  rackNumber: string;
  putAwayLocation: string;
}

export interface PurchasePaymentSplit {
  id: string;
  mode: PurchasePaymentMode;
  amount: number;
  referenceNo: string;
  paidAt: string;
  notes?: string;
}

export interface PurchaseBillAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: 'Created' | 'Confirmed' | 'Edited' | 'Payment Recorded' | 'Cancelled' | 'Pending Resolved';
  summary: string;
  reason?: string;
}

export interface PurchaseBill {
  id: string;
  businessId: string;
  vendorId: string;
  vendorName: string;
  vendorPhone: string;
  vendorGstin: string;
  billNumber: string;
  billDate: string;
  entryDate: string;
  dueDate: string;
  notes: string;
  attachmentDataUrl?: string;
  attachmentName?: string;
  source: 'Manual' | 'OCR Gemini' | 'OCR Offline';
  pricingModeUsed: 'margin' | 'markup';
  lines: PurchaseBillLine[];
  subtotal: number;
  discountTotal: number;
  gstTotal: number;
  otherCharges: number;
  roundOff: number;
  grandTotal: number;
  payments: PurchasePaymentSplit[];
  paidAmount: number;
  balanceDue: number;
  status: PurchaseBillStatus;
  paymentStatus: PurchasePaymentStatus;
  cancelledReason?: string;
  cancelledAt?: string;
  auditHistory: PurchaseBillAuditEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface OfflineOcrQueueItem {
  id: string;
  businessId: string;
  createdAt: string;
  sourceMethod?: 'camera' | 'upload';
  sourceLabel?: string;
  provider?: 'gemini' | 'tesseract';
  pages: {
    name: string;
    mimeType: string;
    dataUrl: string;
  }[];
  status: 'Queued' | 'Processed' | 'Failed';
  lastError?: string;
}

