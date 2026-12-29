import { KsBillingDexieDb } from '../repositories/ksBillingDb';
import { countPdfPagesInBuffer } from '../utils/vendorBillImporter';

export interface VendorBillPreviewHandle {
  blobId: string;
  businessId: string;
  fileName: string;
  mimeType: string;
  kind: 'pdf' | 'image';
  sizeBytes: number;
  pageCount: number;
  objectUrl: string;
  storedInIndexedDb: boolean;
}

const memoryBlobStore = new Map<
  string,
  { blob: Blob; mimeType: string; fileName: string; pageCount: number }
>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function fileToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] || fallbackMime || 'application/octet-stream';
  const binary = atob(b64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Stores uploaded Invoice PDF or Image purely in IndexedDB (`KsBillingDexieDb.blobs`) +
 * in-memory `URL.createObjectURL` — never stores raw file payloads in web local storage.
 */
export async function storeVendorBillPreviewFile(
  file: File | Blob,
  params: { businessId: string; fileName: string; mimeType?: string },
): Promise<VendorBillPreviewHandle> {
  const mimeType =
    params.mimeType ||
    (file instanceof File ? file.type : '') ||
    (params.fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png');
  const isPdf =
    mimeType === 'application/pdf' || params.fileName.toLowerCase().endsWith('.pdf');
  const kind: 'pdf' | 'image' = isPdf ? 'pdf' : 'image';

  let pageCount = 1;
  if (isPdf && typeof file.arrayBuffer === 'function') {
    const buf = await file.arrayBuffer();
    pageCount = countPdfPagesInBuffer(new Uint8Array(buf));
  }

  const blobId = `vb-preview-${params.businessId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  memoryBlobStore.set(blobId, {
    blob: file,
    mimeType,
    fileName: params.fileName,
    pageCount,
  });

  let storedInIndexedDb = false;
  if (hasIndexedDb()) {
    try {
      const db = new KsBillingDexieDb();
      const dataUrl = await fileToDataUrl(file);
      await db.blobs.put({
        id: blobId,
        businessId: params.businessId,
        ownerType: 'purchase_bill_photo',
        ownerId: params.fileName,
        mimeType,
        fileName: params.fileName,
        data: dataUrl,
        sizeBytes: file.size,
        createdAt: new Date().toISOString(),
      });
      storedInIndexedDb = true;
    } catch {
      // Memory + ObjectURL fallback remains active if IndexedDB is blocked
    }
  }

  const objectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(file)
      : '';

  return {
    blobId,
    businessId: params.businessId,
    fileName: params.fileName,
    mimeType,
    kind,
    sizeBytes: file.size,
    pageCount,
    objectUrl,
    storedInIndexedDb,
  };
}

export async function loadVendorBillPreviewObjectUrl(
  blobId: string,
): Promise<string | null> {
  const mem = memoryBlobStore.get(blobId);
  if (mem && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(mem.blob);
  }
  if (!hasIndexedDb()) return null;
  try {
    const db = new KsBillingDexieDb();
    const rec = await db.blobs.get(blobId);
    if (!rec?.data) return null;
    const blob = dataUrlToBlob(rec.data, rec.mimeType);
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(blob);
    }
  } catch {
    return null;
  }
  return null;
}

export async function releaseVendorBillPreview(
  handle: VendorBillPreviewHandle | null | undefined,
): Promise<void> {
  if (!handle) return;
  if (
    handle.objectUrl &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    try {
      URL.revokeObjectURL(handle.objectUrl);
    } catch {
      // ignore
    }
  }
  memoryBlobStore.delete(handle.blobId);
  if (handle.storedInIndexedDb && hasIndexedDb()) {
    try {
      const db = new KsBillingDexieDb();
      await db.blobs.delete(handle.blobId);
    } catch {
      // ignore
    }
  }
}
