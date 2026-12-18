import { BillDiscount, CartItem, Customer } from '../types/billing';
import { PreviewInvoiceData } from '../types/adminSettings';
import {
  QuotationBillDraftPayload,
  QuotationRecord,
  QuotationStatus,
} from '../types/quotation';
import { calculateBillSummary } from './billing';
import { addDaysToDateStr, toIsoDateOnly } from './licenceLogic';
import { generateUuid } from './money';

export function getNextQuotationNumber(quotations: QuotationRecord[]): string {
  let maxSeq = 0;
  for (const q of quotations) {
    const m = q.quotationNumber.match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `QTN-${String(maxSeq + 1).padStart(4, '0')}`;
}

export interface UpsertQuotationInput {
  id?: string;
  businessId: string;
  validUntil?: string;
  customer: Customer;
  items: CartItem[];
  billDiscount: BillDiscount;
  taxEnabled: boolean;
  roundOffEnabled: boolean;
  note: string;
  status?: QuotationStatus;
  actorName: string;
}

/**
 * Creates or updates a Quotation cleanly WITHOUT deducting inventory stock.
 */
export function upsertQuotationRecord(
  list: QuotationRecord[],
  input: UpsertQuotationInput,
): { nextList: QuotationRecord[]; record: QuotationRecord } {
  const cleanItems = input.items.filter((i) => i.qty > 0);
  if (cleanItems.length === 0) {
    throw new Error('Add at least one item to save a quotation.');
  }

  const nowIso = new Date().toISOString();
  const today = toIsoDateOnly(new Date());
  const existing = input.id ? list.find((q) => q.id === input.id) : undefined;
  const summary = calculateBillSummary(
    cleanItems,
    input.billDiscount,
    input.taxEnabled,
    input.roundOffEnabled,
  );

  const record: QuotationRecord = {
    id: existing?.id ?? `qtn-${generateUuid().slice(0, 8)}`,
    businessId: input.businessId,
    quotationNumber: existing?.quotationNumber ?? getNextQuotationNumber(list),
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
    validUntil: input.validUntil?.trim() || addDaysToDateStr(today, 15),
    customer: input.customer,
    items: cleanItems,
    billDiscount: input.billDiscount,
    taxEnabled: input.taxEnabled,
    roundOffEnabled: input.roundOffEnabled,
    note: input.note.trim(),
    summary,
    status: input.status ?? existing?.status ?? 'Draft',
    convertedInvoiceNumber: existing?.convertedInvoiceNumber,
    convertedAt: existing?.convertedAt,
    createdBy: existing?.createdBy ?? input.actorName,
  };

  const nextList = existing
    ? list.map((q) => (q.id === record.id ? record : q))
    : [record, ...list];

  return { nextList, record };
}

export function deleteQuotationRecord(
  list: QuotationRecord[],
  quotationId: string,
): QuotationRecord[] {
  return list.filter((q) => q.id !== quotationId);
}

/**
 * Prepares an editable Bill draft from a Quotation without touching stock or finalized bills.
 * Stock is deducted ONLY when the operator clicks OK / Save Bill in checkout.
 */
export function prepareBillDraftFromQuotation(
  quotation: QuotationRecord,
): QuotationBillDraftPayload {
  if (quotation.items.length === 0) {
    throw new Error('Cannot convert an empty quotation to a bill.');
  }
  return {
    sourceQuotationId: quotation.id,
    sourceQuotationNumber: quotation.quotationNumber,
    businessId: quotation.businessId,
    customer: { ...quotation.customer },
    items: quotation.items.map((item) => ({ ...item })),
    billDiscount: { ...quotation.billDiscount },
    taxEnabled: quotation.taxEnabled,
    roundOffEnabled: quotation.roundOffEnabled,
    note: quotation.note
      ? `${quotation.note} (From ${quotation.quotationNumber})`
      : `Converted from ${quotation.quotationNumber}`,
  };
}

export function markQuotationConverted(
  list: QuotationRecord[],
  quotationId: string,
  invoiceNumber: string,
): QuotationRecord[] {
  const nowIso = new Date().toISOString();
  return list.map((q) =>
    q.id === quotationId
      ? {
          ...q,
          status: 'Converted',
          convertedInvoiceNumber: invoiceNumber,
          convertedAt: nowIso,
          updatedAt: nowIso,
        }
      : q,
  );
}

export function quotationToPreviewInvoiceData(
  quotation: QuotationRecord,
): PreviewInvoiceData {
  return {
    invoiceNumber: quotation.quotationNumber,
    dateTime: `${quotation.createdAt.slice(0, 10)} · Valid till ${quotation.validUntil}`,
    customerName: quotation.customer.name,
    customerPhone: quotation.customer.phone || '',
    customerAddress: quotation.customer.city || '',
    customerGstin: quotation.customer.gstin || '',
    items: quotation.items.map((item) => ({
      ...item,
      hsnSac: '',
      tamilName: item.name,
    })),
    summary: quotation.summary,
    taxEnabled: quotation.taxEnabled,
    paymentMode: 'Quotation Draft',
    paymentStatus: quotation.status === 'Converted' ? 'Paid' : 'Due',
    amountReceived: 0,
    balanceDue: quotation.summary.grandTotal,
    isSamplePreview: false,
  };
}
