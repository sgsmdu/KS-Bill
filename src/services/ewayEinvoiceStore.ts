import {
  EwayEinvoiceBusinessBucket,
  InvoiceComplianceMeta,
} from '../types/ewayEinvoice';
import { StorageLike } from './platformStore';

export const EWAY_EINVOICE_BUCKET_KEY_PREFIX = 'ks_billing_eway_irn_v1';

export function createDefaultInvoiceComplianceMeta(
  businessId: string,
  invoiceNumber: string,
): InvoiceComplianceMeta {
  return {
    businessId,
    invoiceNumber,
    docType: 'INV',
    transportMode: 'Road',
    vehicleNo: '',
    transporterId: '',
    transporterName: '',
    distanceKm: 0,
    irn: '',
    ackNo: '',
    ackDate: '',
    qrPayload: '',
    updatedAt: '',
  };
}

export function createDefaultEwayEinvoiceBucket(
  businessId: string,
): EwayEinvoiceBusinessBucket {
  return {
    businessId,
    metaByInvoiceNumber: {},
  };
}

export function loadEwayEinvoiceBucket(
  businessId: string,
  storage?: StorageLike,
): EwayEinvoiceBusinessBucket {
  const defaults = createDefaultEwayEinvoiceBucket(businessId);
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(`${EWAY_EINVOICE_BUCKET_KEY_PREFIX}:${businessId}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<EwayEinvoiceBusinessBucket>;
    const rawMap = parsed?.metaByInvoiceNumber;
    if (!rawMap || typeof rawMap !== 'object') return defaults;

    const scopedMap: Record<string, InvoiceComplianceMeta> = {};
    for (const [invNo, entry] of Object.entries(rawMap)) {
      if (!entry || (entry.businessId && entry.businessId !== businessId)) continue;
      scopedMap[invNo] = {
        ...createDefaultInvoiceComplianceMeta(businessId, invNo),
        ...entry,
        businessId,
        invoiceNumber: invNo,
      };
    }

    return {
      businessId,
      metaByInvoiceNumber: scopedMap,
    };
  } catch {
    return defaults;
  }
}

export function saveEwayEinvoiceBucket(
  businessId: string,
  bucket: EwayEinvoiceBusinessBucket,
  storage?: StorageLike,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const scopedMap: Record<string, InvoiceComplianceMeta> = {};
    for (const [invNo, entry] of Object.entries(bucket.metaByInvoiceNumber)) {
      scopedMap[invNo] = { ...entry, businessId, invoiceNumber: invNo };
    }
    const payload: EwayEinvoiceBusinessBucket = {
      businessId,
      metaByInvoiceNumber: scopedMap,
    };
    store?.setItem(`${EWAY_EINVOICE_BUCKET_KEY_PREFIX}:${businessId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage restriction errors
  }
}
