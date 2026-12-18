import { BillDiscount, BillSummary, CartItem, Customer } from './billing';

export type QuotationStatus = 'Draft' | 'Sent' | 'Accepted' | 'Converted' | 'Expired';

export interface QuotationRecord {
  id: string;
  businessId: string;
  quotationNumber: string;
  createdAt: string;
  updatedAt: string;
  validUntil: string;
  customer: Customer;
  items: CartItem[];
  billDiscount: BillDiscount;
  taxEnabled: boolean;
  roundOffEnabled: boolean;
  note: string;
  summary: BillSummary;
  status: QuotationStatus;
  convertedInvoiceNumber?: string;
  convertedAt?: string;
  createdBy: string;
}

export interface QuotationBillDraftPayload {
  sourceQuotationId: string;
  sourceQuotationNumber: string;
  businessId: string;
  customer: Customer;
  items: CartItem[];
  billDiscount: BillDiscount;
  taxEnabled: boolean;
  roundOffEnabled: boolean;
  note: string;
}
