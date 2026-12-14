import { AdminSettingsStore, BusinessFeatureFlags } from '../types/adminSettings';
import { CompletedBill, HeldBill } from '../types/billing';
import { VendorLedgerEntry, VendorRecord } from '../types/directory';
import {
  ManagedProduct,
  OfflineOcrQueueItem,
  PhysicalStockCountRecord,
  PurchaseBill,
  PurchaseBillLine,
  PurchasePaymentSplit,
  StockMovement,
} from '../types/inventory';

/**
 * Storage-boundary representations use integer paise for all monetary values.
 * Every record has a mandatory businessId and UUID id.
 */
export interface StoredItemRecord extends Omit<ManagedProduct, 'price' | 'purchasePrice'> {
  id: string;
  businessId: string;
  pricePaise: number;
  purchasePricePaise: number;
}

export interface StoredInvoiceRecord
  extends Omit<CompletedBill, 'summary' | 'amountTendered' | 'changeDue' | 'items'> {
  id: string;
  businessId: string;
  amountTenderedPaise: number;
  changeDuePaise: number;
  summaryPaise: {
    itemCount: number;
    totalQty: number;
    subtotalPaise: number;
    lineDiscountTotalPaise: number;
    billDiscountAmountPaise: number;
    taxableTotalPaise: number;
    taxTotalPaise: number;
    rawGrandTotalPaise: number;
    roundOffPaise: number;
    grandTotalPaise: number;
  };
  items: (Omit<CompletedBill['items'][number], 'rate'> & { ratePaise: number })[];
}

export interface StoredPurchaseBillLine
  extends Omit<
    PurchaseBillLine,
    | 'purchaseRate'
    | 'taxableAmount'
    | 'gstAmount'
    | 'lineTotal'
    | 'salePrice'
    | 'profitPerUnit'
  > {
  purchaseRatePaise: number;
  taxableAmountPaise: number;
  gstAmountPaise: number;
  lineTotalPaise: number;
  salePricePaise?: number;
  profitPerUnitPaise?: number;
}

export interface StoredPurchasePaymentSplit extends Omit<PurchasePaymentSplit, 'amount'> {
  amountPaise: number;
}

export interface StoredPurchaseBillRecord
  extends Omit<
    PurchaseBill,
    | 'lines'
    | 'payments'
    | 'subtotal'
    | 'discountTotal'
    | 'gstTotal'
    | 'otherCharges'
    | 'roundOff'
    | 'grandTotal'
    | 'paidAmount'
    | 'balanceDue'
  > {
  id: string;
  businessId: string;
  lines: StoredPurchaseBillLine[];
  payments: StoredPurchasePaymentSplit[];
  subtotalPaise: number;
  discountTotalPaise: number;
  gstTotalPaise: number;
  otherChargesPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  paidAmountPaise: number;
  balanceDuePaise: number;
}

export interface StoredVendorRecord extends Omit<VendorRecord, 'openingBalance'> {
  id: string;
  businessId: string;
  openingBalancePaise: number;
}

export interface StoredVendorLedgerEntry extends Omit<VendorLedgerEntry, 'credit' | 'debit'> {
  id: string;
  businessId: string;
  creditPaise: number;
  debitPaise: number;
}

export interface BusinessDataSnapshot {
  businessId: string;
  items: ManagedProduct[];
  movements: StockMovement[];
  invoices: CompletedBill[];
  heldBills: HeldBill[];
  physicalCounts: PhysicalStockCountRecord[];
  purchaseBills: PurchaseBill[];
  vendors: VendorRecord[];
  vendorLedger: VendorLedgerEntry[];
  offlineOcrQueue: OfflineOcrQueueItem[];
}

export interface StoredBlobRecord {
  id: string;
  businessId: string;
  ownerType: 'ocr_page' | 'purchase_bill_photo';
  ownerId: string;
  mimeType: string;
  fileName: string;
  data: string;
  sizeBytes: number;
  createdAt: string;
}

export interface StoragePersistenceError {
  operation: string;
  message: string;
  timestamp: string;
  businessId?: string;
}

export interface StorageUsageInfo {
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number;
  persisted: boolean | null;
  estimatedFromRecords: boolean;
  tableCounts: {
    items: number;
    invoices: number;
    purchaseBills: number;
    movements: number;
    vendors: number;
    blobs: number;
  };
  blobBytes: number;
}

export interface MigrationStatusInfo {
  migratedFromLocalStorage: boolean;
  migratedAt?: string;
  confirmed: boolean;
  legacyBackupPresent: boolean;
}

export interface AtomicTransactionContext {
  getItems(): ManagedProduct[];
  saveItems(items: ManagedProduct[]): void;
  getMovements(): StockMovement[];
  saveMovements(movements: StockMovement[]): void;
  getInvoices(): CompletedBill[];
  saveInvoices(invoices: CompletedBill[]): void;
  getInvoiceCounter?(): number;
  saveInvoiceCounter?(nextSeq: number): void;
  getPhysicalCounts(): PhysicalStockCountRecord[];
  savePhysicalCounts(records: PhysicalStockCountRecord[]): void;
  getPurchaseBills(): PurchaseBill[];
  savePurchaseBills(bills: PurchaseBill[]): void;
  getVendors(): VendorRecord[];
  saveVendors(vendors: VendorRecord[]): void;
  getVendorLedger(): VendorLedgerEntry[];
  saveVendorLedger(entries: VendorLedgerEntry[]): void;
}

export interface IKsBillingRepository {
  init(): Promise<void>;
  flush(): Promise<void>;

  getAdminSettings(): AdminSettingsStore;
  saveAdminSettings(settings: AdminSettingsStore): void;
  updateBusinessFeatureFlags(
    businessId: string,
    patch: Partial<BusinessFeatureFlags>,
  ): AdminSettingsStore;

  getInvoiceCounter(businessId: string): number;
  saveInvoiceCounter(businessId: string, nextSeq: number): number;

  listItems(businessId: string): ManagedProduct[];
  saveItem(businessId: string, item: ManagedProduct): ManagedProduct;
  saveItems(businessId: string, items: ManagedProduct[]): ManagedProduct[];
  bulkUpdateSellable(
    businessId: string,
    itemIds: string[],
    update: {
      sellable: boolean;
      price?: number;
      marginType?: 'percent' | 'flat';
      marginValue?: number;
      categoryId?: string;
    },
  ): ManagedProduct[];

  listMovements(businessId: string): StockMovement[];
  saveMovements(businessId: string, movements: StockMovement[]): StockMovement[];

  listInvoices(businessId: string): CompletedBill[];
  saveInvoices(businessId: string, invoices: CompletedBill[]): CompletedBill[];

  listHeldBills(businessId: string): HeldBill[];
  saveHeldBills(businessId: string, heldBills: HeldBill[]): HeldBill[];

  listPhysicalCounts(businessId: string): PhysicalStockCountRecord[];
  savePhysicalCounts(
    businessId: string,
    counts: PhysicalStockCountRecord[],
  ): PhysicalStockCountRecord[];

  listPurchaseBills(businessId: string): PurchaseBill[];
  savePurchaseBills(businessId: string, bills: PurchaseBill[]): PurchaseBill[];

  listVendors(businessId: string): VendorRecord[];
  saveVendors(businessId: string, vendors: VendorRecord[]): VendorRecord[];

  listVendorLedger(businessId: string): VendorLedgerEntry[];
  saveVendorLedger(businessId: string, entries: VendorLedgerEntry[]): VendorLedgerEntry[];

  listOfflineOcrQueue(businessId: string): OfflineOcrQueueItem[];
  saveOfflineOcrQueue(businessId: string, items: OfflineOcrQueueItem[]): OfflineOcrQueueItem[];

  /**
   * Executes a multi-table mutation atomically for a single business.
   * If `work` throws, all staged mutations are rolled back and storage is untouched.
   */
  runAtomicTransaction<T>(
    businessId: string,
    work: (tx: AtomicTransactionContext) => T,
  ): T;

  /**
   * Async variant that awaits the real IndexedDB multi-table Dexie transaction.
   * Rolls back both IndexedDB and in-memory state if `work` or IndexedDB fails.
   */
  runAtomicTransactionAsync<T>(
    businessId: string,
    work: (tx: AtomicTransactionContext) => T,
  ): Promise<T>;

  /** Storage error visibility — never swallow storage failures. */
  getLastStorageError(): StoragePersistenceError | null;
  subscribeStorageError(listener: (err: StoragePersistenceError | null) => void): () => void;
  retryFailedPersistence(): Promise<void>;

  /** Storage usage, persistence, migration, and full JSON backup export/import. */
  getStorageUsage(): Promise<StorageUsageInfo>;
  requestPersistentStorage(): Promise<boolean | null>;
  getMigrationStatus(): MigrationStatusInfo;
  confirmLegacyMigrationAndClearBackup(): Promise<void>;
  exportBackupJson(): Promise<string>;
  importBackupJson(jsonText: string): Promise<{
    businessCount: number;
    itemCount: number;
    invoiceCount: number;
    purchaseBillCount: number;
  }>;

  /** Inspects raw storage records (in integer paise) for verification/tests. */
  inspectRawStoredItems(businessId: string): StoredItemRecord[];
  inspectRawStoredInvoices(businessId: string): StoredInvoiceRecord[];
  inspectRawStoredPurchaseBills(businessId: string): StoredPurchaseBillRecord[];
  inspectRawBlobs(businessId: string): Promise<StoredBlobRecord[]>;
}
