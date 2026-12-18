import { QuotationRecord } from '../types/quotation';
import { StorageLike } from './platformStore';

export const QUOTATION_BUCKET_KEY_PREFIX = 'ks_billing_quotations_v1';

export function loadQuotationsForBusiness(
  businessId: string,
  storage?: StorageLike,
): QuotationRecord[] {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(`${QUOTATION_BUCKET_KEY_PREFIX}:${businessId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (q): q is QuotationRecord =>
        Boolean(q) &&
        typeof q === 'object' &&
        (q as QuotationRecord).businessId === businessId,
    );
  } catch {
    return [];
  }
}

export function saveQuotationsForBusiness(
  businessId: string,
  quotations: QuotationRecord[],
  storage?: StorageLike,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const scoped = quotations
      .filter((q) => !q.businessId || q.businessId === businessId)
      .map((q) => ({ ...q, businessId }));
    store?.setItem(`${QUOTATION_BUCKET_KEY_PREFIX}:${businessId}`, JSON.stringify(scoped));
  } catch {
    // Ignore storage quota errors
  }
}
