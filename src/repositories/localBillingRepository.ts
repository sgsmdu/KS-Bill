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
import { loadAdminSettings, saveAdminSettings } from '../utils/adminSettings';
import { addProductToCart, calculateBillSummary } from '../utils/billing';
import { computeSellingPriceFromMargin, roundMoney } from '../utils/inventoryLogic';
import { normalizeItemUnitConfig } from '../utils/itemRecipeLogic';
import { generateUuid, isValidUuid, paiseToRupees, rupeesToPaise } from '../utils/money';
import {
  AtomicTransactionContext,
  IKsBillingRepository,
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

const REPO_STORAGE_KEY = 'ks_billing_repo_paise_v2';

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

export class LocalBillingRepository implements IKsBillingRepository {
  private readonly storage: StorageLike;

  constructor(storage?: StorageLike) {
    if (storage) {
      this.storage = storage;
    } else if (typeof window !== 'undefined' && window.localStorage) {
      this.storage = window.localStorage;
    } else {
      this.storage = new MemoryStorage();
    }
  }

  private readRoot(): RepositoryRootState {
    try {
      const raw = this.storage.getItem(REPO_STORAGE_KEY);
      if (!raw) {
        const seeded = createSeededRootState();
        this.writeRoot(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw) as Partial<RepositoryRootState>;
      if (!parsed || parsed.version !== 2 || !parsed.businesses) {
        const seeded = createSeededRootState();
        this.writeRoot(seeded);
        return seeded;
      }
      // Ensure demo seed businesses and new bucket arrays exist without overwriting user data
      const defaults = createSeededRootState();
      let dirty = false;
      for (const [bizId, bucket] of Object.entries(defaults.businesses)) {
        if (!parsed.businesses[bizId]) {
          parsed.businesses[bizId] = bucket;
          dirty = true;
        } else {
          const existing = parsed.businesses[bizId] as Partial<StoredBusinessBucket>;
          if (!Array.isArray(existing.purchaseBills)) {
            existing.purchaseBills = bucket.purchaseBills;
            dirty = true;
          }
          if (!Array.isArray(existing.vendors)) {
            existing.vendors = bucket.vendors;
            dirty = true;
          }
          if (!Array.isArray(existing.vendorLedger)) {
            existing.vendorLedger = bucket.vendorLedger;
            dirty = true;
          }
          if (!Array.isArray(existing.offlineOcrQueue)) {
            existing.offlineOcrQueue = [];
            dirty = true;
          }
        }
      }
      const hydrated = parsed as RepositoryRootState;
      if (dirty) {
        this.writeRoot(hydrated);
      }
      return hydrated;
    } catch {
      const seeded = createSeededRootState();
      this.writeRoot(seeded);
      return seeded;
    }
  }

  private writeRoot(state: RepositoryRootState): void {
    try {
      this.storage.setItem(REPO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors in restricted iframe/private modes
    }
  }

  private ensureBucket(root: RepositoryRootState, businessId: string): StoredBusinessBucket {
    if (!root.businesses[businessId]) {
      root.businesses[businessId] = {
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
    const b = root.businesses[businessId];
    if (!Array.isArray(b.purchaseBills)) b.purchaseBills = [];
    if (!Array.isArray(b.vendors)) b.vendors = [];
    if (!Array.isArray(b.vendorLedger)) b.vendorLedger = [];
    if (!Array.isArray(b.offlineOcrQueue)) b.offlineOcrQueue = [];
    return b;
  }

  getAdminSettings(): AdminSettingsStore {
    return loadAdminSettings(this.storage);
  }

  saveAdminSettings(settings: AdminSettingsStore): void {
    saveAdminSettings(settings, this.storage);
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

  listItems(businessId: string): ManagedProduct[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.items
      .filter((i) => i.businessId === businessId)
      .map(fromStoredItem);
  }

  saveItem(businessId: string, item: ManagedProduct): ManagedProduct {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    const stored = toStoredItem(businessId, item);
    const exists = bucket.items.some((i) => i.id === stored.id);
    bucket.items = exists
      ? bucket.items.map((i) => (i.id === stored.id ? stored : i))
      : [stored, ...bucket.items];
    this.writeRoot(root);
    return fromStoredItem(stored);
  }

  saveItems(businessId: string, items: ManagedProduct[]): ManagedProduct[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.items = items.map((i) => toStoredItem(businessId, i));
    this.writeRoot(root);
    return bucket.items.map(fromStoredItem);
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
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.movements.filter((m) => m.businessId === businessId);
  }

  saveMovements(businessId: string, movements: StockMovement[]): StockMovement[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.movements = movements.map((m) => ({
      ...m,
      id: isValidUuid(m.id) ? m.id : generateUuid(),
      businessId,
    }));
    this.writeRoot(root);
    return bucket.movements;
  }

  listInvoices(businessId: string): CompletedBill[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.invoices
      .filter((inv) => inv.businessId === businessId)
      .map(fromStoredInvoice);
  }

  saveInvoices(businessId: string, invoices: CompletedBill[]): CompletedBill[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.invoices = invoices.map((inv) => toStoredInvoice(businessId, inv));
    this.writeRoot(root);
    return bucket.invoices.map(fromStoredInvoice);
  }

  listHeldBills(businessId: string): HeldBill[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.heldBills.filter((h) => !h.businessId || h.businessId === businessId);
  }

  saveHeldBills(businessId: string, heldBills: HeldBill[]): HeldBill[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.heldBills = heldBills.map((h) => ({
      ...h,
      id: isValidUuid(h.id) ? h.id : generateUuid(),
      businessId,
    }));
    this.writeRoot(root);
    return bucket.heldBills;
  }

  listPhysicalCounts(businessId: string): PhysicalStockCountRecord[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.physicalCounts.filter((p) => p.businessId === businessId);
  }

  savePhysicalCounts(
    businessId: string,
    counts: PhysicalStockCountRecord[],
  ): PhysicalStockCountRecord[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.physicalCounts = counts.map((c) => ({
      ...c,
      id: isValidUuid(c.id) ? c.id : generateUuid(),
      businessId,
    }));
    this.writeRoot(root);
    return bucket.physicalCounts;
  }

  listPurchaseBills(businessId: string): PurchaseBill[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.purchaseBills
      .filter((b) => b.businessId === businessId)
      .map(fromStoredPurchaseBill);
  }

  savePurchaseBills(businessId: string, bills: PurchaseBill[]): PurchaseBill[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.purchaseBills = bills.map((b) => toStoredPurchaseBill(businessId, b));
    this.writeRoot(root);
    return bucket.purchaseBills.map(fromStoredPurchaseBill);
  }

  listVendors(businessId: string): VendorRecord[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.vendors
      .filter((v) => v.businessId === businessId)
      .map(fromStoredVendor);
  }

  saveVendors(businessId: string, vendors: VendorRecord[]): VendorRecord[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.vendors = vendors.map((v) => toStoredVendor(businessId, v));
    this.writeRoot(root);
    return bucket.vendors.map(fromStoredVendor);
  }

  listVendorLedger(businessId: string): VendorLedgerEntry[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.vendorLedger
      .filter((e) => e.businessId === businessId)
      .map(fromStoredVendorLedger);
  }

  saveVendorLedger(businessId: string, entries: VendorLedgerEntry[]): VendorLedgerEntry[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.vendorLedger = entries.map((e) => toStoredVendorLedger(businessId, e));
    this.writeRoot(root);
    return bucket.vendorLedger.map(fromStoredVendorLedger);
  }

  listOfflineOcrQueue(businessId: string): OfflineOcrQueueItem[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.offlineOcrQueue.filter((q) => q.businessId === businessId);
  }

  saveOfflineOcrQueue(
    businessId: string,
    items: OfflineOcrQueueItem[],
  ): OfflineOcrQueueItem[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    bucket.offlineOcrQueue = items.map((q) => ({
      ...q,
      id: isValidUuid(q.id) ? q.id : generateUuid(),
      businessId,
    }));
    this.writeRoot(root);
    return bucket.offlineOcrQueue;
  }

  runAtomicTransaction<T>(
    businessId: string,
    work: (tx: AtomicTransactionContext) => T,
  ): T {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);

    // Stage deep-cloned working copies so any thrown error leaves storage 100% untouched
    let stagedItems: ManagedProduct[] = bucket.items.map(fromStoredItem);
    let stagedMovements: StockMovement[] = bucket.movements.map((m) => ({ ...m }));
    let stagedInvoices: CompletedBill[] = bucket.invoices.map(fromStoredInvoice);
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

    // Commit atomically in one write
    root.businesses[businessId] = {
      ...bucket,
      items: stagedItems.map((i) => toStoredItem(businessId, i)),
      movements: stagedMovements,
      invoices: stagedInvoices.map((inv) => toStoredInvoice(businessId, inv)),
      physicalCounts: stagedCounts,
      purchaseBills: stagedPurchaseBills.map((b) => toStoredPurchaseBill(businessId, b)),
      vendors: stagedVendors.map((v) => toStoredVendor(businessId, v)),
      vendorLedger: stagedVendorLedger.map((e) => toStoredVendorLedger(businessId, e)),
    };
    this.writeRoot(root);
    return result;
  }

  inspectRawStoredItems(businessId: string): StoredItemRecord[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.items.map((i) => ({ ...i }));
  }

  inspectRawStoredInvoices(businessId: string): StoredInvoiceRecord[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.invoices.map((i) => ({ ...i }));
  }

  inspectRawStoredPurchaseBills(businessId: string): StoredPurchaseBillRecord[] {
    const root = this.readRoot();
    const bucket = this.ensureBucket(root, businessId);
    return bucket.purchaseBills.map((b) => ({ ...b }));
  }
}

export const ksBillingRepository: IKsBillingRepository = new LocalBillingRepository();
export { MemoryStorage };
