import Dexie, { type Table } from 'dexie';
import { AdminSettingsStore } from '../types/adminSettings';
import { HeldBill } from '../types/billing';
import {
  OfflineOcrQueueItem,
  PhysicalStockCountRecord,
  StockMovement,
} from '../types/inventory';
import {
  StoredBlobRecord,
  StoredInvoiceRecord,
  StoredItemRecord,
  StoredPurchaseBillRecord,
  StoredVendorLedgerEntry,
  StoredVendorRecord,
} from './types';

export interface StoredAdminSettingsRow {
  id: 'store';
  store: AdminSettingsStore;
  updatedAt: string;
}

export interface StoredCounterRow {
  businessId: string;
  nextInvoiceSeq: number;
  updatedAt: string;
}

export interface StoredOfflineOcrPageMeta {
  name: string;
  mimeType: string;
  blobId: string;
  /** Inline fallback only if blob was empty */
  dataUrl?: string;
}

export interface StoredOfflineOcrQueueRow extends Omit<OfflineOcrQueueItem, 'pages'> {
  pages: StoredOfflineOcrPageMeta[];
}

export interface StoredMetaRow {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface DexieDbOptions {
  indexedDB?: IDBFactory;
  IDBKeyRange?: typeof IDBKeyRange;
}

export class KsBillingDexieDb extends Dexie {
  adminSettings!: Table<StoredAdminSettingsRow, string>;
  counters!: Table<StoredCounterRow, string>;
  items!: Table<StoredItemRecord, string>;
  movements!: Table<StockMovement, string>;
  invoices!: Table<StoredInvoiceRecord, string>;
  heldBills!: Table<HeldBill, string>;
  physicalCounts!: Table<PhysicalStockCountRecord, string>;
  purchaseBills!: Table<StoredPurchaseBillRecord, string>;
  vendors!: Table<StoredVendorRecord, string>;
  vendorLedger!: Table<StoredVendorLedgerEntry, string>;
  offlineOcrQueue!: Table<StoredOfflineOcrQueueRow, string>;
  blobs!: Table<StoredBlobRecord, string>;
  meta!: Table<StoredMetaRow, string>;

  constructor(dbName = 'ks_billing_idb_v1', options?: DexieDbOptions) {
    super(dbName, options);
    this.version(1).stores({
      adminSettings: 'id',
      counters: 'businessId',
      items: 'id, businessId, barcode, plu, sku',
      movements: 'id, businessId, productId, timestamp',
      invoices: 'id, businessId, invoiceNumber, status',
      heldBills: 'id, businessId, heldAt',
      physicalCounts: 'id, businessId, timestamp',
      purchaseBills: 'id, businessId, vendorId, billNumber, status',
      vendors: 'id, businessId, phone, gstin',
      vendorLedger: 'id, businessId, vendorId, date',
      offlineOcrQueue: 'id, businessId, status, createdAt',
      blobs: 'id, businessId, ownerType, ownerId, createdAt',
      meta: 'key',
    });
  }
}

export function extractBlobsFromOcrQueueItem(
  businessId: string,
  item: OfflineOcrQueueItem,
): { row: StoredOfflineOcrQueueRow; blobs: StoredBlobRecord[] } {
  const blobs: StoredBlobRecord[] = [];
  const pages: StoredOfflineOcrPageMeta[] = (item.pages || []).map((p, idx) => {
    const blobId = `ocr-page-${item.id}-${idx}`;
    if (p.dataUrl) {
      blobs.push({
        id: blobId,
        businessId,
        ownerType: 'ocr_page',
        ownerId: item.id,
        mimeType: p.mimeType,
        fileName: p.name,
        data: p.dataUrl,
        sizeBytes: p.dataUrl.length,
        createdAt: item.createdAt || new Date().toISOString(),
      });
    }
    return {
      name: p.name,
      mimeType: p.mimeType,
      blobId,
    };
  });
  return {
    row: {
      ...item,
      businessId,
      pages,
    },
    blobs,
  };
}

export function hydrateOcrQueueItemFromBlobs(
  row: StoredOfflineOcrQueueRow,
  blobMap: Map<string, StoredBlobRecord>,
): OfflineOcrQueueItem {
  return {
    ...row,
    pages: (row.pages || []).map((p) => {
      const blob = blobMap.get(p.blobId);
      return {
        name: p.name,
        mimeType: p.mimeType,
        dataUrl: blob?.data ?? p.dataUrl ?? '',
      };
    }),
  };
}

export function extractBlobFromPurchaseBill(
  businessId: string,
  bill: StoredPurchaseBillRecord,
): { row: StoredPurchaseBillRecord; blob: StoredBlobRecord | null } {
  if (!bill.attachmentDataUrl || bill.attachmentDataUrl.startsWith('blob-ref:')) {
    return { row: bill, blob: null };
  }
  const blobId = `purchase-bill-photo-${bill.id}`;
  const blob: StoredBlobRecord = {
    id: blobId,
    businessId,
    ownerType: 'purchase_bill_photo',
    ownerId: bill.id,
    mimeType: 'application/octet-stream',
    fileName: bill.attachmentName || `${bill.billNumber || bill.id}.photo`,
    data: bill.attachmentDataUrl,
    sizeBytes: bill.attachmentDataUrl.length,
    createdAt: bill.updatedAt || new Date().toISOString(),
  };
  return {
    row: {
      ...bill,
      attachmentDataUrl: `blob-ref:${blobId}`,
    },
    blob,
  };
}

export function hydratePurchaseBillFromBlobs(
  row: StoredPurchaseBillRecord,
  blobMap: Map<string, StoredBlobRecord>,
): StoredPurchaseBillRecord {
  if (row.attachmentDataUrl && row.attachmentDataUrl.startsWith('blob-ref:')) {
    const blobId = row.attachmentDataUrl.slice('blob-ref:'.length);
    const blob = blobMap.get(blobId);
    return {
      ...row,
      attachmentDataUrl: blob?.data ?? '',
    };
  }
  return row;
}
