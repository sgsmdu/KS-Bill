import { Product } from './billing';

export type MarginType = 'percent' | 'flat';

export type ProductStatus = 'active' | 'inactive';

export type StockStatus = 'In Stock' | 'Low Stock' | 'Out of Stock';

export type GstMode = 'exclusive' | 'inclusive' | 'exempt';

export interface ManagedProduct extends Product {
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
  | 'Sales Return'
  | 'Purchase Return'
  | 'Damage / Loss'
  | 'Stock Adjustment'
  | 'Stock Transfer'
  | 'Cancellation';

export type StockSyncStatus = 'Synced' | 'Pending Sync' | 'Offline Local';

export interface StockMovement {
  id: string;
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
  syncStatus: StockSyncStatus;
  reversedMovementId?: string;
  isReversed?: boolean;
}

export type OcrMatchAction = 'matched' | 'map_existing' | 'create_new';

export interface OcrLineItem {
  id: string;
  extractedName: string;
  quantity: number;
  unit: string;
  purchasePrice: number;
  gstRate: number;
  gstAmount: number;
  lineTotal: number;
  confidence: 'high' | 'medium' | 'low';
  matchAction: OcrMatchAction;
  matchedProductId?: string;
  lowConfidenceFields: ('name' | 'quantity' | 'purchasePrice' | 'gstRate')[];
}

export interface OcrInvoiceDraft {
  sourceMethod: 'camera' | 'upload';
  sourceLabel: string;
  vendorId?: string;
  vendorName: string;
  vendorGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  items: OcrLineItem[];
  declaredInvoiceTotal: number;
  lowConfidenceHeaderFields: ('vendorName' | 'vendorGstin' | 'invoiceNumber' | 'invoiceDate' | 'declaredInvoiceTotal')[];
}

export interface OcrValidationWarning {
  id: string;
  severity: 'error' | 'warning';
  code: 'DUPLICATE_INVOICE' | 'GST_MISMATCH' | 'TOTAL_MISMATCH' | 'LOW_CONFIDENCE' | 'UNMAPPED_ITEM';
  message: string;
}
