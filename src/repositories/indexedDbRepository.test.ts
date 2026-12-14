import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import {
  LEGACY_BACKUP_STORAGE_KEY,
  LEGACY_REPO_STORAGE_KEY,
  LocalBillingRepository,
  MemoryStorage,
} from './localBillingRepository';
import { ADMIN_SETTINGS_STORAGE_KEY, createDefaultAdminSettings } from '../utils/adminSettings';
import { confirmInvoiceWithStockAtomic } from '../utils/itemRecipeLogic';
import { confirmPurchaseBillAtomic } from '../utils/purchaseBillLogic';
import { StoragePersistenceError } from './types';

function createIsolatedIdbOptions() {
  return {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  };
}

test('IndexedDB refresh persistence: normalized tables + separate blob table survive fresh repository reload', async () => {
  const dexieOptions = createIsolatedIdbOptions();
  const dbName = `ks_test_refresh_${Date.now()}`;
  const bizId = 'biz-ks-electronics';

  const repo1 = new LocalBillingRepository({
    dbName,
    dexieOptions,
    legacyStorage: new MemoryStorage(),
  });
  await repo1.init();

  const itemsBefore = repo1.listItems(bizId);
  assert.ok(itemsBefore.length > 0, 'Seeded items exist');
  const targetItem = itemsBefore[0];
  const initialStock = targetItem.stock;

  // 1. Atomic multi-table invoice + stock + movement + counter write
  await repo1.runAtomicTransactionAsync(bizId, (tx) => {
    const res = confirmInvoiceWithStockAtomic({
      businessId: bizId,
      bill: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        businessId: bizId,
        invoiceNumber: 'KS-2026-0099',
        createdAt: '13 Dec 2026, 09:00 PM',
        customer: { id: 'walkin', name: 'Walk-in', phone: '', type: 'Retail' },
        items: [
          {
            productId: targetItem.id,
            plu: targetItem.plu,
            shortcutCode: targetItem.shortcutCode,
            sku: targetItem.sku,
            barcode: targetItem.barcode,
            name: targetItem.name,
            shortName: targetItem.shortName,
            categoryId: targetItem.categoryId,
            unit: targetItem.unit,
            rate: targetItem.price,
            qty: 2,
            discountPercent: 0,
            taxRate: targetItem.taxRate,
            sellMode: targetItem.sellMode,
          },
        ],
        summary: {
          itemCount: 1,
          totalQty: 2,
          subtotal: targetItem.price * 2,
          lineDiscountTotal: 0,
          billDiscountAmount: 0,
          taxableTotal: targetItem.price * 2,
          taxTotal: 0,
          rawGrandTotal: targetItem.price * 2,
          roundOff: 0,
          grandTotal: targetItem.price * 2,
        },
        billDiscount: { type: 'percent', value: 0 },
        taxEnabled: false,
        paymentMethod: 'UPI',
        amountTendered: targetItem.price * 2,
        changeDue: 0,
        note: 'IDB refresh test',
        modeUsed: 'normal',
        status: 'Confirmed',
      },
      items: tx.getItems(),
      movements: tx.getMovements(),
      featureFlags: repo1.getAdminSettings().businesses[bizId].featureFlags,
      actorName: 'Karthik S.',
      syncStatus: 'Synced',
    });
    tx.saveItems(res.items);
    tx.saveMovements(res.movements);
    tx.saveInvoices([res.bill, ...tx.getInvoices()]);
    tx.saveInvoiceCounter?.(100);
    return res;
  });

  // 2. Save an Offline OCR Queue item with a large image payload -> must go to separate blobs table
  const sampleImageDataUrl = `data:image/jpeg;base64,${'A'.repeat(2048)}`;
  repo1.saveOfflineOcrQueue(bizId, [
    {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
      businessId: bizId,
      createdAt: '2026-12-13T21:00:00.000Z',
      provider: 'gemini',
      status: 'Queued',
      pages: [{ name: 'supplier-bill.jpg', mimeType: 'image/jpeg', dataUrl: sampleImageDataUrl }],
    },
  ]);
  await repo1.flush();

  // Verify directly in Dexie tables that rows are normalized (not a single JSON blob) and blob is separated
  const db1 = repo1.getDexieDb();
  assert.ok(db1, 'Dexie DB should be active');
  const rawBlobs = await db1.blobs.where('businessId').equals(bizId).toArray();
  assert.equal(rawBlobs.length, 1, 'Large OCR image stored in separate blobs table');
  assert.equal(rawBlobs[0].data, sampleImageDataUrl);
  const rawQueueRows = await db1.offlineOcrQueue.where('businessId').equals(bizId).toArray();
  assert.equal(rawQueueRows.length, 1);
  assert.ok(rawQueueRows[0].pages[0].blobId, 'Queue row stores blobId reference instead of inline dataUrl');
  assert.equal(rawQueueRows[0].pages[0].dataUrl, undefined);

  // Close & simulate full page refresh with a brand-new repository instance pointing to the same IndexedDB
  db1.close();

  const repo2 = new LocalBillingRepository({
    dbName,
    dexieOptions,
    legacyStorage: new MemoryStorage(),
  });
  await repo2.init();

  const reloadedItem = repo2.listItems(bizId).find((i) => i.id === targetItem.id);
  assert.equal(reloadedItem?.stock, initialStock - 2, 'Stock deduction persisted across refresh');
  const reloadedInvoice = repo2
    .listInvoices(bizId)
    .find((inv) => inv.invoiceNumber === 'KS-2026-0099');
  assert.ok(reloadedInvoice, 'Invoice persisted across refresh');
  assert.equal(repo2.getInvoiceCounter(bizId), 100, 'Invoice counter persisted across refresh');

  const reloadedOcrQueue = repo2.listOfflineOcrQueue(bizId);
  assert.equal(reloadedOcrQueue.length, 1);
  assert.equal(
    reloadedOcrQueue[0].pages[0].dataUrl,
    sampleImageDataUrl,
    'Blob transparently rehydrated from blobs table after refresh',
  );

  // Verify business isolation in IndexedDB
  assert.equal(
    repo2.listInvoices('biz-ks-supermart').some((i) => i.invoiceNumber === 'KS-2026-0099'),
    false,
  );
  repo2.getDexieDb()?.close();
});

test('IndexedDB rollback on failure: aborted Dexie transaction leaves DB untouched and surfaces non-swallowed storage error with retry', async () => {
  const dexieOptions = createIsolatedIdbOptions();
  const dbName = `ks_test_rollback_${Date.now()}`;
  const bizId = 'biz-ks-electronics';

  let shouldFailCommit = false;
  const repo = new LocalBillingRepository({
    dbName,
    dexieOptions,
    legacyStorage: new MemoryStorage(),
    onBeforeDbCommit: () => {
      if (shouldFailCommit) {
        throw new Error('QuotaExceededError: Simulated disk full during commit');
      }
    },
  });
  await repo.init();

  const observedErrors: (StoragePersistenceError | null)[] = [];
  repo.subscribeStorageError((err) => observedErrors.push(err));

  const initialItems = repo.listItems(bizId);
  const initialBills = repo.listPurchaseBills(bizId);
  const initialLedger = repo.listVendorLedger(bizId);
  const vendor = repo.listVendors(bizId)[0];
  const product = initialItems[0];
  const stockBefore = product.stock;

  // Case 1: Callback throws inside runAtomicTransactionAsync -> both DB and memory stay untouched
  await assert.rejects(
    async () =>
      repo.runAtomicTransactionAsync(bizId, (tx) => {
        const items = tx.getItems();
        items[0].stock += 99;
        tx.saveItems(items);
        throw new Error('Validation failed mid-transaction');
      }),
    /Validation failed mid-transaction/,
  );
  assert.equal(repo.listItems(bizId)[0].stock, stockBefore);

  // Case 2: IndexedDB transaction fails mid-commit (QuotaExceededError) on multi-table Purchase Bill + Stock + Ledger write
  shouldFailCommit = true;
  await assert.rejects(
    async () =>
      repo.runAtomicTransactionAsync(bizId, (tx) => {
        const res = confirmPurchaseBillAtomic({
          input: {
            businessId: bizId,
            vendorId: vendor.id,
            vendorName: vendor.name,
            vendorPhone: vendor.phone,
            vendorGstin: vendor.gstin || '',
            billNumber: 'PB-FAIL-001',
            billDate: '2026-12-13',
            entryDate: '2026-12-13',
            dueDate: '2026-12-28',
            notes: 'Should roll back on quota error',
            source: 'Manual',
            pricingModeUsed: 'margin',
            otherCharges: 0,
            enableRoundOff: true,
            payments: [],
            lines: [
              {
                id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
                productId: product.id,
                itemName: product.name,
                barcode: product.barcode,
                hsnCode: '8471',
                qty: 5,
                unit: product.unit,
                purchaseRate: 1000,
                discountType: 'percent',
                discountValue: 0,
                gstRate: 18,
                taxInclusive: false,
                taxableAmount: 5000,
                gstAmount: 900,
                lineTotal: 5900,
                setPricingNow: false,
                pendingSalePrice: false,
                pendingRack: false,
                pendingStockPutAway: false,
                rackNumber: 'R-01',
                putAwayLocation: 'Main',
              },
            ],
          },
          bills: tx.getPurchaseBills(),
          items: tx.getItems(),
          movements: tx.getMovements(),
          vendorLedger: tx.getVendorLedger(),
          actorName: 'Karthik S.',
        });
        tx.savePurchaseBills(res.bills);
        tx.saveItems(res.items);
        tx.saveMovements(res.movements);
        tx.saveVendorLedger(res.vendorLedger);
        return res;
      }),
    /QuotaExceededError/,
  );

  // Storage error MUST NOT be swallowed
  assert.ok(repo.getLastStorageError(), 'Storage error recorded for blocking UI');
  assert.match(repo.getLastStorageError()!.message, /QuotaExceededError/);
  assert.ok(observedErrors.some((e) => e !== null), 'Subscribers notified of storage failure');

  // Verify IndexedDB rolled back completely (no partial purchase bill, stock unchanged, ledger unchanged)
  const db = repo.getDexieDb()!;
  const dbItem = await db.items.get(product.id);
  const dbBills = await db.purchaseBills.where('businessId').equals(bizId).toArray();
  const dbLedger = await db.vendorLedger.where('businessId').equals(bizId).toArray();
  assert.equal(dbItem?.stock, stockBefore, 'Dexie rolled back item stock');
  assert.equal(dbBills.length, initialBills.length, 'Dexie rolled back purchase bill');
  assert.equal(dbLedger.length, initialLedger.length, 'Dexie rolled back vendor ledger');

  // Case 3: Sync write fails -> keeps data in UI memory, shows blocking error, and Retry Save succeeds once storage is freed!
  repo.saveItem(bizId, { ...product, stock: stockBefore + 7 });
  await assert.rejects(() => repo.flush(), /QuotaExceededError/);
  assert.equal(
    repo.listItems(bizId).find((i) => i.id === product.id)?.stock,
    stockBefore + 7,
    'UI data preserved in memory for retry/export',
  );

  shouldFailCommit = false;
  await repo.retryFailedPersistence();
  assert.equal(repo.getLastStorageError(), null, 'Error cleared after retry succeeded');
  const dbItemAfterRetry = await db.items.get(product.id);
  assert.equal(dbItemAfterRetry?.stock, stockBefore + 7, 'Retry persisted data into IndexedDB');
  db.close();
});

test('One-time migration from legacy localStorage preserves backup until confirmed, and JSON backup export/import restores full DB', async () => {
  const dexieOptions = createIsolatedIdbOptions();
  const dbName = `ks_test_migrate_${Date.now()}`;
  const legacyStorage = new MemoryStorage();

  // Seed legacy localStorage data (v2 single-JSON format + admin settings + OCR image)
  const adminDefaults = createDefaultAdminSettings();
  adminDefaults.businesses['biz-ks-electronics'].businessName = 'Legacy Migrated Electronics';
  legacyStorage.setItem(ADMIN_SETTINGS_STORAGE_KEY, JSON.stringify(adminDefaults));

  const legacyRepoPayload = {
    version: 2,
    businesses: {
      'biz-ks-electronics': {
        businessId: 'biz-ks-electronics',
        items: [
          {
            id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
            businessId: 'biz-ks-electronics',
            plu: '777',
            shortcutCode: 'LM',
            sku: 'LEG-001',
            barcode: '8907777',
            name: 'Legacy Migrated Router',
            shortName: 'Legacy Router',
            tamilName: 'லெகசி ரூட்டர்',
            categoryId: 'network',
            pricePaise: 249900,
            purchasePricePaise: 180000,
            taxRate: 18,
            gstMode: 'exclusive',
            unit: 'Nos',
            stock: 11,
            minStock: 2,
            trackStock: true,
            sellable: true,
            sellMode: 'direct',
            status: 'active',
            createdAt: '2026-12-01',
            updatedAt: '2026-12-01',
          },
        ],
        movements: [],
        invoices: [],
        heldBills: [],
        physicalCounts: [],
        purchaseBills: [],
        vendors: [],
        vendorLedger: [],
        offlineOcrQueue: [
          {
            id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
            businessId: 'biz-ks-electronics',
            createdAt: '2026-12-01T10:00:00.000Z',
            provider: 'gemini',
            status: 'Queued',
            pages: [
              {
                name: 'old.png',
                mimeType: 'image/png',
                dataUrl: 'data:image/png;base64,QUJDREVGRw==',
              },
            ],
          },
        ],
      },
    },
  };
  legacyStorage.setItem(LEGACY_REPO_STORAGE_KEY, JSON.stringify(legacyRepoPayload));

  const repo = new LocalBillingRepository({ dbName, dexieOptions, legacyStorage });
  await repo.init();

  // Verify migration moved data into Dexie tables & split blob into blobs table
  const migratedItems = repo.listItems('biz-ks-electronics');
  assert.equal(migratedItems.length, 1);
  assert.equal(migratedItems[0].name, 'Legacy Migrated Router');
  assert.equal(migratedItems[0].price, 2499);
  assert.equal(
    repo.getAdminSettings().businesses['biz-ks-electronics'].businessName,
    'Legacy Migrated Electronics',
  );
  const migratedBlobs = await repo.inspectRawBlobs('biz-ks-electronics');
  assert.equal(migratedBlobs.length, 1);
  assert.equal(migratedBlobs[0].data, 'data:image/png;base64,QUJDREVGRw==');

  // Verify legacy backup is KEPT until confirmed
  const statusBeforeConfirm = repo.getMigrationStatus();
  assert.equal(statusBeforeConfirm.migratedFromLocalStorage, true);
  assert.equal(statusBeforeConfirm.confirmed, false);
  assert.equal(statusBeforeConfirm.legacyBackupPresent, true);
  assert.ok(legacyStorage.getItem(LEGACY_BACKUP_STORAGE_KEY), 'Backup key kept until confirmed');
  assert.ok(legacyStorage.getItem(LEGACY_REPO_STORAGE_KEY), 'Original key kept until confirmed');

  // Confirm migration -> removes old backup & legacy keys
  await repo.confirmLegacyMigrationAndClearBackup();
  assert.equal(repo.getMigrationStatus().confirmed, true);
  assert.equal(repo.getMigrationStatus().legacyBackupPresent, false);
  assert.equal(legacyStorage.getItem(LEGACY_BACKUP_STORAGE_KEY), null);
  assert.equal(legacyStorage.getItem(LEGACY_REPO_STORAGE_KEY), null);

  // Test JSON Backup Export -> Import into a fresh IndexedDB database
  const exportedJson = await repo.exportBackupJson();
  repo.getDexieDb()?.close();

  const freshRepo = new LocalBillingRepository({
    dbName: `ks_test_restore_${Date.now()}`,
    dexieOptions: createIsolatedIdbOptions(),
    legacyStorage: new MemoryStorage(),
  });
  await freshRepo.init();
  const importSummary = await freshRepo.importBackupJson(exportedJson);
  assert.ok(importSummary.itemCount >= 1);
  assert.equal(
    freshRepo.listItems('biz-ks-electronics')[0].name,
    'Legacy Migrated Router',
  );
  assert.equal(
    freshRepo.getAdminSettings().businesses['biz-ks-electronics'].businessName,
    'Legacy Migrated Electronics',
  );
  freshRepo.getDexieDb()?.close();
});
