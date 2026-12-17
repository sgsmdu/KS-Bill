import { PartnerBusinessBucket } from '../types/partner';
import { createDefaultPartnerBucket } from '../utils/partnerLogic';

export interface PartnerStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const PARTNER_BUCKET_KEY_PREFIX = 'ks_billing_partner_v1';

export function loadPartnerBucket(
  businessId: string,
  storage?: PartnerStorageLike,
): PartnerBusinessBucket {
  const defaults = createDefaultPartnerBucket(businessId);
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(`${PARTNER_BUCKET_KEY_PREFIX}:${businessId}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PartnerBusinessBucket>;

    return {
      businessId,
      shareMode: parsed.shareMode === 'manual' ? 'manual' : 'capital_ratio',
      partners: Array.isArray(parsed.partners)
        ? parsed.partners
            .filter((p) => !p.businessId || p.businessId === businessId)
            .map((p) => ({ ...p, businessId }))
        : [],
      ledger: Array.isArray(parsed.ledger)
        ? parsed.ledger
            .filter((l) => !l.businessId || l.businessId === businessId)
            .map((l) => ({ ...l, businessId }))
        : [],
      history: Array.isArray(parsed.history)
        ? parsed.history
            .filter((h) => !h.businessId || h.businessId === businessId)
            .map((h) => ({ ...h, businessId }))
        : [],
      distributions: Array.isArray(parsed.distributions)
        ? parsed.distributions
            .filter((d) => !d.businessId || d.businessId === businessId)
            .map((d) => ({ ...d, businessId }))
        : [],
    };
  } catch {
    return defaults;
  }
}

export function savePartnerBucket(
  businessId: string,
  bucket: PartnerBusinessBucket,
  storage?: PartnerStorageLike,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const scoped: PartnerBusinessBucket = {
      businessId,
      shareMode: bucket.shareMode,
      partners: bucket.partners.map((p) => ({ ...p, businessId })),
      ledger: bucket.ledger.map((l) => ({ ...l, businessId })),
      history: bucket.history.map((h) => ({ ...h, businessId })),
      distributions: bucket.distributions.map((d) => ({ ...d, businessId })),
    };
    store?.setItem(`${PARTNER_BUCKET_KEY_PREFIX}:${businessId}`, JSON.stringify(scoped));
  } catch {
    // Ignore storage errors in restricted environments
  }
}
