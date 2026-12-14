import { INITIAL_CUSTOMERS } from '../data/catalog';
import {
  createInitialManagedProducts,
  createInitialStockMovements,
  createInitialVendorLedger,
  createInitialVendorRecords,
} from '../data/sampleModules';
import { AdminSettingsStore, BusinessFeatureFlags } from '../types/adminSettings';
import { CompletedBill, HeldBill } from '../types/billing';
import { VendorLedgerEntry, VendorRecord } from '../types/directory';
import {
  ManagedProduct,
  OfflineOcrQueueItem,
  PhysicalStockCountRecord,
  PurchaseBill,
  StockMovement,
} from '../types/inventory';
import {
  ADMIN_SETTINGS_STORAGE_KEY,
  createDefaultAdminSettings,
  loadAdminSettings,
} from '../utils/adminSettings';
import { addProductToCart, calculateBillSummary } from '../utils/billing';
import { computeSellingPriceFromMargin, roundMoney } from '../utils/inventoryLogic';
import { normalizeItemUnitConfig } from '../utils/itemRecipeLogic';
import { generateUuid, isValidUuid, paiseToRupees, rupeesToPaise } from '../utils/money';
import {
  DexieDbOptions,
  extractBlobFromPurchaseBill,
  extractBlobsFromOcrQueueItem,
  hydrateOcrQueueItemFromBlobs,
  hydratePurchaseBillFromBlobs,
  KsBillingDexieDb,
} from './ksBillingDb';
import {
  AtomicTransactionContext,
  IKsBillingRepository,
  MigrationStatusInfo,
  StoragePersistenceError,
  StorageUsageInfo,
  StoredBlobRecord,
  StoredInvoiceRecord,
  StoredItemRecord,
  StoredPurchaseBillRecord,
  StoredVendorLedgerEntry,
  StoredVendorRecord,
} from './types';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

interface StoredBusinessBucket {
  businessId: string;
  items: StoredItemRecord[];
  movements: StockMovement[];
  invoices: StoredInvoiceRecord[];
  heldBills: HeldBill[];
  physicalCounts: PhysicalStockCountRecord[];
  purchaseBills: StoredPurchaseBillRecord[];
  vendors: StoredVendorRecord[];
  vendorLedger: StoredVendorLedgerEntry[];
  offlineOcrQueue: OfflineOcrQueueItem[];
}

interface RepositoryRootState {
  version: 2;
  businesses: Record<string, StoredBusinessBucket>;
}

export const LEGACY_REPO_STORAGE_KEY = 'ks_billing_repo_paise_v2';
export const LEGACY_BACKUP_STORAGE_KEY = 'ks_billing_legacy_backup_v2';
const MIGRATION_META_KEY = 'migration_v2_localstorage';

export interface LocalBillingRepositoryOptions {
  /** Optional legacy localStorage-compatible store used ONLY for one-time migration & backup cleanup */
  legacyStorage?: StorageLike;
  /** Custom IndexedDB database name (useful for isolated tests) */
  dbName?: string;
  /** Optional fake-indexeddb / custom IDBFactory options for tests */
  dexieOptions?: DexieDbOptions;
  /** Disable IndexedDB completely (in-memory only fallback) */
  disableIndexedDb?: boolean;
  /** Optional test hook invoked inside the Dexie rw transaction before completion (for rollback tests) */
  onBeforeDbCommit?: (operation: string) => void | Promise<void>;
}

function deterministicUuid(namespaceHex: string, seedNumber: number): string {
  const tail = Math.abs(Math.floor(seedNumber)).toString(16).padStart(12, '0').slice(-12);
  return `${namespaceHex.slice(0, 8)}-0000-4000-8000-${tail}`;
}

function toStoredItem(businessId: string, item: ManagedProduct): StoredItemRecord {
  const { price, purchasePrice, ...rest } = item;
  const id = isValidUuid(item.id) ? item.id : generateUuid();
  const unitConfig = normalizeItemUnitConfig(item.unit, item.unitConfig);
  return {
    ...rest,
    id,
    businessId,
    unit: unitConfig.stockUnit,
    unitConfig,
    recipe: item.recipe
      ? {
          ...item.recipe,
          id: isValidUuid(item.recipe.id) ? item.recipe.id : generateUuid(),
          businessId,
          itemId: id,
        }
      : undefined,
    pricePaise: rupeesToPaise(price),
    purchasePricePaise: rupeesToPaise(purchasePrice),
  };
}

function fromStoredItem(stored: StoredItemRecord): ManagedProduct {
  const { pricePaise, purchasePricePaise, ...rest } = stored;
  return {
    ...rest,
    price: paiseToRupees(pricePaise),
    purchasePrice: paiseToRupees(purchasePricePaise),
  };
}

function toStoredInvoice(businessId: string, bill: CompletedBill): StoredInvoiceRecord {
  const { summary, amountTendered, changeDue, items, ...rest } = bill;
  const id = bill.id && isValidUuid(bill.id) ? bill.id : generateUuid();
  return {
    ...rest,
    id,
    businessId,
    status: bill.status ?? 'Confirmed',
    amountTenderedPaise: rupeesToPaise(amountTendered),
    changeDuePaise: rupeesToPaise(changeDue),
    summaryPaise: {
      itemCount: summary.itemCount,
      totalQty: summary.totalQty,
      subtotalPaise: rupeesToPaise(summary.subtotal),
      lineDiscountTotalPaise: rupeesToPaise(summary.lineDiscountTotal),
      billDiscountAmountPaise: rupeesToPaise(summary.billDiscountAmount),
      taxableTotalPaise: rupeesToPaise(summary.taxableTotal),
      taxTotalPaise: rupeesToPaise(summary.taxTotal),
      rawGrandTotalPaise: rupeesToPaise(summary.rawGrandTotal),
      roundOffPaise: rupeesToPaise(summary.roundOff),
      grandTotalPaise: rupeesToPaise(summary.grandTotal),
    },
    items: items.map(({ rate, ...lineRest }) => ({
      ...lineRest,
      ratePaise: rupeesToPaise(rate),
    })),
  };
}

function fromStoredInvoice(stored: StoredInvoiceRecord): CompletedBill {
  const { summaryPaise, amountTenderedPaise, changeDuePaise, items, ...rest } = stored;
  return {
    ...rest,
    amountTendered: paiseToRupees(amountTenderedPaise),
    changeDue: paiseToRupees(changeDuePaise),
    summary: {
      itemCount: summaryPaise.itemCount,
      totalQty: summaryPaise.totalQty,
      subtotal: paiseToRupees(summaryPaise.subtotalPaise),
      lineDiscountTotal: paiseToRupees(summaryPaise.lineDiscountTotalPaise),
      billDiscountAmount: paiseToRupees(summaryPaise.billDiscountAmountPaise),
      taxableTotal: paiseToRupees(summaryPaise.taxableTotalPaise),
      taxTotal: paiseToRupees(summaryPaise.taxTotalPaise),
      rawGrandTotal: paiseToRupees(summaryPaise.rawGrandTotalPaise),
      roundOff: paiseToRupees(summaryPaise.roundOffPaise),
      grandTotal: paiseToRupees(summaryPaise.grandTotalPaise),
    },
    items: items.map(({ ratePaise, ...lineRest }) => ({
      ...lineRest,
      rate: paiseToRupees(ratePaise),
    })),
  };
}

function toStoredPurchaseBill(businessId: string, bill: PurchaseBill): StoredPurchaseBillRecord {
  const {
    lines,
    payments,
    subtotal,
    discountTotal,
    gstTotal,
    otherCharges,
    roundOff,
    grandTotal,
    paidAmount,
    balanceDue,
    ...rest
  } = bill;
  const id = isValidUuid(bill.id) ? bill.id : generateUuid();
  return {
    ...rest,
    id,
    businessId,
    lines: lines.map((line) => {
      const {
        purchaseRate,
        taxableAmount,
        gstAmount,
        lineTotal,
        salePrice,
        profitPerUnit,
        ...lineRest
      } = line;
      return {
        ...lineRest,
        id: isValidUuid(line.id) ? line.id : generateUuid(),
        purchaseRatePaise: rupeesToPaise(purchaseRate),
        taxableAmountPaise: rupeesToPaise(taxableAmount),
        gstAmountPaise: rupeesToPaise(gstAmount),
        lineTotalPaise: rupeesToPaise(lineTotal),
        salePricePaise:
          typeof salePrice === 'number' && Number.isFinite(salePrice)
            ? rupeesToPaise(salePrice)
            : undefined,
        profitPerUnitPaise:
          typeof profitPerUnit === 'number' && Number.isFinite(profitPerUnit)
            ? rupeesToPaise(profitPerUnit)
            : undefined,
      };
    }),
    payments: payments.map(({ amount, ...payRest }) => ({
      ...payRest,
      id: isValidUuid(payRest.id) ? payRest.id : generateUuid(),
      amountPaise: rupeesToPaise(amount),
    })),
    subtotalPaise: rupeesToPaise(subtotal),
    discountTotalPaise: rupeesToPaise(discountTotal),
    gstTotalPaise: rupeesToPaise(gstTotal),
    otherChargesPaise: rupeesToPaise(otherCharges),
    roundOffPaise: rupeesToPaise(roundOff),
    grandTotalPaise: rupeesToPaise(grandTotal),
    paidAmountPaise: rupeesToPaise(paidAmount),
    balanceDuePaise: rupeesToPaise(balanceDue),
  };
}

function fromStoredPurchaseBill(stored: StoredPurchaseBillRecord): PurchaseBill {
  const {
    lines,
    payments,
    subtotalPaise,
    discountTotalPaise,
    gstTotalPaise,
    otherChargesPaise,
    roundOffPaise,
    grandTotalPaise,
    paidAmountPaise,
    balanceDuePaise,
    ...rest
  } = stored;
  return {
    ...rest,
    lines: lines.map((line) => {
      const {
        purchaseRatePaise,
        taxableAmountPaise,
        gstAmountPaise,
        lineTotalPaise,
        salePricePaise,
        profitPerUnitPaise,
        ...lineRest
      } = line;
      return {
        ...lineRest,
        purchaseRate: paiseToRupees(purchaseRatePaise),
        taxableAmount: paiseToRupees(taxableAmountPaise),
        gstAmount: paiseToRupees(gstAmountPaise),
        lineTotal: paiseToRupees(lineTotalPaise),
        salePrice: salePricePaise !== undefined ? paiseToRupees(salePricePaise) : undefined,
        profitPerUnit:
          profitPerUnitPaise !== undefined ? paiseToRupees(profitPerUnitPaise) : undefined,
      };
    }),
    payments: payments.map(({ amountPaise, ...payRest }) => ({
      ...payRest,
      amount: paiseToRupees(amountPaise),
    })),
    subtotal: paiseToRupees(subtotalPaise),
    discountTotal: paiseToRupees(discountTotalPaise),
    gstTotal: paiseToRupees(gstTotalPaise),
    otherCharges: paiseToRupees(otherChargesPaise),
    roundOff: paiseToRupees(roundOffPaise),
    grandTotal: paiseToRupees(grandTotalPaise),
    paidAmount: paiseToRupees(paidAmountPaise),
    balanceDue: paiseToRupees(balanceDuePaise),
  };
}

function toStoredVendor(businessId: string, vendor: VendorRecord): StoredVendorRecord {
  const { openingBalance, ...rest } = vendor;
  return {
    ...rest,
    id: isValidUuid(vendor.id) ? vendor.id : generateUuid(),
    businessId,
    openingBalancePaise: rupeesToPaise(openingBalance),
  };
}

function fromStoredVendor(stored: StoredVendorRecord): VendorRecord {
  const { openingBalancePaise, ...rest } = stored;
  return {
    ...rest,
    openingBalance: paiseToRupees(openingBalancePaise),
  };
}

function toStoredVendorLedger(
  businessId: string,
  entry: VendorLedgerEntry,
): StoredVendorLedgerEntry {
  const { credit, debit, ...rest } = entry;
  return {
    ...rest,
    id: isValidUuid(entry.id) ? entry.id : generateUuid(),
    businessId,
    creditPaise: rupeesToPaise(credit),
    debitPaise: rupeesToPaise(debit),
  };
}

function fromStoredVendorLedger(stored: StoredVendorLedgerEntry): VendorLedgerEntry {
  const { creditPaise, debitPaise, ...rest } = stored;
  return {
    ...rest,
    credit: paiseToRupees(creditPaise),
    debit: paiseToRupees(debitPaise),
  };
}

function seedElectronicsBucket(): StoredBusinessBucket {
  const businessId = 'biz-ks-electronics';
  const legacyItems = createInitialManagedProducts(businessId);
  const idMap = new Map<string, string>();

  const items: StoredItemRecord[] = legacyItems.map((item, idx) => {
    const uuid = deterministicUuid('11110000', idx + 1);
    idMap.set(item.id, uuid);
    return toStoredItem(businessId, {
      ...item,
      id: uuid,
      businessId,
      trackStock: true,
      sellable: true,
      sellMode: 'direct',
    });
  });

  const movements: StockMovement[] = createInitialStockMovements(businessId).map((m, idx) => ({
    ...m,
    id: deterministicUuid('11112222', idx + 1),
    businessId,
    productId: idMap.get(m.productId) ?? m.productId,
  }));

  const hydratedItems = items.map(fromStoredItem);
  const bill1Items =
    hydratedItems.length >= 12
      ? addProductToCart(addProductToCart([], hydratedItems[1], 1), hydratedItems[11], 2)
      : hydratedItems[0]
        ? addProductToCart([], hydratedItems[0], 1)
        : [];
  const bill1Summary = calculateBillSummary(bill1Items, { type: 'percent', value: 0 }, true, true);

  const bill2Items =
    hydratedItems.length >= 4
      ? addProductToCart([], hydratedItems[3], 1)
      : hydratedItems[0]
        ? addProductToCart([], hydratedItems[0], 1)
        : [];
  const bill2Summary = calculateBillSummary(bill2Items, { type: 'percent', value: 0 }, true, true);

  const seedBills: CompletedBill[] = [
    {
      id: deterministicUuid('11113333', 1),
      businessId,
      invoiceNumber: 'KS-2026-0002',
      createdAt: 'Today, 10:15 AM',
      customer: INITIAL_CUSTOMERS[1],
      items: bill2Items.map((line) => ({ ...line, sellMode: 'direct' as const })),
      summary: bill2Summary,
      billDiscount: { type: 'percent', value: 0 },
      taxEnabled: true,
      paymentMethod: 'UPI',
      amountTendered: bill2Summary.grandTotal,
      changeDue: 0,
      note: '',
      modeUsed: 'touch',
      status: 'Confirmed',
    },
    {
      id: deterministicUuid('11113333', 2),
      businessId,
      invoiceNumber: 'KS-2026-0001',
      createdAt: 'Today, 09:42 AM',
      customer: INITIAL_CUSTOMERS[0],
      items: bill1Items.map((line) => ({ ...line, sellMode: 'direct' as const })),
      summary: bill1Summary,
      billDiscount: { type: 'percent', value: 0 },
      taxEnabled: true,
      paymentMethod: 'Cash',
      amountTendered: bill1Summary.grandTotal,
      changeDue: 0,
      note: '',
      modeUsed: 'touch',
      status: 'Confirmed',
    },
  ];

  const invoices: StoredInvoiceRecord[] = seedBills.map((bill) =>
    toStoredInvoice(businessId, bill),
  );

  const seedVendorsRaw = createInitialVendorRecords();
  const vendorIdMap = new Map<string, string>();
  const seedVendors: StoredVendorRecord[] = seedVendorsRaw.map((v, idx) => {
    const vid = deterministicUuid('11114444', idx + 1);
    vendorIdMap.set(v.id, vid);
    return toStoredVendor(businessId, { ...v, id: vid, businessId });
  });
  const seedVendorLedger: StoredVendorLedgerEntry[] = createInitialVendorLedger().map(
    (entry, idx) =>
      toStoredVendorLedger(businessId, {
        ...entry,
        id: deterministicUuid('11115555', idx + 1),
        businessId,
        vendorId: vendorIdMap.get(entry.vendorId) ?? entry.vendorId,
      }),
  );

  const firstVendor = fromStoredVendor(seedVendors[0]);
  const secondVendor = fromStoredVendor(seedVendors[1]);
  const sampleItem1 = hydratedItems[0];
  const sampleItem2 = hydratedItems[1];
  const seedPurchaseBills: StoredPurchaseBillRecord[] = [
    toStoredPurchaseBill(businessId, {
      id: deterministicUuid('11116666', 1),
      businessId,
      vendorId: firstVendor.id,
      vendorName: firstVendor.name,
      vendorPhone: firstVendor.phone,
      vendorGstin: firstVendor.gstin || '',
      billNumber: 'PUR-2026-4410',
      billDate: '2026-12-08',
      entryDate: '2026-12-08',
      dueDate: '2026-12-23',
      notes: 'Seed confirmed supplier bill (Demo)',
      source: 'Manual',
      pricingModeUsed: 'margin',
      lines: [
        {
          id: deterministicUuid('11117777', 1),
          productId: sampleItem1?.id,
          itemName: sampleItem1?.name || 'Dell Laptop 14" Business Pro',
          barcode: sampleItem1?.barcode || '',
          hsnCode: '8471',
          qty: 2,
          unit: sampleItem1?.unit || 'Nos',
          purchaseRate: sampleItem1?.purchasePrice || 42000,
          discountType: 'percent',
          discountValue: 0,
          gstRate: 18,
          taxInclusive: false,
          taxableAmount: roundMoney((sampleItem1?.purchasePrice || 42000) * 2),
          gstAmount: roundMoney((sampleItem1?.purchasePrice || 42000) * 2 * 0.18),
          lineTotal: roundMoney((sampleItem1?.purchasePrice || 42000) * 2 * 1.18),
          setPricingNow: false,
          pendingSalePrice: false,
          pendingRack: false,
          pendingStockPutAway: false,
          rackNumber: sampleItem1?.rackNumber || 'R-01',
          putAwayLocation: 'Main Store',
        },
      ],
      subtotal: roundMoney((sampleItem1?.purchasePrice || 42000) * 2),
      discountTotal: 0,
      gstTotal: roundMoney((sampleItem1?.purchasePrice || 42000) * 2 * 0.18),
      otherCharges: 0,
      roundOff: 0,
      grandTotal: roundMoney((sampleItem1?.purchasePrice || 42000) * 2 * 1.18),
      payments: [
        {
          id: deterministicUuid('11118888', 1),
          mode: 'Bank transfer',
          amount: 50000,
          referenceNo: 'NEFT-4410',
          paidAt: '2026-12-08',
        },
      ],
      paidAmount: 50000,
      balanceDue: Math.max(
        0,
        roundMoney((sampleItem1?.purchasePrice || 42000) * 2 * 1.18 - 50000),
      ),
      status: 'Confirmed',
      paymentStatus: 'Partial',
      auditHistory: [
        {
          id: deterministicUuid('11119999', 1),
          timestamp: '08 Dec 2026, 02:15 PM',
          actor: 'Karthik S.',
          action: 'Confirmed',
          summary: 'Confirmed purchase bill PUR-2026-4410 (Demo seed).',
        },
      ],
      createdAt: '2026-12-08T08:45:00.000Z',
      updatedAt: '2026-12-08T08:45:00.000Z',
    }),
    toStoredPurchaseBill(businessId, {
      id: deterministicUuid('11116666', 2),
      businessId,
      vendorId: secondVendor.id,
      vendorName: secondVendor.name,
      vendorPhone: secondVendor.phone,
      vendorGstin: secondVendor.gstin || '',
      billNumber: 'SE-2026-1092',
      billDate: '2026-11-25',
      entryDate: '2026-11-25',
      dueDate: '2026-12-05',
      notes: 'Overdue CCTV stock purchase (Demo)',
      source: 'Manual',
      pricingModeUsed: 'margin',
      lines: [
        {
          id: deterministicUuid('11117777', 2),
          productId: sampleItem2?.id,
          itemName: sampleItem2?.name || '4K Dome CCTV',
          barcode: sampleItem2?.barcode || '',
          hsnCode: '8525',
          qty: 5,
          unit: sampleItem2?.unit || 'Nos',
          purchaseRate: sampleItem2?.purchasePrice || 2800,
          discountType: 'percent',
          discountValue: 0,
          gstRate: 18,
          taxInclusive: false,
          taxableAmount: roundMoney((sampleItem2?.purchasePrice || 2800) * 5),
          gstAmount: roundMoney((sampleItem2?.purchasePrice || 2800) * 5 * 0.18),
          lineTotal: roundMoney((sampleItem2?.purchasePrice || 2800) * 5 * 1.18),
          setPricingNow: false,
          pendingSalePrice: false,
          pendingRack: true,
          pendingStockPutAway: true,
          rackNumber: '',
          putAwayLocation: '',
        },
      ],
      subtotal: roundMoney((sampleItem2?.purchasePrice || 2800) * 5),
      discountTotal: 0,
      gstTotal: roundMoney((sampleItem2?.purchasePrice || 2800) * 5 * 0.18),
      otherCharges: 0,
      roundOff: 0,
      grandTotal: roundMoney((sampleItem2?.purchasePrice || 2800) * 5 * 1.18),
      payments: [],
      paidAmount: 0,
      balanceDue: roundMoney((sampleItem2?.purchasePrice || 2800) * 5 * 1.18),
      status: 'Confirmed',
      paymentStatus: 'Overdue',
      auditHistory: [
        {
          id: deterministicUuid('11119999', 2),
          timestamp: '25 Nov 2026, 04:10 PM',
          actor: 'Karthik S.',
          action: 'Confirmed',
          summary: 'Confirmed purchase bill SE-2026-1092 with pending rack & put-away (Demo seed).',
        },
      ],
      createdAt: '2026-11-25T10:40:00.000Z',
      updatedAt: '2026-11-25T10:40:00.000Z',
    }),
  ];

  return {
    businessId,
    items,
    movements,
    invoices,
    heldBills: [],
    physicalCounts: [],
    purchaseBills: seedPurchaseBills,
    vendors: seedVendors,
    vendorLedger: seedVendorLedger,
    offlineOcrQueue: [],
  };
}

function seedRetailSupermartBucket(): StoredBusinessBucket {
  const businessId = 'biz-ks-supermart';
  const now = '10 Dec 2026';

  const rawItems: ManagedProduct[] = [
    {
      id: deterministicUuid('22220000', 1),
      businessId,
      plu: '301',
      shortcutCode: 'PR',
      sku: 'RET-RICE25',
      barcode: '8904101',
      name: 'Ponni Raw Rice (kg)',
      shortName: 'Ponni Rice',
      tamilName: 'பொன்னி அரிசி',
      categoryId: 'other',
      price: 68,
      purchasePrice: 54,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'kg',
      unitConfig: normalizeItemUnitConfig('kg'),
      stock: 85,
      minStock: 20,
      trackStock: true,
      sellable: true,
      sellMode: 'direct',
      brand: 'Kaveri Agro',
      rackNumber: 'A-01',
      marginType: 'percent',
      marginValue: 25.93,
      description: 'Daily retail staple rice sold by weight (kg/g).',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: deterministicUuid('22220000', 2),
      businessId,
      plu: '302',
      shortcutCode: 'GO',
      sku: 'RET-OIL1L',
      barcode: '8904102',
      name: 'Cold-Pressed Gingelly Oil 1L',
      shortName: 'Gingelly Oil 1L',
      tamilName: 'நல்லெண்ணெய் 1லி',
      categoryId: 'other',
      price: 345,
      purchasePrice: 285,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'l',
      unitConfig: normalizeItemUnitConfig('l'),
      stock: 28,
      minStock: 8,
      trackStock: true,
      sellable: true,
      sellMode: 'direct',
      brand: 'Idhayam / Local Mill',
      rackNumber: 'A-04',
      marginType: 'percent',
      marginValue: 21.05,
      description: 'Cold-pressed sesame oil 1 litre bottle.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: deterministicUuid('22220000', 3),
      businessId,
      plu: '303',
      shortcutCode: 'BC',
      sku: 'RET-BISC12',
      barcode: '8904103',
      name: 'Butter Cream Biscuits Pack (Bought by Box = 12 Nos)',
      shortName: 'Butter Biscuits',
      tamilName: 'பட்டர் பிஸ்கட்',
      categoryId: 'other',
      price: 30,
      purchasePrice: 22,
      taxRate: 18,
      gstMode: 'exclusive',
      unit: 'Nos',
      unitConfig: {
        purchaseUnit: 'box',
        stockUnit: 'Nos',
        usageUnit: 'Nos',
        purchaseToStockFactor: 12,
        stockToUsageFactor: 1,
      },
      stock: 36,
      minStock: 12,
      trackStock: true,
      sellable: true,
      sellMode: 'direct',
      brand: 'Britannia',
      rackNumber: 'B-02',
      marginType: 'percent',
      marginValue: 36.36,
      description: 'Purchased by box (12 packs), stocked and billed by single pack.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: deterministicUuid('22220000', 4),
      businessId,
      plu: '304',
      shortcutCode: 'SG',
      sku: 'RET-SUGAR1K',
      barcode: '8904104',
      name: 'Refined White Sugar (kg)',
      shortName: 'White Sugar',
      tamilName: 'சர்க்கரை',
      categoryId: 'other',
      price: 48,
      purchasePrice: 41,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'kg',
      unitConfig: normalizeItemUnitConfig('kg'),
      stock: 4,
      minStock: 10,
      trackStock: true,
      sellable: true,
      sellMode: 'direct',
      brand: 'Parry',
      rackNumber: 'A-02',
      marginType: 'percent',
      marginValue: 17.07,
      description: 'Loose retail sugar — currently Low Stock.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const retailVendorId = deterministicUuid('22224444', 1);
  return {
    businessId,
    items: rawItems.map((i) => toStoredItem(businessId, i)),
    movements: [
      {
        id: deterministicUuid('22222222', 1),
        businessId,
        reference: 'OPEN-RET-001',
        productId: rawItems[0].id,
        productName: 'Ponni Rice',
        type: 'Opening Stock',
        previousQty: 0,
        changedQty: 85,
        newQty: 85,
        unit: 'kg',
        employee: 'Karthik (Owner)',
        timestamp: '10 Dec 2026, 08:30 AM',
        notes: 'Demo retail opening stock',
        syncStatus: 'Synced',
      },
    ],
    invoices: [],
    heldBills: [],
    physicalCounts: [],
    purchaseBills: [],
    vendors: [
      toStoredVendor(businessId, {
        id: retailVendorId,
        businessId,
        role: 'vendor',
        name: 'Kaveri Wholesale Traders (Demo)',
        phone: '9443011223',
        gstin: '33AAECK2290L1Z1',
        address: 'RS Puram, Coimbatore',
        openingBalance: 12000,
        vendorType: 'GST',
        creditPeriodDays: 15,
        status: 'active',
        createdAt: now,
        createdBy: 'Karthik (Owner)',
        updatedAt: now,
        updatedBy: 'Karthik (Owner)',
      }),
    ],
    vendorLedger: [],
    offlineOcrQueue: [],
  };
}

function seedRestaurantDemoBucket(): StoredBusinessBucket {
  const businessId = 'biz-ks-restaurant';
  const now = '10 Dec 2026';

  const riceId = deterministicUuid('33330000', 1);
  const chickenId = deterministicUuid('33330000', 2);
  const oilId = deterministicUuid('33330000', 3);
  const masalaId = deterministicUuid('33330000', 4);
  const milkId = deterministicUuid('33330000', 5);
  const coffeePowderId = deterministicUuid('33330000', 6);
  const gheeId = deterministicUuid('33330000', 7);

  const biryaniFullId = deterministicUuid('33330000', 101);
  const biryaniHalfId = deterministicUuid('33330000', 102);
  const filterCoffeeId = deterministicUuid('33330000', 103);
  const waterBottleId = deterministicUuid('33330000', 104);
  const parcelServiceId = deterministicUuid('33330000', 105);

  const items: ManagedProduct[] = [
    // RAW MATERIALS (trackStock=true, sellable=false) — NEVER shown in Billing!
    {
      id: riceId,
      businessId,
      plu: '501',
      shortcutCode: 'BR',
      sku: 'RAW-RICE',
      barcode: '',
      name: 'Basmati Rice (Raw Material)',
      shortName: 'Basmati Rice',
      tamilName: 'பாஸ்மதி அரிசி',
      categoryId: 'other',
      price: 0,
      purchasePrice: 120,
      taxRate: 0,
      gstMode: 'exempt',
      unit: 'kg',
      unitConfig: normalizeItemUnitConfig('kg'),
      stock: 10,
      minStock: 3,
      trackStock: true,
      sellable: false,
      sellMode: 'direct',
      brand: 'India Gate (Demo)',
      rackNumber: 'STORE-A1',
      marginType: 'percent',
      marginValue: 0,
      description: 'Kitchen raw material — stocked in kg, consumed in grams (g).',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: chickenId,
      businessId,
      plu: '502',
      shortcutCode: 'CK',
      sku: 'RAW-CHKN',
      barcode: '',
      name: 'Fresh Curry-Cut Chicken (Raw Material)',
      shortName: 'Fresh Chicken',
      tamilName: 'கோழி இறைச்சி',
      categoryId: 'other',
      price: 0,
      purchasePrice: 240,
      taxRate: 0,
      gstMode: 'exempt',
      unit: 'kg',
      unitConfig: normalizeItemUnitConfig('kg'),
      stock: 8,
      minStock: 2.5,
      trackStock: true,
      sellable: false,
      sellMode: 'direct',
      brand: 'Fresh Poultry (Demo)',
      rackNumber: 'COLD-01',
      marginType: 'percent',
      marginValue: 0,
      description: 'Kitchen raw material — stocked in kg, consumed in grams (g).',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: oilId,
      businessId,
      plu: '503',
      shortcutCode: 'CO',
      sku: 'RAW-OIL',
      barcode: '',
      name: 'Refined Cooking Oil (Raw Material)',
      shortName: 'Cooking Oil',
      tamilName: 'சமையல் எண்ணெய்',
      categoryId: 'other',
      price: 0,
      purchasePrice: 160,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'l',
      unitConfig: normalizeItemUnitConfig('l'),
      stock: 6,
      minStock: 2,
      trackStock: true,
      sellable: false,
      sellMode: 'direct',
      brand: 'Gold Winner (Demo)',
      rackNumber: 'STORE-B1',
      marginType: 'percent',
      marginValue: 0,
      description: 'Kitchen raw material — stocked in litres (l), consumed in ml.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: masalaId,
      businessId,
      plu: '504',
      shortcutCode: 'BM',
      sku: 'RAW-MSLA',
      barcode: '',
      name: 'Biryani Masala Pack (1 box = 10 Nos)',
      shortName: 'Biryani Masala',
      tamilName: 'பிரியாணி மசாலா',
      categoryId: 'other',
      price: 0,
      purchasePrice: 35,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'Nos',
      unitConfig: {
        purchaseUnit: 'box',
        stockUnit: 'Nos',
        usageUnit: 'Nos',
        purchaseToStockFactor: 10,
        stockToUsageFactor: 1,
      },
      stock: 24,
      minStock: 8,
      trackStock: true,
      sellable: false,
      sellMode: 'direct',
      brand: 'Aachi / Kitchen Mix (Demo)',
      rackNumber: 'STORE-C2',
      marginType: 'percent',
      marginValue: 0,
      description: 'Bought in boxes of 10 packs; stocked & consumed in Nos.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: milkId,
      businessId,
      plu: '505',
      shortcutCode: 'FM',
      sku: 'RAW-MILK',
      barcode: '',
      name: 'Fresh Farm Milk (Raw Material)',
      shortName: 'Fresh Milk',
      tamilName: 'பசும்பால்',
      categoryId: 'other',
      price: 0,
      purchasePrice: 64,
      taxRate: 0,
      gstMode: 'exempt',
      unit: 'l',
      unitConfig: normalizeItemUnitConfig('l'),
      stock: 5,
      minStock: 2,
      trackStock: true,
      sellable: false,
      sellMode: 'direct',
      brand: 'Aavin / Local Dairy (Demo)',
      rackNumber: 'COLD-02',
      marginType: 'percent',
      marginValue: 0,
      description: 'Dairy stock in litres (l), recipe usage in ml.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: coffeePowderId,
      businessId,
      plu: '506',
      shortcutCode: 'CP',
      sku: 'RAW-COFF',
      barcode: '',
      name: 'Filter Coffee Powder (Raw Material)',
      shortName: 'Coffee Powder',
      tamilName: 'காபி தூள்',
      categoryId: 'other',
      price: 0,
      purchasePrice: 480,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'kg',
      unitConfig: normalizeItemUnitConfig('kg'),
      stock: 1.5,
      minStock: 0.5,
      trackStock: true,
      sellable: false,
      sellMode: 'direct',
      brand: 'Kumbakonam Blend (Demo)',
      rackNumber: 'STORE-C1',
      marginType: 'percent',
      marginValue: 0,
      description: 'Stocked in kg, recipe usage in grams (g).',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: gheeId,
      businessId,
      plu: '507',
      shortcutCode: 'GH',
      sku: 'RAW-GHEE',
      barcode: '',
      name: 'Pure Cow Ghee (Low Stock Demo)',
      shortName: 'Cow Ghee',
      tamilName: 'பசு நெய்',
      categoryId: 'other',
      price: 0,
      purchasePrice: 650,
      taxRate: 12,
      gstMode: 'exclusive',
      unit: 'kg',
      unitConfig: normalizeItemUnitConfig('kg'),
      stock: 0.8,
      minStock: 1.5, // Intentionally Low Stock for demo alert
      trackStock: true,
      sellable: false,
      sellMode: 'direct',
      brand: 'GRB / Local (Demo)',
      rackNumber: 'STORE-B2',
      marginType: 'percent',
      marginValue: 0,
      description: 'Low-stock raw material example for kitchen reorder alert.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },

    // MENU ITEMS (trackStock=false, sellable=true, sellMode='recipe')
    {
      id: biryaniFullId,
      businessId,
      plu: '201',
      shortcutCode: 'CB',
      sku: 'MENU-CB-FULL',
      barcode: '',
      name: 'Chicken Biryani (Full)',
      shortName: 'Chicken Biryani Full',
      tamilName: 'சிக்கன் பிரியாணி (முழு)',
      categoryId: 'other',
      price: 260,
      purchasePrice: 145.32,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'Plate',
      stock: 0,
      minStock: 0,
      trackStock: false,
      sellable: true,
      sellMode: 'recipe',
      variantLabel: 'Full',
      parentRecipeName: 'Chicken Biryani',
      recipe: {
        id: deterministicUuid('33339999', 1),
        businessId,
        itemId: biryaniFullId,
        wastagePercent: 5,
        portionLabel: 'Full',
        updatedAt: now,
        ingredients: [
          {
            id: deterministicUuid('33338888', 1),
            stockItemId: riceId,
            stockItemName: 'Basmati Rice',
            qtyPerPortion: 200,
            usageUnit: 'g',
          },
          {
            id: deterministicUuid('33338888', 2),
            stockItemId: chickenId,
            stockItemName: 'Fresh Chicken',
            qtyPerPortion: 250,
            usageUnit: 'g',
          },
          {
            id: deterministicUuid('33338888', 3),
            stockItemId: oilId,
            stockItemName: 'Cooking Oil',
            qtyPerPortion: 40,
            usageUnit: 'ml',
          },
          {
            id: deterministicUuid('33338888', 4),
            stockItemId: masalaId,
            stockItemName: 'Biryani Masala',
            qtyPerPortion: 1,
            usageUnit: 'Nos',
          },
          {
            id: deterministicUuid('33338888', 5),
            stockItemId: gheeId,
            stockItemName: 'Cow Ghee',
            qtyPerPortion: 20,
            usageUnit: 'g',
          },
        ],
      },
      brand: 'KS Kitchen (Demo)',
      rackNumber: 'KITCHEN',
      marginType: 'percent',
      marginValue: 78.9,
      description: 'Signature full-portion Dum Biryani with auto raw-material deduction.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: biryaniHalfId,
      businessId,
      plu: '202',
      shortcutCode: 'CH',
      sku: 'MENU-CB-HALF',
      barcode: '',
      name: 'Chicken Biryani (Half)',
      shortName: 'Chicken Biryani Half',
      tamilName: 'சிக்கன் பிரியாணி (அரை)',
      categoryId: 'other',
      price: 150,
      purchasePrice: 77.7,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'Plate',
      stock: 0,
      minStock: 0,
      trackStock: false,
      sellable: true,
      sellMode: 'recipe',
      variantLabel: 'Half',
      parentRecipeName: 'Chicken Biryani',
      recipe: {
        id: deterministicUuid('33339999', 2),
        businessId,
        itemId: biryaniHalfId,
        wastagePercent: 5,
        portionLabel: 'Half',
        baseItemId: biryaniFullId,
        updatedAt: now,
        ingredients: [
          {
            id: deterministicUuid('33338888', 11),
            stockItemId: riceId,
            stockItemName: 'Basmati Rice',
            qtyPerPortion: 120,
            usageUnit: 'g',
          },
          {
            id: deterministicUuid('33338888', 12),
            stockItemId: chickenId,
            stockItemName: 'Fresh Chicken',
            qtyPerPortion: 140,
            usageUnit: 'g',
          },
          {
            id: deterministicUuid('33338888', 13),
            stockItemId: oilId,
            stockItemName: 'Cooking Oil',
            qtyPerPortion: 25,
            usageUnit: 'ml',
          },
          {
            id: deterministicUuid('33338888', 14),
            stockItemId: masalaId,
            stockItemName: 'Biryani Masala',
            qtyPerPortion: 0.5,
            usageUnit: 'Nos',
          },
        ],
      },
      brand: 'KS Kitchen (Demo)',
      rackNumber: 'KITCHEN',
      marginType: 'percent',
      marginValue: 93,
      description: 'Half-portion variant with separate ingredient quantities.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: filterCoffeeId,
      businessId,
      plu: '203',
      shortcutCode: 'FC',
      sku: 'MENU-COFFEE',
      barcode: '',
      name: 'Madras Filter Coffee',
      shortName: 'Filter Coffee',
      tamilName: 'பில்டர் காபி',
      categoryId: 'other',
      price: 40,
      purchasePrice: 17.47,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'Cup',
      stock: 0,
      minStock: 0,
      trackStock: false,
      sellable: true,
      sellMode: 'recipe',
      recipe: {
        id: deterministicUuid('33339999', 3),
        businessId,
        itemId: filterCoffeeId,
        wastagePercent: 4,
        updatedAt: now,
        ingredients: [
          {
            id: deterministicUuid('33338888', 21),
            stockItemId: milkId,
            stockItemName: 'Fresh Milk',
            qtyPerPortion: 150,
            usageUnit: 'ml',
          },
          {
            id: deterministicUuid('33338888', 22),
            stockItemId: coffeePowderId,
            stockItemName: 'Coffee Powder',
            qtyPerPortion: 15,
            usageUnit: 'g',
          },
        ],
      },
      brand: 'KS Kitchen (Demo)',
      rackNumber: 'BEVERAGE',
      marginType: 'percent',
      marginValue: 129,
      description: 'Traditional brass-davara filter coffee.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },

    // DIRECT SELLABLE ITEM (trackStock=true, sellable=true, sellMode='direct')
    {
      id: waterBottleId,
      businessId,
      plu: '204',
      shortcutCode: 'PW',
      sku: 'BEV-WATER1L',
      barcode: '8906001',
      name: 'Packaged Drinking Water 1L',
      shortName: 'Water Bottle 1L',
      tamilName: 'குடிநீர் பாட்டில் 1லி',
      categoryId: 'other',
      price: 20,
      purchasePrice: 12,
      taxRate: 18,
      gstMode: 'exclusive',
      unit: 'Nos',
      unitConfig: {
        purchaseUnit: 'box',
        stockUnit: 'Nos',
        usageUnit: 'Nos',
        purchaseToStockFactor: 12,
        stockToUsageFactor: 1,
      },
      stock: 48,
      minStock: 12,
      trackStock: true,
      sellable: true,
      sellMode: 'direct',
      brand: 'Bisleri (Demo)',
      rackNumber: 'CHILLER',
      marginType: 'percent',
      marginValue: 66.67,
      description: 'Direct resale bottled water — purchased per box (12 Nos).',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },

    // SERVICE ITEM (trackStock=false, sellable=true, sellMode='service')
    {
      id: parcelServiceId,
      businessId,
      plu: '205',
      shortcutCode: 'PC',
      sku: 'SRV-PARCEL',
      barcode: '',
      name: 'Parcel Packing & Catering Service',
      shortName: 'Parcel Service',
      tamilName: 'பார்சல் சேவை',
      categoryId: 'service',
      price: 35,
      purchasePrice: 10,
      taxRate: 5,
      gstMode: 'exclusive',
      unit: 'Job',
      stock: 0,
      minStock: 0,
      trackStock: false,
      sellable: true,
      sellMode: 'service',
      brand: 'KS Kitchen (Demo)',
      rackNumber: 'COUNTER',
      marginType: 'flat',
      marginValue: 25,
      description: 'Non-stock service charge billed at counter.',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const movements: StockMovement[] = [
    {
      id: deterministicUuid('33332222', 1),
      businessId,
      reference: 'OPEN-KITCH-01',
      productId: riceId,
      productName: 'Basmati Rice',
      type: 'Opening Stock',
      previousQty: 0,
      changedQty: 10,
      newQty: 10,
      unit: 'kg',
      employee: 'Chef Murugan',
      timestamp: '10 Dec 2026, 07:00 AM',
      notes: 'Morning kitchen store opening stock (Demo)',
      unitCostPaise: 12000,
      totalCostPaise: 120000,
      syncStatus: 'Synced',
    },
    {
      id: deterministicUuid('33332222', 2),
      businessId,
      reference: 'WST-KITCH-01',
      productId: milkId,
      productName: 'Fresh Milk',
      type: 'Wastage / Spoilage',
      previousQty: 5.5,
      changedQty: -0.5,
      newQty: 5,
      unit: 'l',
      employee: 'Chef Murugan',
      timestamp: '10 Dec 2026, 09:15 AM',
      notes: 'Half litre curdled during morning boil (Demo)',
      reason: 'Spoilage',
      unitCostPaise: 6400,
      totalCostPaise: 3200,
      syncStatus: 'Synced',
    },
  ];

  const kitchenVendorId = deterministicUuid('33334444', 1);
  return {
    businessId,
    items: items.map((i) => toStoredItem(businessId, i)),
    movements,
    invoices: [],
    heldBills: [],
    physicalCounts: [],
    purchaseBills: [],
    vendors: [
      toStoredVendor(businessId, {
        id: kitchenVendorId,
        businessId,
        role: 'vendor',
        name: 'Chennai Fresh Agro & Spices (Demo)',
        phone: '9840155667',
        gstin: '33AAFCK7711M1Z4',
        address: 'Koyambedu Market, Chennai',
        openingBalance: 8500,
        vendorType: 'GST',
        creditPeriodDays: 7,
        status: 'active',
        createdAt: now,
        createdBy: 'Chef Murugan',
        updatedAt: now,
        updatedBy: 'Chef Murugan',
      }),
    ],
    vendorLedger: [],
    offlineOcrQueue: [],
  };
}

function createSeededRootState(): RepositoryRootState {
  const electronics = seedElectronicsBucket();
  const supermart = seedRetailSupermartBucket();
  const restaurant = seedRestaurantDemoBucket();
  return {
    version: 2,
    businesses: {
      [electronics.businessId]: electronics,
      [supermart.businessId]: supermart,
      [restaurant.businessId]: restaurant,
    },
  };
}

function defaultInvoiceCounterForBucket(bucket: StoredBusinessBucket): number {
  let maxSeq = 0;
  for (const inv of bucket.invoices) {
    const match = /(\d+)$/.exec(inv.invoiceNumber || '');
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return Math.max(maxSeq + 1, bucket.invoices.length + 1, 1);
}

function createEmptyBucket(businessId: string): StoredBusinessBucket {
  return {
    businessId,
    items: [],
    movements: [],
    invoices: [],
    heldBills: [],
    physicalCounts: [],
    purchaseBills: [],
    vendors: [],
    vendorLedger: [],
    offlineOcrQueue: [],
  };
}

function cloneBucket(bucket: StoredBusinessBucket): StoredBusinessBucket {
  return JSON.parse(JSON.stringify(bucket)) as StoredBusinessBucket;
}

function hasIndexedDbSupport(dexieOptions?: DexieDbOptions): boolean {
  if (dexieOptions?.indexedDB) return true;
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
}

export class LocalBillingRepository implements IKsBillingRepository {
  private readonly legacyStorage: StorageLike | null;
  private readonly db: KsBillingDexieDb | null;
  private readonly onBeforeDbCommit?: (operation: string) => void | Promise<void>;

  private rootState: RepositoryRootState;
  private adminSettingsState: AdminSettingsStore;
  private countersState: Record<string, number> = {};
  private migrationStatus: MigrationStatusInfo = {
    migratedFromLocalStorage: false,
    confirmed: true,
    legacyBackupPresent: false,
  };
  private persistedFlag: boolean | null = null;
  private lastStorageError: StoragePersistenceError | null = null;
  private errorListeners = new Set<(err: StoragePersistenceError | null) => void>();
  private initPromise: Promise<void> | null = null;
  private commitChain: Promise<void> = Promise.resolve();
  private lastCommitError: Error | null = null;

  constructor(storageOrOptions?: StorageLike | LocalBillingRepositoryOptions) {
    let options: LocalBillingRepositoryOptions = {};
    if (storageOrOptions && 'getItem' in storageOrOptions && 'setItem' in storageOrOptions) {
      options = { legacyStorage: storageOrOptions };
    } else if (storageOrOptions) {
      options = storageOrOptions;
    }

    this.onBeforeDbCommit = options.onBeforeDbCommit;
    if (options.legacyStorage) {
      this.legacyStorage = options.legacyStorage;
    } else if (typeof window !== 'undefined' && window.localStorage) {
      this.legacyStorage = window.localStorage;
    } else {
      this.legacyStorage = null;
    }

    if (!options.disableIndexedDb && hasIndexedDbSupport(options.dexieOptions)) {
      this.db = new KsBillingDexieDb(options.dbName || 'ks_billing_idb_v1', options.dexieOptions);
    } else {
      this.db = null;
    }

    this.rootState = createSeededRootState();
    this.adminSettingsState = createDefaultAdminSettings();
    for (const [bizId, bucket] of Object.entries(this.rootState.businesses)) {
      this.countersState[bizId] = defaultInvoiceCounterForBucket(bucket);
    }
  }

  private setStorageError(err: StoragePersistenceError | null): void {
    this.lastStorageError = err;
    for (const listener of this.errorListeners) {
      try {
        listener(err);
      } catch {
        // Keep other listeners notified
      }
    }
  }

  getLastStorageError(): StoragePersistenceError | null {
    return this.lastStorageError;
  }

  subscribeStorageError(listener: (err: StoragePersistenceError | null) => void): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  getMigrationStatus(): MigrationStatusInfo {
    return { ...this.migrationStatus };
  }

  async requestPersistentStorage(): Promise<boolean | null> {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persist === 'function'
    ) {
      try {
        const persisted = await navigator.storage.persist();
        this.persistedFlag = persisted;
        return persisted;
      } catch {
        return this.persistedFlag;
      }
    }
    return null;
  }

  private async runBeforeCommitHook(operation: string): Promise<void> {
    if (this.onBeforeDbCommit) {
      await this.onBeforeDbCommit(operation);
    }
  }

  private enqueueDbCommit(
    operation: string,
    businessId: string | undefined,
    task: () => Promise<void>,
  ): Promise<void> {
    if (!this.db) return Promise.resolve();
    const next = this.commitChain
      .catch(() => {
        // Keep queue running for subsequent retries
      })
      .then(async () => {
        try {
          await task();
          this.lastCommitError = null;
          if (this.lastStorageError) {
            this.setStorageError(null);
          }
        } catch (err) {
          const errorObj = err instanceof Error ? err : new Error(String(err));
          this.lastCommitError = errorObj;
          this.setStorageError({
            operation,
            businessId,
            message: errorObj.message || 'IndexedDB storage write failed.',
            timestamp: new Date().toISOString(),
          });
          throw errorObj;
        }
      });
    // Prevent unhandled rejection warnings on fire-and-forget sync wrappers while keeping flush() throwing!
    next.catch(() => {});
    this.commitChain = next;
    return next;
  }

  async flush(): Promise<void> {
    await this.commitChain;
    if (this.lastCommitError) {
      throw this.lastCommitError;
    }
  }

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.performInit();
    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  private async performInit(): Promise<void> {
    await this.requestPersistentStorage();
    if (!this.db) {
      // No IndexedDB available (non-browser test without fake-indexeddb): check legacy migration in memory only
      this.hydrateFromLegacyStorageInMemoryOnly();
      return;
    }

    try {
      await this.db.open();

      const existingMigrationRow = await this.db.meta.get(MIGRATION_META_KEY);
      const existingSettingsRow = await this.db.adminSettings.get('store');
      const existingItemCount = await this.db.items.count();

      if (!existingMigrationRow) {
        const legacyRawRepo = this.legacyStorage?.getItem(LEGACY_REPO_STORAGE_KEY) ?? null;
        const legacyRawAdmin = this.legacyStorage?.getItem(ADMIN_SETTINGS_STORAGE_KEY) ?? null;

        if (legacyRawRepo || legacyRawAdmin) {
          await this.migrateFromLegacyLocalStorage(legacyRawRepo, legacyRawAdmin);
        } else if (!existingSettingsRow && existingItemCount === 0) {
          await this.persistFullStateToDb('seed_initial_data');
        }
      } else if (existingMigrationRow.value && typeof existingMigrationRow.value === 'object') {
        const val = existingMigrationRow.value as Partial<MigrationStatusInfo>;
        const legacyBackupPresent = Boolean(
          this.legacyStorage?.getItem(LEGACY_BACKUP_STORAGE_KEY) ||
            this.legacyStorage?.getItem(LEGACY_REPO_STORAGE_KEY),
        );
        this.migrationStatus = {
          migratedFromLocalStorage: Boolean(val.migratedFromLocalStorage),
          migratedAt: val.migratedAt,
          confirmed: Boolean(val.confirmed),
          legacyBackupPresent,
        };
      }

      await this.hydrateAllFromDb();
    } catch (err) {
      const errorObj = err instanceof Error ? err : new Error(String(err));
      this.setStorageError({
        operation: 'init_indexeddb',
        message: `Failed to initialize IndexedDB storage: ${errorObj.message}`,
        timestamp: new Date().toISOString(),
      });
      throw errorObj;
    }
  }

  private hydrateFromLegacyStorageInMemoryOnly(): void {
    if (!this.legacyStorage) return;
    const rawRepo = this.legacyStorage.getItem(LEGACY_REPO_STORAGE_KEY);
    if (rawRepo) {
      try {
        const parsed = JSON.parse(rawRepo) as Partial<RepositoryRootState>;
        if (parsed && parsed.version === 2 && parsed.businesses) {
          this.mergeBusinessesIntoRoot(parsed.businesses);
        }
      } catch {
        // Leave default seeded state
      }
    }
    const rawAdmin = this.legacyStorage.getItem(ADMIN_SETTINGS_STORAGE_KEY);
    if (rawAdmin) {
      this.adminSettingsState = loadAdminSettings(this.legacyStorage);
    }
  }

  private mergeBusinessesIntoRoot(
    sourceBusinesses: Record<string, Partial<StoredBusinessBucket>>,
  ): void {
    const defaults = createSeededRootState();
    const merged: Record<string, StoredBusinessBucket> = {};
    const allIds = new Set([
      ...Object.keys(defaults.businesses),
      ...Object.keys(sourceBusinesses),
    ]);

    for (const bizId of allIds) {
      const incoming = sourceBusinesses[bizId];
      const fallback = defaults.businesses[bizId] ?? createEmptyBucket(bizId);
      if (!incoming) {
        merged[bizId] = fallback;
      } else {
        merged[bizId] = {
          businessId: bizId,
          items: Array.isArray(incoming.items) ? incoming.items : fallback.items,
          movements: Array.isArray(incoming.movements) ? incoming.movements : fallback.movements,
          invoices: Array.isArray(incoming.invoices) ? incoming.invoices : fallback.invoices,
          heldBills: Array.isArray(incoming.heldBills) ? incoming.heldBills : fallback.heldBills,
          physicalCounts: Array.isArray(incoming.physicalCounts)
            ? incoming.physicalCounts
            : fallback.physicalCounts,
          purchaseBills: Array.isArray(incoming.purchaseBills)
            ? incoming.purchaseBills
            : fallback.purchaseBills,
          vendors: Array.isArray(incoming.vendors) ? incoming.vendors : fallback.vendors,
          vendorLedger: Array.isArray(incoming.vendorLedger)
            ? incoming.vendorLedger
            : fallback.vendorLedger,
          offlineOcrQueue: Array.isArray(incoming.offlineOcrQueue)
            ? incoming.offlineOcrQueue
            : fallback.offlineOcrQueue,
        };
      }
      this.countersState[bizId] = defaultInvoiceCounterForBucket(merged[bizId]);
    }
    this.rootState = { version: 2, businesses: merged };
  }

  private async migrateFromLegacyLocalStorage(
    legacyRawRepo: string | null,
    legacyRawAdmin: string | null,
  ): Promise<void> {
    if (!this.db) return;

    // 1. Keep a backup copy in localStorage until the user confirms migration
    if (this.legacyStorage) {
      const backupEnvelope = JSON.stringify({
        backedUpAt: new Date().toISOString(),
        repoRaw: legacyRawRepo,
        adminRaw: legacyRawAdmin,
      });
      try {
        this.legacyStorage.setItem(LEGACY_BACKUP_STORAGE_KEY, backupEnvelope);
      } catch {
        // Legacy keys themselves still remain intact until confirmed
      }
    }

    if (legacyRawRepo) {
      const parsed = JSON.parse(legacyRawRepo) as Partial<RepositoryRootState>;
      if (parsed && parsed.businesses) {
        this.mergeBusinessesIntoRoot(parsed.businesses);
      }
    }

    if (legacyRawAdmin && this.legacyStorage) {
      this.adminSettingsState = loadAdminSettings(this.legacyStorage);
    }

    const migratedAt = new Date().toISOString();
    const nextStatus: MigrationStatusInfo = {
      migratedFromLocalStorage: true,
      migratedAt,
      confirmed: false,
      legacyBackupPresent: true,
    };

    await this.persistFullStateToDb('migrate_localstorage_to_idb', nextStatus);
    this.migrationStatus = nextStatus;
  }

  async confirmLegacyMigrationAndClearBackup(): Promise<void> {
    if (this.legacyStorage?.removeItem) {
      this.legacyStorage.removeItem(LEGACY_BACKUP_STORAGE_KEY);
      this.legacyStorage.removeItem(LEGACY_REPO_STORAGE_KEY);
      this.legacyStorage.removeItem(ADMIN_SETTINGS_STORAGE_KEY);
    }
    const confirmedStatus: MigrationStatusInfo = {
      ...this.migrationStatus,
      confirmed: true,
      legacyBackupPresent: false,
    };
    this.migrationStatus = confirmedStatus;
    if (this.db) {
      await this.db.meta.put({
        key: MIGRATION_META_KEY,
        value: confirmedStatus,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  private async persistFullStateToDb(
    operation: string,
    migrationRecord?: MigrationStatusInfo,
  ): Promise<void> {
    if (!this.db) return;
    const db = this.db;
    const allTables = [
      db.adminSettings,
      db.counters,
      db.items,
      db.movements,
      db.invoices,
      db.heldBills,
      db.physicalCounts,
      db.purchaseBills,
      db.vendors,
      db.vendorLedger,
      db.offlineOcrQueue,
      db.blobs,
      db.meta,
    ];

    await db.transaction('rw', allTables, async () => {
      await this.runBeforeCommitHook(operation);
      const now = new Date().toISOString();

      await Promise.all([
        db.items.clear(),
        db.movements.clear(),
        db.invoices.clear(),
        db.heldBills.clear(),
        db.physicalCounts.clear(),
        db.purchaseBills.clear(),
        db.vendors.clear(),
        db.vendorLedger.clear(),
        db.offlineOcrQueue.clear(),
        db.blobs.clear(),
        db.counters.clear(),
      ]);

      await db.adminSettings.put({
        id: 'store',
        store: this.adminSettingsState,
        updatedAt: now,
      });

      const allBlobs: StoredBlobRecord[] = [];
      for (const [bizId, bucket] of Object.entries(this.rootState.businesses)) {
        const nextSeq = this.countersState[bizId] ?? defaultInvoiceCounterForBucket(bucket);
        await db.counters.put({ businessId: bizId, nextInvoiceSeq: nextSeq, updatedAt: now });

        if (bucket.items.length) await db.items.bulkPut(bucket.items);
        if (bucket.movements.length) await db.movements.bulkPut(bucket.movements);
        if (bucket.invoices.length) await db.invoices.bulkPut(bucket.invoices);
        if (bucket.heldBills.length) await db.heldBills.bulkPut(bucket.heldBills);
        if (bucket.physicalCounts.length) await db.physicalCounts.bulkPut(bucket.physicalCounts);
        if (bucket.vendors.length) await db.vendors.bulkPut(bucket.vendors);
        if (bucket.vendorLedger.length) await db.vendorLedger.bulkPut(bucket.vendorLedger);

        const pbRows: StoredPurchaseBillRecord[] = [];
        for (const pb of bucket.purchaseBills) {
          const { row, blob } = extractBlobFromPurchaseBill(bizId, pb);
          pbRows.push(row);
          if (blob) allBlobs.push(blob);
        }
        if (pbRows.length) await db.purchaseBills.bulkPut(pbRows);

        const ocrRows = [];
        for (const q of bucket.offlineOcrQueue) {
          const { row, blobs } = extractBlobsFromOcrQueueItem(bizId, q);
          ocrRows.push(row);
          allBlobs.push(...blobs);
        }
        if (ocrRows.length) await db.offlineOcrQueue.bulkPut(ocrRows);
      }

      if (allBlobs.length) {
        await db.blobs.bulkPut(allBlobs);
      }

      if (migrationRecord) {
        await db.meta.put({
          key: MIGRATION_META_KEY,
          value: migrationRecord,
          updatedAt: now,
        });
      }
    });
  }

  private async hydrateAllFromDb(): Promise<void> {
    if (!this.db) return;
    const db = this.db;

    const [
      settingsRow,
      counterRows,
      items,
      movements,
      invoices,
      heldBills,
      physicalCounts,
      rawPurchaseBills,
      vendors,
      vendorLedger,
      rawOcrQueue,
      blobs,
    ] = await Promise.all([
      db.adminSettings.get('store'),
      db.counters.toArray(),
      db.items.toArray(),
      db.movements.toArray(),
      db.invoices.toArray(),
      db.heldBills.toArray(),
      db.physicalCounts.toArray(),
      db.purchaseBills.toArray(),
      db.vendors.toArray(),
      db.vendorLedger.toArray(),
      db.offlineOcrQueue.toArray(),
      db.blobs.toArray(),
    ]);

    if (settingsRow?.store) {
      const defaults = createDefaultAdminSettings();
      const mergedBusinesses = { ...defaults.businesses };
      for (const [id, biz] of Object.entries(settingsRow.store.businesses || {})) {
        const base = defaults.businesses[id] ?? Object.values(defaults.businesses)[0];
        mergedBusinesses[id] = {
          ...base,
          ...biz,
          featureFlags: { ...base.featureFlags, ...(biz.featureFlags ?? {}) },
          templates: {
            a4: { ...base.templates.a4, ...(biz.templates?.a4 ?? {}) },
            thermal80: { ...base.templates.thermal80, ...(biz.templates?.thermal80 ?? {}) },
            thermal58: { ...base.templates.thermal58, ...(biz.templates?.thermal58 ?? {}) },
          },
          printer: { ...base.printer, ...(biz.printer ?? {}) },
          whatsapp: { ...base.whatsapp, ...(biz.whatsapp ?? {}) },
          pdf: { ...base.pdf, ...(biz.pdf ?? {}) },
          device: { ...base.device, ...(biz.device ?? {}) },
        };
      }
      this.adminSettingsState = {
        activeBusinessId: mergedBusinesses[settingsRow.store.activeBusinessId]
          ? settingsRow.store.activeBusinessId
          : defaults.activeBusinessId,
        businesses: mergedBusinesses,
      };
    }

    const blobMap = new Map<string, StoredBlobRecord>();
    for (const b of blobs) {
      blobMap.set(b.id, b);
    }

    const businesses: Record<string, StoredBusinessBucket> = {};
    const ensure = (bizId: string): StoredBusinessBucket => {
      if (!businesses[bizId]) businesses[bizId] = createEmptyBucket(bizId);
      return businesses[bizId];
    };

    for (const bizId of Object.keys(this.adminSettingsState.businesses)) {
      ensure(bizId);
    }
    for (const r of items) ensure(r.businessId).items.push(r);
    for (const r of movements) ensure(r.businessId || 'biz-ks-electronics').movements.push(r);
    for (const r of invoices) ensure(r.businessId).invoices.push(r);
    for (const r of heldBills) ensure(r.businessId || 'biz-ks-electronics').heldBills.push(r);
    for (const r of physicalCounts) ensure(r.businessId).physicalCounts.push(r);
    for (const r of rawPurchaseBills) {
      ensure(r.businessId).purchaseBills.push(hydratePurchaseBillFromBlobs(r, blobMap));
    }
    for (const r of vendors) ensure(r.businessId).vendors.push(r);
    for (const r of vendorLedger) ensure(r.businessId).vendorLedger.push(r);
    for (const r of rawOcrQueue) {
      ensure(r.businessId || 'biz-ks-electronics').offlineOcrQueue.push(
        hydrateOcrQueueItemFromBlobs(r, blobMap),
      );
    }

    // Ensure seeded demo businesses exist if DB was partially initialized
    const defaults = createSeededRootState();
    for (const [bizId, seedBucket] of Object.entries(defaults.businesses)) {
      if (!businesses[bizId] || (businesses[bizId].items.length === 0 && items.length === 0)) {
        businesses[bizId] = seedBucket;
      }
    }

    this.rootState = { version: 2, businesses };
    const counterMap: Record<string, number> = {};
    for (const row of counterRows) {
      counterMap[row.businessId] = row.nextInvoiceSeq;
    }
    for (const [bizId, bucket] of Object.entries(businesses)) {
      counterMap[bizId] = counterMap[bizId] ?? defaultInvoiceCounterForBucket(bucket);
    }
    this.countersState = counterMap;
  }

  private ensureBucket(businessId: string): StoredBusinessBucket {
    if (!this.rootState.businesses[businessId]) {
      this.rootState.businesses[businessId] = createEmptyBucket(businessId);
      this.countersState[businessId] = 1;
    }
    return this.rootState.businesses[businessId];
  }

  private async writeBusinessBucketInTransaction(
    operation: string,
    businessId: string,
    bucket: StoredBusinessBucket,
    counterSeq: number,
  ): Promise<void> {
    if (!this.db) return;
    const db = this.db;
    const tables = [
      db.counters,
      db.items,
      db.movements,
      db.invoices,
      db.heldBills,
      db.physicalCounts,
      db.purchaseBills,
      db.vendors,
      db.vendorLedger,
      db.offlineOcrQueue,
      db.blobs,
    ];

    await db.transaction('rw', tables, async () => {
      await this.runBeforeCommitHook(operation);
      const now = new Date().toISOString();

      await Promise.all([
        db.items.where('businessId').equals(businessId).delete(),
        db.movements.where('businessId').equals(businessId).delete(),
        db.invoices.where('businessId').equals(businessId).delete(),
        db.heldBills.where('businessId').equals(businessId).delete(),
        db.physicalCounts.where('businessId').equals(businessId).delete(),
        db.purchaseBills.where('businessId').equals(businessId).delete(),
        db.vendors.where('businessId').equals(businessId).delete(),
        db.vendorLedger.where('businessId').equals(businessId).delete(),
        db.offlineOcrQueue.where('businessId').equals(businessId).delete(),
        db.blobs.where('businessId').equals(businessId).delete(),
      ]);

      await db.counters.put({
        businessId,
        nextInvoiceSeq: counterSeq,
        updatedAt: now,
      });

      const blobs: StoredBlobRecord[] = [];
      const pbRows: StoredPurchaseBillRecord[] = [];
      for (const pb of bucket.purchaseBills) {
        const { row, blob } = extractBlobFromPurchaseBill(businessId, pb);
        pbRows.push(row);
        if (blob) blobs.push(blob);
      }

      const ocrRows = [];
      for (const q of bucket.offlineOcrQueue) {
        const { row, blobs: pageBlobs } = extractBlobsFromOcrQueueItem(businessId, q);
        ocrRows.push(row);
        blobs.push(...pageBlobs);
      }

      if (bucket.items.length) await db.items.bulkPut(bucket.items);
      if (bucket.movements.length) await db.movements.bulkPut(bucket.movements);
      if (bucket.invoices.length) await db.invoices.bulkPut(bucket.invoices);
      if (bucket.heldBills.length) await db.heldBills.bulkPut(bucket.heldBills);
      if (bucket.physicalCounts.length) await db.physicalCounts.bulkPut(bucket.physicalCounts);
      if (pbRows.length) await db.purchaseBills.bulkPut(pbRows);
      if (bucket.vendors.length) await db.vendors.bulkPut(bucket.vendors);
      if (bucket.vendorLedger.length) await db.vendorLedger.bulkPut(bucket.vendorLedger);
      if (ocrRows.length) await db.offlineOcrQueue.bulkPut(ocrRows);
      if (blobs.length) await db.blobs.bulkPut(blobs);
    });
  }

  async retryFailedPersistence(): Promise<void> {
    if (!this.db) {
      this.setStorageError(null);
      return;
    }
    await this.enqueueDbCommit('retry_full_persistence', undefined, async () => {
      await this.persistFullStateToDb('retry_full_persistence');
    });
    await this.flush();
  }

  getAdminSettings(): AdminSettingsStore {
    return JSON.parse(JSON.stringify(this.adminSettingsState)) as AdminSettingsStore;
  }

  saveAdminSettings(settings: AdminSettingsStore): void {
    this.adminSettingsState = JSON.parse(JSON.stringify(settings)) as AdminSettingsStore;
    const snapshot = this.adminSettingsState;
    this.enqueueDbCommit('saveAdminSettings', undefined, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.adminSettings], async () => {
        await this.runBeforeCommitHook('saveAdminSettings');
        await this.db!.adminSettings.put({
          id: 'store',
          store: snapshot,
          updatedAt: new Date().toISOString(),
        });
      });
    });
  }

  updateBusinessFeatureFlags(
    businessId: string,
    patch: Partial<BusinessFeatureFlags>,
  ): AdminSettingsStore {
    const current = this.getAdminSettings();
    const target = current.businesses[businessId];
    if (!target) return current;
    const next: AdminSettingsStore = {
      ...current,
      businesses: {
        ...current.businesses,
        [businessId]: {
          ...target,
          featureFlags: {
            ...target.featureFlags,
            ...patch,
          },
          updatedAt: new Date().toISOString(),
        },
      },
    };
    this.saveAdminSettings(next);
    return next;
  }

  getInvoiceCounter(businessId: string): number {
    const bucket = this.ensureBucket(businessId);
    if (typeof this.countersState[businessId] !== 'number') {
      this.countersState[businessId] = defaultInvoiceCounterForBucket(bucket);
    }
    return this.countersState[businessId];
  }

  saveInvoiceCounter(businessId: string, nextSeq: number): number {
    const normalized = Math.max(1, Math.floor(nextSeq));
    this.countersState[businessId] = normalized;
    this.enqueueDbCommit('saveInvoiceCounter', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.counters], async () => {
        await this.runBeforeCommitHook('saveInvoiceCounter');
        await this.db!.counters.put({
          businessId,
          nextInvoiceSeq: normalized,
          updatedAt: new Date().toISOString(),
        });
      });
    });
    return normalized;
  }

  listItems(businessId: string): ManagedProduct[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.items
      .filter((i) => i.businessId === businessId)
      .map(fromStoredItem);
  }

  saveItem(businessId: string, item: ManagedProduct): ManagedProduct {
    const bucket = this.ensureBucket(businessId);
    const stored = toStoredItem(businessId, item);
    const exists = bucket.items.some((i) => i.id === stored.id);
    bucket.items = exists
      ? bucket.items.map((i) => (i.id === stored.id ? stored : i))
      : [stored, ...bucket.items];
    this.enqueueDbCommit('saveItem', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.items], async () => {
        await this.runBeforeCommitHook('saveItem');
        await this.db!.items.put(stored);
      });
    });
    return fromStoredItem(stored);
  }

  saveItems(businessId: string, items: ManagedProduct[]): ManagedProduct[] {
    const bucket = this.ensureBucket(businessId);
    const storedRows = items.map((i) => toStoredItem(businessId, i));
    bucket.items = storedRows;
    this.enqueueDbCommit('saveItems', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.items], async () => {
        await this.runBeforeCommitHook('saveItems');
        await this.db!.items.where('businessId').equals(businessId).delete();
        if (storedRows.length) await this.db!.items.bulkPut(storedRows);
      });
    });
    return storedRows.map(fromStoredItem);
  }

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
  ): ManagedProduct[] {
    const idSet = new Set(itemIds);
    const now = new Date().toISOString();
    const items = this.listItems(businessId).map((item) => {
      if (!idSet.has(item.id)) return item;
      let nextPrice = item.price;
      if (update.sellable) {
        if (typeof update.price === 'number' && update.price > 0) {
          nextPrice = roundMoney(update.price);
        } else if (
          update.marginType &&
          typeof update.marginValue === 'number' &&
          item.purchasePrice > 0
        ) {
          nextPrice = computeSellingPriceFromMargin(
            item.purchasePrice,
            update.marginType,
            update.marginValue,
          );
        }
      }
      return {
        ...item,
        sellable: update.sellable,
        price: nextPrice,
        categoryId: update.categoryId || item.categoryId,
        marginType: update.marginType ?? item.marginType,
        marginValue:
          typeof update.marginValue === 'number' ? update.marginValue : item.marginValue,
        updatedAt: now,
      };
    });
    return this.saveItems(businessId, items);
  }

  listMovements(businessId: string): StockMovement[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.movements.filter((m) => m.businessId === businessId);
  }

  saveMovements(businessId: string, movements: StockMovement[]): StockMovement[] {
    const bucket = this.ensureBucket(businessId);
    const rows = movements.map((m) => ({
      ...m,
      id: isValidUuid(m.id) ? m.id : generateUuid(),
      businessId,
    }));
    bucket.movements = rows;
    this.enqueueDbCommit('saveMovements', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.movements], async () => {
        await this.runBeforeCommitHook('saveMovements');
        await this.db!.movements.where('businessId').equals(businessId).delete();
        if (rows.length) await this.db!.movements.bulkPut(rows);
      });
    });
    return rows;
  }

  listInvoices(businessId: string): CompletedBill[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.invoices
      .filter((inv) => inv.businessId === businessId)
      .map(fromStoredInvoice);
  }

  saveInvoices(businessId: string, invoices: CompletedBill[]): CompletedBill[] {
    const bucket = this.ensureBucket(businessId);
    const rows = invoices.map((inv) => toStoredInvoice(businessId, inv));
    bucket.invoices = rows;
    this.enqueueDbCommit('saveInvoices', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.invoices], async () => {
        await this.runBeforeCommitHook('saveInvoices');
        await this.db!.invoices.where('businessId').equals(businessId).delete();
        if (rows.length) await this.db!.invoices.bulkPut(rows);
      });
    });
    return rows.map(fromStoredInvoice);
  }

  listHeldBills(businessId: string): HeldBill[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.heldBills.filter((h) => !h.businessId || h.businessId === businessId);
  }

  saveHeldBills(businessId: string, heldBills: HeldBill[]): HeldBill[] {
    const bucket = this.ensureBucket(businessId);
    const rows = heldBills.map((h) => ({
      ...h,
      id: isValidUuid(h.id) ? h.id : generateUuid(),
      businessId,
    }));
    bucket.heldBills = rows;
    this.enqueueDbCommit('saveHeldBills', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.heldBills], async () => {
        await this.runBeforeCommitHook('saveHeldBills');
        await this.db!.heldBills.where('businessId').equals(businessId).delete();
        if (rows.length) await this.db!.heldBills.bulkPut(rows);
      });
    });
    return rows;
  }

  listPhysicalCounts(businessId: string): PhysicalStockCountRecord[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.physicalCounts.filter((p) => p.businessId === businessId);
  }

  savePhysicalCounts(
    businessId: string,
    counts: PhysicalStockCountRecord[],
  ): PhysicalStockCountRecord[] {
    const bucket = this.ensureBucket(businessId);
    const rows = counts.map((c) => ({
      ...c,
      id: isValidUuid(c.id) ? c.id : generateUuid(),
      businessId,
    }));
    bucket.physicalCounts = rows;
    this.enqueueDbCommit('savePhysicalCounts', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.physicalCounts], async () => {
        await this.runBeforeCommitHook('savePhysicalCounts');
        await this.db!.physicalCounts.where('businessId').equals(businessId).delete();
        if (rows.length) await this.db!.physicalCounts.bulkPut(rows);
      });
    });
    return rows;
  }

  listPurchaseBills(businessId: string): PurchaseBill[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.purchaseBills
      .filter((b) => b.businessId === businessId)
      .map(fromStoredPurchaseBill);
  }

  savePurchaseBills(businessId: string, bills: PurchaseBill[]): PurchaseBill[] {
    const bucket = this.ensureBucket(businessId);
    const storedRows = bills.map((b) => toStoredPurchaseBill(businessId, b));
    bucket.purchaseBills = storedRows;
    this.enqueueDbCommit('savePurchaseBills', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.purchaseBills, this.db.blobs], async () => {
        await this.runBeforeCommitHook('savePurchaseBills');
        await this.db!.purchaseBills.where('businessId').equals(businessId).delete();
        const existingPhotoBlobs = await this.db!.blobs
          .where('businessId')
          .equals(businessId)
          .filter((b) => b.ownerType === 'purchase_bill_photo')
          .primaryKeys();
        if (existingPhotoBlobs.length) {
          await this.db!.blobs.bulkDelete(existingPhotoBlobs);
        }
        const pbRows: StoredPurchaseBillRecord[] = [];
        const newBlobs: StoredBlobRecord[] = [];
        for (const pb of storedRows) {
          const { row, blob } = extractBlobFromPurchaseBill(businessId, pb);
          pbRows.push(row);
          if (blob) newBlobs.push(blob);
        }
        if (pbRows.length) await this.db!.purchaseBills.bulkPut(pbRows);
        if (newBlobs.length) await this.db!.blobs.bulkPut(newBlobs);
      });
    });
    return storedRows.map(fromStoredPurchaseBill);
  }

  listVendors(businessId: string): VendorRecord[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.vendors
      .filter((v) => v.businessId === businessId)
      .map(fromStoredVendor);
  }

  saveVendors(businessId: string, vendors: VendorRecord[]): VendorRecord[] {
    const bucket = this.ensureBucket(businessId);
    const rows = vendors.map((v) => toStoredVendor(businessId, v));
    bucket.vendors = rows;
    this.enqueueDbCommit('saveVendors', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.vendors], async () => {
        await this.runBeforeCommitHook('saveVendors');
        await this.db!.vendors.where('businessId').equals(businessId).delete();
        if (rows.length) await this.db!.vendors.bulkPut(rows);
      });
    });
    return rows.map(fromStoredVendor);
  }

  listVendorLedger(businessId: string): VendorLedgerEntry[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.vendorLedger
      .filter((e) => e.businessId === businessId)
      .map(fromStoredVendorLedger);
  }

  saveVendorLedger(businessId: string, entries: VendorLedgerEntry[]): VendorLedgerEntry[] {
    const bucket = this.ensureBucket(businessId);
    const rows = entries.map((e) => toStoredVendorLedger(businessId, e));
    bucket.vendorLedger = rows;
    this.enqueueDbCommit('saveVendorLedger', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.vendorLedger], async () => {
        await this.runBeforeCommitHook('saveVendorLedger');
        await this.db!.vendorLedger.where('businessId').equals(businessId).delete();
        if (rows.length) await this.db!.vendorLedger.bulkPut(rows);
      });
    });
    return rows.map(fromStoredVendorLedger);
  }

  listOfflineOcrQueue(businessId: string): OfflineOcrQueueItem[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.offlineOcrQueue.filter((q) => q.businessId === businessId);
  }

  saveOfflineOcrQueue(
    businessId: string,
    items: OfflineOcrQueueItem[],
  ): OfflineOcrQueueItem[] {
    const bucket = this.ensureBucket(businessId);
    const normalized = items.map((q) => ({
      ...q,
      id: isValidUuid(q.id) ? q.id : generateUuid(),
      businessId,
    }));
    bucket.offlineOcrQueue = normalized;
    this.enqueueDbCommit('saveOfflineOcrQueue', businessId, async () => {
      if (!this.db) return;
      await this.db.transaction('rw', [this.db.offlineOcrQueue, this.db.blobs], async () => {
        await this.runBeforeCommitHook('saveOfflineOcrQueue');
        await this.db!.offlineOcrQueue.where('businessId').equals(businessId).delete();
        const oldOcrBlobs = await this.db!.blobs
          .where('businessId')
          .equals(businessId)
          .filter((b) => b.ownerType === 'ocr_page')
          .primaryKeys();
        if (oldOcrBlobs.length) {
          await this.db!.blobs.bulkDelete(oldOcrBlobs);
        }
        const ocrRows = [];
        const newBlobs: StoredBlobRecord[] = [];
        for (const q of normalized) {
          const { row, blobs } = extractBlobsFromOcrQueueItem(businessId, q);
          ocrRows.push(row);
          newBlobs.push(...blobs);
        }
        if (ocrRows.length) await this.db!.offlineOcrQueue.bulkPut(ocrRows);
        if (newBlobs.length) await this.db!.blobs.bulkPut(newBlobs);
      });
    });
    return normalized;
  }

  private stageAtomicTransaction<T>(
    businessId: string,
    work: (tx: AtomicTransactionContext) => T,
  ): { result: T; nextBucket: StoredBusinessBucket; nextCounter: number } {
    const bucket = this.ensureBucket(businessId);
    let stagedItems: ManagedProduct[] = bucket.items.map(fromStoredItem);
    let stagedMovements: StockMovement[] = bucket.movements.map((m) => ({ ...m }));
    let stagedInvoices: CompletedBill[] = bucket.invoices.map(fromStoredInvoice);
    let stagedCounter: number = this.getInvoiceCounter(businessId);
    let stagedCounts: PhysicalStockCountRecord[] = bucket.physicalCounts.map((c) => ({
      ...c,
      entries: c.entries.map((e) => ({ ...e })),
    }));
    let stagedPurchaseBills: PurchaseBill[] = bucket.purchaseBills.map(fromStoredPurchaseBill);
    let stagedVendors: VendorRecord[] = bucket.vendors.map(fromStoredVendor);
    let stagedVendorLedger: VendorLedgerEntry[] = bucket.vendorLedger.map(fromStoredVendorLedger);

    const tx: AtomicTransactionContext = {
      getItems: () => stagedItems.map((i) => ({ ...i })),
      saveItems: (next) => {
        stagedItems = next.map((i) => ({ ...i, businessId }));
      },
      getMovements: () => stagedMovements.map((m) => ({ ...m })),
      saveMovements: (next) => {
        stagedMovements = next.map((m) => ({
          ...m,
          id: isValidUuid(m.id) ? m.id : generateUuid(),
          businessId,
        }));
      },
      getInvoices: () => stagedInvoices.map((inv) => ({ ...inv })),
      saveInvoices: (next) => {
        stagedInvoices = next.map((inv) => ({
          ...inv,
          id: inv.id && isValidUuid(inv.id) ? inv.id : generateUuid(),
          businessId,
        }));
      },
      getInvoiceCounter: () => stagedCounter,
      saveInvoiceCounter: (nextSeq) => {
        stagedCounter = Math.max(1, Math.floor(nextSeq));
      },
      getPhysicalCounts: () => stagedCounts.map((c) => ({ ...c })),
      savePhysicalCounts: (next) => {
        stagedCounts = next.map((c) => ({
          ...c,
          id: isValidUuid(c.id) ? c.id : generateUuid(),
          businessId,
        }));
      },
      getPurchaseBills: () =>
        stagedPurchaseBills.map((b) => ({
          ...b,
          lines: b.lines.map((l) => ({ ...l })),
          payments: b.payments.map((p) => ({ ...p })),
          auditHistory: b.auditHistory.map((a) => ({ ...a })),
        })),
      savePurchaseBills: (next) => {
        stagedPurchaseBills = next.map((b) => ({
          ...b,
          id: isValidUuid(b.id) ? b.id : generateUuid(),
          businessId,
        }));
      },
      getVendors: () => stagedVendors.map((v) => ({ ...v })),
      saveVendors: (next) => {
        stagedVendors = next.map((v) => ({
          ...v,
          id: isValidUuid(v.id) ? v.id : generateUuid(),
          businessId,
        }));
      },
      getVendorLedger: () => stagedVendorLedger.map((e) => ({ ...e })),
      saveVendorLedger: (next) => {
        stagedVendorLedger = next.map((e) => ({
          ...e,
          id: isValidUuid(e.id) ? e.id : generateUuid(),
          businessId,
        }));
      },
    };

    const result = work(tx);
    const nextBucket: StoredBusinessBucket = {
      ...bucket,
      items: stagedItems.map((i) => toStoredItem(businessId, i)),
      movements: stagedMovements,
      invoices: stagedInvoices.map((inv) => toStoredInvoice(businessId, inv)),
      physicalCounts: stagedCounts,
      purchaseBills: stagedPurchaseBills.map((b) => toStoredPurchaseBill(businessId, b)),
      vendors: stagedVendors.map((v) => toStoredVendor(businessId, v)),
      vendorLedger: stagedVendorLedger.map((e) => toStoredVendorLedger(businessId, e)),
    };
    return { result, nextBucket, nextCounter: stagedCounter };
  }

  runAtomicTransaction<T>(
    businessId: string,
    work: (tx: AtomicTransactionContext) => T,
  ): T {
    const { result, nextBucket, nextCounter } = this.stageAtomicTransaction(businessId, work);
    this.rootState.businesses[businessId] = nextBucket;
    this.countersState[businessId] = nextCounter;
    const commitBucket = cloneBucket(nextBucket);

    this.enqueueDbCommit('runAtomicTransaction', businessId, async () => {
      await this.writeBusinessBucketInTransaction(
        'runAtomicTransaction',
        businessId,
        commitBucket,
        nextCounter,
      );
    });
    return result;
  }

  async runAtomicTransactionAsync<T>(
    businessId: string,
    work: (tx: AtomicTransactionContext) => T,
  ): Promise<T> {
    const previousBucket = cloneBucket(this.ensureBucket(businessId));
    const previousCounter = this.getInvoiceCounter(businessId);
    const { result, nextBucket, nextCounter } = this.stageAtomicTransaction(businessId, work);
    const commitBucket = cloneBucket(nextBucket);

    this.rootState.businesses[businessId] = nextBucket;
    this.countersState[businessId] = nextCounter;

    try {
      await this.enqueueDbCommit('runAtomicTransactionAsync', businessId, async () => {
        await this.writeBusinessBucketInTransaction(
          'runAtomicTransactionAsync',
          businessId,
          commitBucket,
          nextCounter,
        );
      });
      return result;
    } catch (err) {
      // Roll back in-memory mirror if IndexedDB commit failed
      this.rootState.businesses[businessId] = previousBucket;
      this.countersState[businessId] = previousCounter;
      throw err;
    }
  }

  async getStorageUsage(): Promise<StorageUsageInfo> {
    let usageBytes = 0;
    let quotaBytes = 0;
    let persisted: boolean | null = this.persistedFlag;
    let estimatedFromRecords = false;

    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (typeof navigator.storage.persisted === 'function') {
        try {
          persisted = await navigator.storage.persisted();
          this.persistedFlag = persisted;
        } catch {
          // ignore
        }
      }
      if (typeof navigator.storage.estimate === 'function') {
        try {
          const est = await navigator.storage.estimate();
          usageBytes = est.usage ?? 0;
          quotaBytes = est.quota ?? 0;
        } catch {
          // fallback below
        }
      }
    }

    let tableCounts = {
      items: 0,
      invoices: 0,
      purchaseBills: 0,
      movements: 0,
      vendors: 0,
      blobs: 0,
    };
    let blobBytes = 0;

    if (this.db) {
      const [items, invoices, purchaseBills, movements, vendors, blobs] = await Promise.all([
        this.db.items.count(),
        this.db.invoices.count(),
        this.db.purchaseBills.count(),
        this.db.movements.count(),
        this.db.vendors.count(),
        this.db.blobs.toArray(),
      ]);
      tableCounts = {
        items,
        invoices,
        purchaseBills,
        movements,
        vendors,
        blobs: blobs.length,
      };
      blobBytes = blobs.reduce((sum, b) => sum + (b.sizeBytes || b.data.length), 0);
    } else {
      for (const b of Object.values(this.rootState.businesses)) {
        tableCounts.items += b.items.length;
        tableCounts.invoices += b.invoices.length;
        tableCounts.purchaseBills += b.purchaseBills.length;
        tableCounts.movements += b.movements.length;
        tableCounts.vendors += b.vendors.length;
      }
    }

    if (usageBytes === 0) {
      estimatedFromRecords = true;
      const serializedSize = JSON.stringify({
        admin: this.adminSettingsState,
        businesses: this.rootState.businesses,
      }).length;
      usageBytes = serializedSize + blobBytes;
      if (quotaBytes === 0) {
        quotaBytes = 250 * 1024 * 1024;
      }
    }

    const percentUsed =
      quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 1000) / 10) : 0;

    return {
      usageBytes,
      quotaBytes,
      percentUsed,
      persisted,
      estimatedFromRecords,
      tableCounts,
      blobBytes,
    };
  }

  async exportBackupJson(): Promise<string> {
    await this.flush().catch(() => {
      // Allow emergency export even when IndexedDB failed so user never loses UI data!
    });
    return JSON.stringify(
      {
        schema: 'ks-billing-backup-v1',
        exportedAt: new Date().toISOString(),
        adminSettings: this.adminSettingsState,
        counters: this.countersState,
        businesses: this.rootState.businesses,
      },
      null,
      2,
    );
  }

  async importBackupJson(jsonText: string): Promise<{
    businessCount: number;
    itemCount: number;
    invoiceCount: number;
    purchaseBillCount: number;
  }> {
    let parsed: {
      schema?: string;
      adminSettings?: AdminSettingsStore;
      counters?: Record<string, number>;
      businesses?: Record<string, Partial<StoredBusinessBucket>>;
    };
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error('Invalid JSON backup file.');
    }

    if (!parsed || typeof parsed !== 'object' || !parsed.businesses) {
      throw new Error('Backup file is missing KS Billing business records.');
    }

    const prevRoot = JSON.parse(JSON.stringify(this.rootState)) as RepositoryRootState;
    const prevAdmin = JSON.parse(JSON.stringify(this.adminSettingsState)) as AdminSettingsStore;
    const prevCounters = { ...this.countersState };

    try {
      if (parsed.adminSettings?.businesses) {
        this.adminSettingsState = parsed.adminSettings;
      }
      this.mergeBusinessesIntoRoot(parsed.businesses);
      if (parsed.counters && typeof parsed.counters === 'object') {
        this.countersState = { ...this.countersState, ...parsed.counters };
      }

      if (this.db) {
        await this.enqueueDbCommit('importBackupJson', undefined, async () => {
          await this.persistFullStateToDb('importBackupJson');
        });
        await this.flush();
      }
    } catch (err) {
      this.rootState = prevRoot;
      this.adminSettingsState = prevAdmin;
      this.countersState = prevCounters;
      throw err;
    }

    const buckets = Object.values(this.rootState.businesses);
    return {
      businessCount: buckets.length,
      itemCount: buckets.reduce((s, b) => s + b.items.length, 0),
      invoiceCount: buckets.reduce((s, b) => s + b.invoices.length, 0),
      purchaseBillCount: buckets.reduce((s, b) => s + b.purchaseBills.length, 0),
    };
  }

  inspectRawStoredItems(businessId: string): StoredItemRecord[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.items.map((i) => ({ ...i }));
  }

  inspectRawStoredInvoices(businessId: string): StoredInvoiceRecord[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.invoices.map((i) => ({ ...i }));
  }

  inspectRawStoredPurchaseBills(businessId: string): StoredPurchaseBillRecord[] {
    const bucket = this.ensureBucket(businessId);
    return bucket.purchaseBills.map((b) => ({ ...b }));
  }

  async inspectRawBlobs(businessId: string): Promise<StoredBlobRecord[]> {
    if (!this.db) return [];
    await this.flush().catch(() => {});
    return this.db.blobs.where('businessId').equals(businessId).toArray();
  }

  /** Exposed strictly for tests/verification to inspect normalized Dexie tables directly. */
  getDexieDb(): KsBillingDexieDb | null {
    return this.db;
  }
}

export const ksBillingRepository: IKsBillingRepository = new LocalBillingRepository();
export { MemoryStorage };
