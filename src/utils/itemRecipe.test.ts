import assert from 'node:assert/strict';
import test from 'node:test';
import { CASH_BILL_CUSTOMER } from '../data/catalog';
import {
  LocalBillingRepository,
  MemoryStorage,
} from '../repositories/localBillingRepository';
import { CompletedBill } from '../types/billing';
import { ManagedProduct } from '../types/inventory';
import { createFeatureFlagsForPreset } from './adminSettings';
import { addProductToCart, calculateBillSummary } from './billing';
import { getStockStatus, parseProductCsv } from './inventoryLogic';
import {
  InsufficientStockError,
  buildPhysicalStockCount,
  calculateRecipeMetrics,
  cancelOrReturnInvoiceAtomic,
  computeInventoryReports,
  confirmInvoiceWithStockAtomic,
  convertUnitQty,
  getSellableBillingItems,
  normalizeItemUnitConfig,
} from './itemRecipeLogic';
import { generateUuid, isValidUuid, paiseToRupees, rupeesToPaise } from './money';

function createTestRepo() {
  return new LocalBillingRepository(new MemoryStorage());
}

function makeBill(
  businessId: string,
  invoiceNumber: string,
  lines: { product: ManagedProduct; qty: number }[],
): CompletedBill {
  let cart = [] as ReturnType<typeof addProductToCart>;
  for (const line of lines) {
    cart = addProductToCart(cart, line.product, line.qty);
  }
  const summary = calculateBillSummary(cart, { type: 'percent', value: 0 }, true, true);
  return {
    id: generateUuid(),
    businessId,
    invoiceNumber,
    createdAt: '13 Dec 2026, 10:30 AM',
    customer: CASH_BILL_CUSTOMER,
    items: cart,
    summary,
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: true,
    paymentMethod: 'Cash',
    amountTendered: summary.grandTotal,
    changeDue: 0,
    note: '',
    modeUsed: 'touch',
    status: 'Confirmed',
  };
}

test('Money boundary converts rupees to integer paise cleanly & UUIDs are valid', () => {
  assert.equal(rupeesToPaise(19.99), 1999);
  assert.equal(rupeesToPaise(240.5), 24050);
  assert.equal(paiseToRupees(1999), 19.99);
  assert.equal(Number.isInteger(rupeesToPaise(123.456)), true);
  assert.equal(isValidUuid(generateUuid()), true);
  assert.equal(isValidUuid('p-101'), false);
});

test('Unit conversions work accurately for kg<->g, l<->ml, and box<->nos', () => {
  const kgCfg = normalizeItemUnitConfig('kg');
  assert.equal(convertUnitQty(250, 'g', 'kg', kgCfg), 0.25);
  assert.equal(convertUnitQty(1.5, 'kg', 'g', kgCfg), 1500);

  const lCfg = normalizeItemUnitConfig('l');
  assert.equal(convertUnitQty(150, 'ml', 'l', lCfg), 0.15);
  assert.equal(convertUnitQty(2, 'l', 'ml', lCfg), 2000);

  const boxCfg = normalizeItemUnitConfig('box', {
    purchaseUnit: 'box',
    stockUnit: 'Nos',
    usageUnit: 'Nos',
    purchaseToStockFactor: 24,
    stockToUsageFactor: 1,
  });
  assert.equal(convertUnitQty(2, 'box', 'Nos', boxCfg), 48);
  assert.equal(convertUnitQty(12, 'Nos', 'box', boxCfg), 0.5);
});

test('Direct sale deducts stock atomically and persists integer paise + UUID + businessId in storage', () => {
  const repo = createTestRepo();
  const bizId = 'biz-ks-electronics';
  const settings = repo.getAdminSettings();
  const flags = settings.businesses[bizId].featureFlags;

  const itemsBefore = repo.listItems(bizId);
  assert.ok(itemsBefore.length > 0);
  for (const item of itemsBefore) {
    assert.equal(item.businessId, bizId);
    assert.equal(isValidUuid(item.id), true);
    assert.equal(item.trackStock, true);
    assert.equal(item.sellable, true);
    assert.equal(item.sellMode, 'direct');
  }

  // Raw storage stores integer paise, never floating-point rupee prices
  const rawItems = repo.inspectRawStoredItems(bizId);
  assert.ok(rawItems.length > 0);
  for (const raw of rawItems) {
    assert.equal(Number.isInteger(raw.pricePaise), true);
    assert.equal(Number.isInteger(raw.purchasePricePaise), true);
    assert.equal(raw.businessId, bizId);
    assert.equal(isValidUuid(raw.id), true);
  }

  const target = itemsBefore.find((p) => p.stock >= 5)!;
  const startingStock = target.stock;
  const bill = makeBill(bizId, 'KS-2026-1001', [{ product: target, qty: 3 }]);

  const result = repo.runAtomicTransaction(bizId, (tx) => {
    const confirmed = confirmInvoiceWithStockAtomic({
      businessId: bizId,
      bill,
      items: tx.getItems(),
      movements: tx.getMovements(),
      featureFlags: flags,
      actorName: 'Karthik S.',
    });
    tx.saveItems(confirmed.items);
    tx.saveMovements(confirmed.movements);
    tx.saveInvoices([confirmed.bill, ...tx.getInvoices()]);
    return confirmed;
  });

  const updated = repo.listItems(bizId).find((p) => p.id === target.id)!;
  assert.equal(updated.stock, startingStock - 3);
  assert.equal(result.createdMovements.length, 1);
  assert.equal(result.createdMovements[0].changedQty, -3);
  assert.equal(result.createdMovements[0].businessId, bizId);
  assert.equal(isValidUuid(result.createdMovements[0].id), true);

  // Verify raw invoice stored in integer paise
  const rawInv = repo.inspectRawStoredInvoices(bizId).find((i) => i.invoiceNumber === 'KS-2026-1001')!;
  assert.ok(rawInv);
  assert.equal(rawInv.businessId, bizId);
  assert.equal(isValidUuid(rawInv.id), true);
  assert.equal(Number.isInteger(rawInv.summaryPaise.grandTotalPaise), true);
  assert.equal(rawInv.summaryPaise.grandTotalPaise, rupeesToPaise(bill.summary.grandTotal));
});

test('Recipe sale deducts raw materials with kg<->g, l<->ml unit conversion and wastage %, and recalculates canMakePortions', () => {
  const repo = createTestRepo();
  const bizId = 'biz-ks-restaurant';
  const flags = repo.getAdminSettings().businesses[bizId].featureFlags;

  const items = repo.listItems(bizId);
  const biryaniFull = items.find((i) => i.shortName === 'Chicken Biryani Full')!;
  const rice = items.find((i) => i.shortName === 'Basmati Rice')!;
  const chicken = items.find((i) => i.shortName === 'Fresh Chicken')!;
  const oil = items.find((i) => i.shortName === 'Cooking Oil')!;
  const masala = items.find((i) => i.shortName === 'Biryani Masala')!;
  const ghee = items.find((i) => i.shortName === 'Cow Ghee')!;

  assert.equal(biryaniFull.sellMode, 'recipe');
  assert.equal(biryaniFull.trackStock, false);
  assert.equal(biryaniFull.sellable, true);
  assert.equal(rice.sellable, false);
  assert.equal(rice.trackStock, true);

  // Billing items MUST exclude raw materials and include canMakePortions for recipes
  const sellableBefore = getSellableBillingItems(items);
  assert.equal(sellableBefore.some((p) => p.id === rice.id), false);
  assert.equal(sellableBefore.some((p) => p.id === chicken.id), false);
  const biryaniBilling = sellableBefore.find((p) => p.id === biryaniFull.id)!;
  assert.ok(biryaniBilling);
  assert.ok((biryaniBilling.canMakePortions ?? 0) > 0);

  // Sell 2 portions of Chicken Biryani (Full) (wastage 5%)
  // Basmati Rice: 200g * 2 * 1.05 = 420g = 0.42 kg -> 10 - 0.42 = 9.58 kg
  // Fresh Chicken: 250g * 2 * 1.05 = 525g = 0.525 kg -> 8 - 0.525 = 7.475 kg
  // Cooking Oil: 40ml * 2 * 1.05 = 84ml = 0.084 l -> 6 - 0.084 = 5.916 l
  // Biryani Masala: 1 Nos * 2 * 1.05 = 2.1 Nos -> 24 - 2.1 = 21.9 Nos
  // Cow Ghee: 20g * 2 * 1.05 = 42g = 0.042 kg -> 0.8 - 0.042 = 0.758 kg
  const bill = makeBill(bizId, 'KS-REST-001', [{ product: biryaniFull, qty: 2 }]);
  const confirmed = repo.runAtomicTransaction(bizId, (tx) => {
    const res = confirmInvoiceWithStockAtomic({
      businessId: bizId,
      bill,
      items: tx.getItems(),
      movements: tx.getMovements(),
      featureFlags: flags,
      actorName: 'Karthik S.',
    });
    tx.saveItems(res.items);
    tx.saveMovements(res.movements);
    tx.saveInvoices([res.bill, ...tx.getInvoices()]);
    return res;
  });

  const afterItems = repo.listItems(bizId);
  assert.equal(afterItems.find((i) => i.id === rice.id)!.stock, 9.58);
  assert.equal(afterItems.find((i) => i.id === chicken.id)!.stock, 7.475);
  assert.equal(afterItems.find((i) => i.id === oil.id)!.stock, 5.916);
  assert.equal(afterItems.find((i) => i.id === masala.id)!.stock, 21.9);
  assert.equal(afterItems.find((i) => i.id === ghee.id)!.stock, 0.758);
  assert.equal(confirmed.createdMovements.length, 5);
  assert.ok(confirmed.createdMovements.every((m) => m.type === 'Recipe Consumption'));
});

test('Cancel / Return bill atomically reverses both direct and recipe ingredient stock movements', () => {
  const repo = createTestRepo();
  const bizId = 'biz-ks-restaurant';
  const flags = repo.getAdminSettings().businesses[bizId].featureFlags;

  const items = repo.listItems(bizId);
  const biryaniFull = items.find((i) => i.shortName === 'Chicken Biryani Full')!;
  const water = items.find((i) => i.shortName === 'Water Bottle 1L')!;
  const rice = items.find((i) => i.shortName === 'Basmati Rice')!;
  const initialRice = rice.stock;
  const initialWater = water.stock;

  const bill = makeBill(bizId, 'KS-REST-002', [
    { product: biryaniFull, qty: 2 },
    { product: water, qty: 3 },
  ]);

  const sale = repo.runAtomicTransaction(bizId, (tx) => {
    const res = confirmInvoiceWithStockAtomic({
      businessId: bizId,
      bill,
      items: tx.getItems(),
      movements: tx.getMovements(),
      featureFlags: flags,
      actorName: 'Karthik S.',
    });
    tx.saveItems(res.items);
    tx.saveMovements(res.movements);
    tx.saveInvoices([res.bill, ...tx.getInvoices()]);
    return res;
  });

  assert.equal(repo.listItems(bizId).find((i) => i.id === rice.id)!.stock, 9.58);
  assert.equal(repo.listItems(bizId).find((i) => i.id === water.id)!.stock, initialWater - 3);

  const cancelled = repo.runAtomicTransaction(bizId, (tx) => {
    const res = cancelOrReturnInvoiceAtomic({
      businessId: bizId,
      invoiceId: sale.bill.id!,
      mode: 'Cancelled',
      reason: 'Customer changed order',
      items: tx.getItems(),
      movements: tx.getMovements(),
      invoices: tx.getInvoices(),
      actorName: 'Karthik S.',
    });
    tx.saveItems(res.items);
    tx.saveMovements(res.movements);
    tx.saveInvoices(res.invoices);
    return res;
  });

  assert.equal(cancelled.bill.status, 'Cancelled');
  assert.equal(cancelled.reversalMovements.length, 6); // 5 ingredients + 1 water bottle
  assert.equal(repo.listItems(bizId).find((i) => i.id === rice.id)!.stock, initialRice);
  assert.equal(repo.listItems(bizId).find((i) => i.id === water.id)!.stock, initialWater);

  // Double cancellation must be rejected
  assert.throws(() => {
    cancelOrReturnInvoiceAtomic({
      businessId: bizId,
      invoiceId: sale.bill.id!,
      mode: 'Cancelled',
      reason: 'Duplicate attempt',
      items: repo.listItems(bizId),
      movements: repo.listMovements(bizId),
      invoices: repo.listInvoices(bizId),
      actorName: 'Karthik S.',
    });
  });
});

test('Editing a recipe or raw material cost later NEVER alters frozen consumption snapshot on old bills', () => {
  const repo = createTestRepo();
  const bizId = 'biz-ks-restaurant';
  const flags = repo.getAdminSettings().businesses[bizId].featureFlags;

  const items = repo.listItems(bizId);
  const coffee = items.find((i) => i.shortName === 'Filter Coffee')!;
  const milk = items.find((i) => i.shortName === 'Fresh Milk')!;

  const bill = makeBill(bizId, 'KS-REST-003', [{ product: coffee, qty: 2 }]);
  const sale = repo.runAtomicTransaction(bizId, (tx) => {
    const res = confirmInvoiceWithStockAtomic({
      businessId: bizId,
      bill,
      items: tx.getItems(),
      movements: tx.getMovements(),
      featureFlags: flags,
      actorName: 'Karthik S.',
    });
    tx.saveItems(res.items);
    tx.saveMovements(res.movements);
    tx.saveInvoices([res.bill, ...tx.getInvoices()]);
    return res;
  });

  const snapshotBeforeEdit = JSON.parse(
    JSON.stringify(sale.bill.items[0].consumptionSnapshot),
  );
  assert.ok(snapshotBeforeEdit);
  assert.equal(snapshotBeforeEdit.wastagePercent, 4);
  assert.ok(snapshotBeforeEdit.totalCostPaise > 0);

  // Now drastically edit the Filter Coffee recipe (change wastage to 25% & double milk qty) AND triple milk price
  const editedItems = repo.listItems(bizId).map((item) => {
    if (item.id === milk.id) {
      return { ...item, purchasePrice: 180 };
    }
    if (item.id === coffee.id && item.recipe) {
      return {
        ...item,
        recipe: {
          ...item.recipe,
          wastagePercent: 25,
          ingredients: item.recipe.ingredients.map((ing) => ({
            ...ing,
            qtyPerPortion: ing.qtyPerPortion * 2,
          })),
        },
      };
    }
    return item;
  });
  repo.saveItems(bizId, editedItems);

  // Reload old invoice from repository — frozen snapshot MUST be byte-for-byte identical
  const reloadedBill = repo.listInvoices(bizId).find((inv) => inv.invoiceNumber === 'KS-REST-003')!;
  assert.deepEqual(reloadedBill.items[0].consumptionSnapshot, snapshotBeforeEdit);
});

test('Negative stock behavior: blocks with full rollback when OFF (Retail), allows with warning when ON (Restaurant)', () => {
  const repo = createTestRepo();

  // 1. Computer Shop (allowNegativeStock = false)
  const retailBizId = 'biz-ks-electronics';
  const retailFlags = repo.getAdminSettings().businesses[retailBizId].featureFlags;
  assert.equal(retailFlags.allowNegativeStock, false);

  const retailItems = repo.listItems(retailBizId);
  const lowStockItem = retailItems.find((p) => p.stock > 0 && p.stock <= 10)!;
  const healthyItem = retailItems.find((p) => p.id !== lowStockItem.id && p.stock >= 10)!;
  const healthyStockBefore = healthyItem.stock;
  const invoicesBefore = repo.listInvoices(retailBizId).length;

  const oversizedBill = makeBill(retailBizId, 'KS-RET-FAIL', [
    { product: healthyItem, qty: 1 },
    { product: lowStockItem, qty: lowStockItem.stock + 5 },
  ]);

  assert.throws(() => {
    repo.runAtomicTransaction(retailBizId, (tx) => {
      const res = confirmInvoiceWithStockAtomic({
        businessId: retailBizId,
        bill: oversizedBill,
        items: tx.getItems(),
        movements: tx.getMovements(),
        featureFlags: retailFlags,
        actorName: 'Karthik S.',
      });
      tx.saveItems(res.items);
      tx.saveMovements(res.movements);
      tx.saveInvoices([res.bill, ...tx.getInvoices()]);
      return res;
    });
  }, InsufficientStockError);

  // Atomic rollback guarantee: healthyItem was NOT deducted and invoice was NOT saved
  assert.equal(repo.listItems(retailBizId).find((p) => p.id === healthyItem.id)!.stock, healthyStockBefore);
  assert.equal(repo.listInvoices(retailBizId).length, invoicesBefore);

  // 2. Restaurant (allowNegativeStock = true)
  const restBizId = 'biz-ks-restaurant';
  const restFlags = repo.getAdminSettings().businesses[restBizId].featureFlags;
  assert.equal(restFlags.allowNegativeStock, true);

  const restItems = repo.listItems(restBizId);
  const biryaniFull = restItems.find((i) => i.shortName === 'Chicken Biryani Full')!;
  const chicken = restItems.find((i) => i.shortName === 'Fresh Chicken')!;

  // Sell 50 portions -> requires 50 * 250g * 1.05 = 13.125 kg chicken (only 8 kg in stock -> -5.125 kg)
  const bigPartyBill = makeBill(restBizId, 'KS-REST-NEG', [{ product: biryaniFull, qty: 50 }]);
  const restRes = repo.runAtomicTransaction(restBizId, (tx) => {
    const res = confirmInvoiceWithStockAtomic({
      businessId: restBizId,
      bill: bigPartyBill,
      items: tx.getItems(),
      movements: tx.getMovements(),
      featureFlags: restFlags,
      actorName: 'Karthik S.',
    });
    tx.saveItems(res.items);
    tx.saveMovements(res.movements);
    tx.saveInvoices([res.bill, ...tx.getInvoices()]);
    return res;
  });

  const updatedChicken = repo.listItems(restBizId).find((i) => i.id === chicken.id)!;
  assert.ok(updatedChicken.stock < 0);
  assert.equal(getStockStatus(updatedChicken.stock, updatedChicken.minStock), 'Negative Stock');
  assert.ok(restRes.negativeStockWarnings.length > 0);
});

test('Stock deduction timing setting kot_confirm skips immediate deduction while freezing snapshot', () => {
  const repo = createTestRepo();
  const bizId = 'biz-ks-restaurant';
  const kotFlags = {
    ...createFeatureFlagsForPreset('restaurant'),
    stockDeductionTrigger: 'kot_confirm' as const,
  };

  const items = repo.listItems(bizId);
  const biryaniFull = items.find((i) => i.shortName === 'Chicken Biryani Full')!;
  const rice = items.find((i) => i.shortName === 'Basmati Rice')!;
  const initialRice = rice.stock;

  const bill = makeBill(bizId, 'KS-KOT-001', [{ product: biryaniFull, qty: 3 }]);
  const res = confirmInvoiceWithStockAtomic({
    businessId: bizId,
    bill,
    items,
    movements: repo.listMovements(bizId),
    featureFlags: kotFlags,
    actorName: 'Karthik S.',
  });

  assert.equal(res.createdMovements.length, 0);
  assert.equal(res.items.find((i) => i.id === rice.id)!.stock, initialRice);
  assert.equal(res.bill.stockDeductedOn, 'kot_confirm');
  assert.ok(res.bill.items[0].consumptionSnapshot?.ingredients?.length);
});

test('Business isolation & non-destructive feature flags + bulk Make Sellable / Hide from Billing', () => {
  const repo = createTestRepo();
  const electronicsId = 'biz-ks-electronics';
  const restaurantId = 'biz-ks-restaurant';

  const elecCountBefore = repo.listItems(electronicsId).length;
  const restItemsBefore = repo.listItems(restaurantId);
  const rice = restItemsBefore.find((i) => i.shortName === 'Basmati Rice')!;
  assert.equal(rice.sellable, false);

  // Make Basmati Rice sellable in Restaurant -> must NOT affect Electronics
  const afterSellable = repo.bulkUpdateSellable(restaurantId, [rice.id], {
    sellable: true,
    price: 165,
  });
  assert.equal(afterSellable.find((i) => i.id === rice.id)!.sellable, true);
  assert.equal(afterSellable.find((i) => i.id === rice.id)!.price, 165);
  assert.equal(repo.listItems(electronicsId).length, elecCountBefore);
  assert.equal(
    repo.listItems(electronicsId).some((i) => i.id === rice.id),
    false,
  );

  // Hide back from billing -> stock preserved
  const afterHide = repo.bulkUpdateSellable(restaurantId, [rice.id], { sellable: false });
  assert.equal(afterHide.find((i) => i.id === rice.id)!.sellable, false);
  assert.equal(afterHide.find((i) => i.id === rice.id)!.stock, rice.stock);

  // Turning off recipe & raw material feature flags NEVER deletes existing restaurant data
  repo.updateBusinessFeatureFlags(restaurantId, {
    enableRecipes: false,
    enableRawMaterials: false,
  });
  const restAfterFlagOff = repo.listItems(restaurantId);
  assert.equal(restAfterFlagOff.length, restItemsBefore.length);
  assert.ok(restAfterFlagOff.some((i) => i.sellMode === 'recipe'));
});

test('Physical Stock Count, Recipe Costing, Reports, and zero fake barcodes in CSV import', () => {
  const repo = createTestRepo();
  const bizId = 'biz-ks-restaurant';
  const flags = repo.getAdminSettings().businesses[bizId].featureFlags;
  const items = repo.listItems(bizId);
  const biryaniFull = items.find((i) => i.shortName === 'Chicken Biryani Full')!;
  const rice = items.find((i) => i.shortName === 'Basmati Rice')!;

  // Recipe costing + suggested selling price
  const metrics = calculateRecipeMetrics(biryaniFull.recipe, items, 'percent', 100);
  assert.ok(metrics.totalCostPaise > 0);
  assert.ok(metrics.suggestedPriceRupees > metrics.totalCostRupees);
  assert.ok(metrics.canMakePortions > 0);

  // Record 1 sale then run reports
  const bill = makeBill(bizId, 'KS-RPT-001', [{ product: biryaniFull, qty: 2 }]);
  const sale = confirmInvoiceWithStockAtomic({
    businessId: bizId,
    bill,
    items,
    movements: repo.listMovements(bizId),
    featureFlags: flags,
    actorName: 'Karthik S.',
  });

  // Post physical stock count adjusting Basmati Rice from 9.58 -> 9.20 kg (-0.38 kg variance)
  const countRes = buildPhysicalStockCount({
    businessId: bizId,
    countedBy: 'Karthik S.',
    notes: 'Evening kitchen audit',
    countedQuantities: { [rice.id]: 9.2 },
    items: sale.items,
    movements: sale.movements,
  });
  assert.equal(countRes.adjustedCount, 1);
  assert.equal(countRes.items.find((i) => i.id === rice.id)!.stock, 9.2);
  assert.equal(countRes.record.entries[0].varianceQty, -0.38);

  const reports = computeInventoryReports(bizId, countRes.items, countRes.movements, [sale.bill]);
  assert.ok(reports.ingredientConsumption.length >= 4);
  assert.ok(
    reports.dishProfitability.some(
      (d) => d.itemId === biryaniFull.id && d.historicalProfitPaise > 0,
    ),
  );
  assert.ok(reports.stockSummary.length > 0);

  // CSV import must NEVER auto-fabricate barcodes when blank
  const parsed = parseProductCsv(
    'Name,SellingPrice,PurchasePrice,Stock,Unit,Barcode,Category\nRaw Spices Pack,150,120,5,kg,,other',
    items,
    bizId,
  );
  assert.equal(parsed.imported.length, 1);
  assert.equal(parsed.imported[0].barcode, '');
  assert.equal(parsed.imported[0].businessId, bizId);
  assert.equal(isValidUuid(parsed.imported[0].id), true);
});
