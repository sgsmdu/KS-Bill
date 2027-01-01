import { BusinessFeatureFlags } from '../types/adminSettings';
import {
  CompletedBill,
  IngredientConsumptionSnapshot,
  InvoiceLineConsumptionSnapshot,
  Product,
} from '../types/billing';
import {
  ItemRecipe,
  ItemUnitConfig,
  ManagedProduct,
  MarginType,
  PhysicalStockCountEntry,
  PhysicalStockCountRecord,
  StockMovement,
  StockStatus,
  StockSyncStatus,
} from '../types/inventory';
import { computeSellingPriceFromMargin, getStockStatus, roundMoney } from './inventoryLogic';
import { calculateLineMetrics } from './billing';
import { generateUuid, paiseToRupees, rupeesToPaise } from './money';

export const STANDARD_UNIT_OPTIONS = ['Nos', 'kg', 'g', 'l', 'ml', 'box', 'Pack', 'Job'] as const;

export function roundQty(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function normalizeUnitName(unit: string): string {
  const clean = (unit || 'Nos').trim().toLowerCase();
  if (clean === 'kg' || clean === 'kgs' || clean === 'kilogram') return 'kg';
  if (clean === 'g' || clean === 'gm' || clean === 'gms' || clean === 'gram' || clean === 'grams') return 'g';
  if (clean === 'l' || clean === 'ltr' || clean === 'litre' || clean === 'liter') return 'l';
  if (clean === 'ml' || clean === 'millilitre' || clean === 'milliliter') return 'ml';
  if (clean === 'box' || clean === 'boxes' || clean === 'ctn' || clean === 'carton') return 'box';
  if (clean === 'nos' || clean === 'no' || clean === 'pcs' || clean === 'pc' || clean === 'piece') return 'nos';
  if (clean === 'pack' || clean === 'packs' || clean === 'pkt') return 'pack';
  if (clean === 'job' || clean === 'srv' || clean === 'service') return 'job';
  return clean;
}

export function normalizeItemUnitConfig(
  unit: string,
  existing?: Partial<ItemUnitConfig>,
): ItemUnitConfig {
  const norm = normalizeUnitName(existing?.stockUnit || unit);
  if (norm === 'kg') {
    return {
      purchaseUnit: existing?.purchaseUnit || 'kg',
      stockUnit: existing?.stockUnit || 'kg',
      usageUnit: existing?.usageUnit || 'g',
      purchaseToStockFactor:
        existing?.purchaseToStockFactor && existing.purchaseToStockFactor > 0
          ? existing.purchaseToStockFactor
          : 1,
      stockToUsageFactor:
        existing?.stockToUsageFactor && existing.stockToUsageFactor > 0
          ? existing.stockToUsageFactor
          : 1000,
    };
  }
  if (norm === 'l') {
    return {
      purchaseUnit: existing?.purchaseUnit || 'l',
      stockUnit: existing?.stockUnit || 'l',
      usageUnit: existing?.usageUnit || 'ml',
      purchaseToStockFactor:
        existing?.purchaseToStockFactor && existing.purchaseToStockFactor > 0
          ? existing.purchaseToStockFactor
          : 1,
      stockToUsageFactor:
        existing?.stockToUsageFactor && existing.stockToUsageFactor > 0
          ? existing.stockToUsageFactor
          : 1000,
    };
  }
  if (norm === 'box') {
    return {
      purchaseUnit: existing?.purchaseUnit || 'box',
      stockUnit: existing?.stockUnit || 'Nos',
      usageUnit: existing?.usageUnit || 'Nos',
      purchaseToStockFactor:
        existing?.purchaseToStockFactor && existing.purchaseToStockFactor > 0
          ? existing.purchaseToStockFactor
          : 12,
      stockToUsageFactor:
        existing?.stockToUsageFactor && existing.stockToUsageFactor > 0
          ? existing.stockToUsageFactor
          : 1,
    };
  }
  const fallbackUnit = existing?.stockUnit || unit || 'Nos';
  return {
    purchaseUnit: existing?.purchaseUnit || fallbackUnit,
    stockUnit: fallbackUnit,
    usageUnit: existing?.usageUnit || fallbackUnit,
    purchaseToStockFactor:
      existing?.purchaseToStockFactor && existing.purchaseToStockFactor > 0
        ? existing.purchaseToStockFactor
        : 1,
    stockToUsageFactor:
      existing?.stockToUsageFactor && existing.stockToUsageFactor > 0
        ? existing.stockToUsageFactor
        : 1,
  };
}

/**
 * Converts a quantity between purchaseUnit, stockUnit, usageUnit, and standard metric/box pairs
 * (kg <-> g, l <-> ml, box <-> nos).
 */
export function convertUnitQty(
  qty: number,
  fromUnit: string,
  toUnit: string,
  unitConfig?: ItemUnitConfig,
): number {
  const from = normalizeUnitName(fromUnit);
  const to = normalizeUnitName(toUnit);
  if (!Number.isFinite(qty) || qty === 0) return 0;
  if (from === to) return roundQty(qty);

  // Standard SI conversions first
  if (from === 'g' && to === 'kg') return roundQty(qty / 1000);
  if (from === 'kg' && to === 'g') return roundQty(qty * 1000);
  if (from === 'ml' && to === 'l') return roundQty(qty / 1000);
  if (from === 'l' && to === 'ml') return roundQty(qty * 1000);

  if (unitConfig) {
    const pUnit = normalizeUnitName(unitConfig.purchaseUnit);
    const sUnit = normalizeUnitName(unitConfig.stockUnit);
    const uUnit = normalizeUnitName(unitConfig.usageUnit);
    const p2s = unitConfig.purchaseToStockFactor > 0 ? unitConfig.purchaseToStockFactor : 1;
    const s2u = unitConfig.stockToUsageFactor > 0 ? unitConfig.stockToUsageFactor : 1;

    // Convert fromUnit -> stockUnit
    let inStock: number | null = null;
    if (from === sUnit) inStock = qty;
    else if (from === uUnit) inStock = qty / s2u;
    else if (from === pUnit) inStock = qty * p2s;
    else if (from === 'box' && sUnit === 'nos') inStock = qty * p2s;

    if (inStock !== null) {
      if (to === sUnit) return roundQty(inStock);
      if (to === uUnit) return roundQty(inStock * s2u);
      if (to === pUnit) return roundQty(inStock / p2s);
      if (to === 'box' && sUnit === 'nos') return roundQty(inStock / p2s);
    }
  }

  // Fallback box <-> nos (default 12 if no unitConfig)
  if (from === 'box' && to === 'nos') return roundQty(qty * 12);
  if (from === 'nos' && to === 'box') return roundQty(qty / 12);

  return roundQty(qty);
}

export interface RecipeIngredientMetric {
  stockItemId: string;
  stockItemName: string;
  qtyPerPortion: number;
  usageUnit: string;
  effectiveUsageQtyPerPortion: number;
  effectiveStockQtyPerPortion: number;
  stockUnit: string;
  availableStock: number;
  minStock: number;
  isLowStock: boolean;
  isNegativeStock: boolean;
  canMakePortions: number;
  unitCostPaise: number;
  lineCostPaise: number;
}

export interface RecipeMetrics {
  totalCostPaise: number;
  totalCostRupees: number;
  suggestedPricePaise: number;
  suggestedPriceRupees: number;
  canMakePortions: number;
  hasLowStockIngredient: boolean;
  hasMissingIngredient: boolean;
  ingredients: RecipeIngredientMetric[];
}

export function calculateRecipeMetrics(
  recipe: ItemRecipe | undefined,
  allItems: ManagedProduct[],
  marginType: MarginType = 'percent',
  marginValue = 60,
): RecipeMetrics {
  if (!recipe || recipe.ingredients.length === 0) {
    return {
      totalCostPaise: 0,
      totalCostRupees: 0,
      suggestedPricePaise: 0,
      suggestedPriceRupees: 0,
      canMakePortions: 0,
      hasLowStockIngredient: false,
      hasMissingIngredient: true,
      ingredients: [],
    };
  }

  const wastageMultiplier = 1 + Math.max(0, Number(recipe.wastagePercent) || 0) / 100;
  const itemById = new Map(allItems.map((i) => [i.id, i]));
  const ingredientMetrics: RecipeIngredientMetric[] = [];
  let totalCostPaise = 0;
  let minPortions = Number.POSITIVE_INFINITY;
  let hasLowStockIngredient = false;
  let hasMissingIngredient = false;

  for (const ing of recipe.ingredients) {
    const stockItem = itemById.get(ing.stockItemId);
    if (!stockItem) {
      hasMissingIngredient = true;
      minPortions = 0;
      continue;
    }

    const unitConfig = normalizeItemUnitConfig(stockItem.unit, stockItem.unitConfig);
    const stockUnit = unitConfig.stockUnit;
    const effectiveUsageQtyPerPortion = roundQty(ing.qtyPerPortion * wastageMultiplier);
    const effectiveStockQtyPerPortion = convertUnitQty(
      effectiveUsageQtyPerPortion,
      ing.usageUnit,
      stockUnit,
      unitConfig,
    );

    const unitCostPaise = rupeesToPaise(stockItem.purchasePrice);
    const lineCostPaise = Math.round(effectiveStockQtyPerPortion * unitCostPaise);
    totalCostPaise += lineCostPaise;

    const availableStock = stockItem.stock;
    const canMake =
      effectiveStockQtyPerPortion > 0 && availableStock > 0
        ? Math.floor(availableStock / effectiveStockQtyPerPortion)
        : 0;

    if (canMake < minPortions) {
      minPortions = canMake;
    }

    const isNegativeStock = availableStock < 0;
    const isLowStock = availableStock <= stockItem.minStock;
    if (isLowStock) {
      hasLowStockIngredient = true;
    }

    ingredientMetrics.push({
      stockItemId: stockItem.id,
      stockItemName: stockItem.shortName || stockItem.name,
      qtyPerPortion: ing.qtyPerPortion,
      usageUnit: ing.usageUnit,
      effectiveUsageQtyPerPortion,
      effectiveStockQtyPerPortion,
      stockUnit,
      availableStock,
      minStock: stockItem.minStock,
      isLowStock,
      isNegativeStock,
      canMakePortions: canMake,
      unitCostPaise,
      lineCostPaise,
    });
  }

  const totalCostRupees = paiseToRupees(totalCostPaise);
  const suggestedPriceRupees = computeSellingPriceFromMargin(
    totalCostRupees,
    marginType,
    marginValue,
  );
  const suggestedPricePaise = rupeesToPaise(suggestedPriceRupees);

  return {
    totalCostPaise,
    totalCostRupees,
    suggestedPricePaise,
    suggestedPriceRupees,
    canMakePortions: Number.isFinite(minPortions) ? Math.max(0, minPortions) : 0,
    hasLowStockIngredient,
    hasMissingIngredient,
    ingredients: ingredientMetrics,
  };
}

/**
 * Returns ONLY sellable active items for Billing (Touch, Machine, Normal, Scan, Voice),
 * enriched with live `canMakePortions` for recipe items.
 */
export function getSellableBillingItems(allItems: ManagedProduct[]): Product[] {
  return allItems
    .filter((item) => item.status === 'active' && item.sellable === true)
    .map((item) => {
      if (item.sellMode === 'recipe' && item.recipe) {
        const metrics = calculateRecipeMetrics(item.recipe, allItems);
        return {
          ...item,
          canMakePortions: metrics.canMakePortions,
        };
      }
      return {
        ...item,
        canMakePortions: null,
      };
    });
}

export class InsufficientStockError extends Error {
  public readonly shortages: {
    itemId: string;
    itemName: string;
    requiredQty: number;
    availableQty: number;
    unit: string;
  }[];

  constructor(
    shortages: {
      itemId: string;
      itemName: string;
      requiredQty: number;
      availableQty: number;
      unit: string;
    }[],
  ) {
    const summary = shortages
      .map(
        (s) =>
          `${s.itemName}: need ${s.requiredQty} ${s.unit}, available ${s.availableQty} ${s.unit}`,
      )
      .join('; ');
    super(`Insufficient stock (negative stock disabled): ${summary}`);
    this.name = 'InsufficientStockError';
    this.shortages = shortages;
  }
}

export interface ConfirmInvoiceStockInput {
  businessId: string;
  bill: CompletedBill;
  items: ManagedProduct[];
  movements: StockMovement[];
  featureFlags: BusinessFeatureFlags;
  actorName: string;
  syncStatus?: StockSyncStatus;
}

export interface ConfirmInvoiceStockResult {
  bill: CompletedBill;
  items: ManagedProduct[];
  movements: StockMovement[];
  createdMovements: StockMovement[];
  negativeStockWarnings: string[];
}

/**
 * Pure atomic invoice confirmation engine:
 * - Captures frozen consumption + cost snapshots in integer paise on every invoice line so later recipe edits never alter old bills.
 * - Deducts direct stock items and recipe ingredients (with unit conversion + wastage %) when trigger === 'bill_save'.
 * - If allowNegativeStock is false and any required item would go negative, throws InsufficientStockError (full rollback).
 * - If allowNegativeStock is true, allows negative balances and returns visible warnings.
 */
export function confirmInvoiceWithStockAtomic(
  input: ConfirmInvoiceStockInput,
): ConfirmInvoiceStockResult {
  const { businessId, featureFlags, actorName } = input;
  const syncStatus: StockSyncStatus = input.syncStatus ?? 'Synced';
  const invoiceId = input.bill.id || generateUuid();
  const capturedAt = new Date().toISOString();
  const timestampLabel = new Date().toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Work on shallow-cloned copies so failure leaves caller arrays untouched
  const workingItems = input.items.map((i) => ({ ...i }));
  const itemIndexById = new Map<string, number>();
  workingItems.forEach((item, idx) => itemIndexById.set(item.id, idx));

  const shouldDeductNow = featureFlags.stockDeductionTrigger === 'bill_save';
  const createdMovements: StockMovement[] = [];
  const negativeStockWarnings: string[] = [];

  // Aggregate total required stock per tracked stockItemId first to validate negative stock cleanly
  interface PendingDeduction {
    stockItemId: string;
    deltaQty: number; // positive qty to deduct
    movementType: 'Confirmed Sales Invoice' | 'Recipe Consumption';
    notes: string;
    unitCostPaise: number;
    totalCostPaise: number;
  }

  const pendingDeductions: PendingDeduction[] = [];
  const enrichedBillItems = input.bill.items.map((cartLine) => {
    const idx = itemIndexById.get(cartLine.productId);
    const catalogItem = idx !== undefined ? workingItems[idx] : undefined;

    if (!catalogItem) {
      return { ...cartLine };
    }

    if (catalogItem.sellMode === 'service') {
      const snapshot: InvoiceLineConsumptionSnapshot = {
        sellMode: 'service',
        trackStock: false,
        capturedAt,
        unitCostPaise: rupeesToPaise(catalogItem.purchasePrice),
        totalCostPaise: Math.round(rupeesToPaise(catalogItem.purchasePrice) * cartLine.qty),
      };
      return {
        ...cartLine,
        sellMode: 'service' as const,
        consumptionSnapshot: snapshot,
      };
    }

    if (catalogItem.sellMode === 'recipe' && catalogItem.recipe) {
      const wastagePercent = Math.max(0, Number(catalogItem.recipe.wastagePercent) || 0);
      const wastageMultiplier = 1 + wastagePercent / 100;
      const ingredientSnapshots: IngredientConsumptionSnapshot[] = [];
      let totalRecipeCostPaise = 0;

      for (const ing of catalogItem.recipe.ingredients) {
        const ingIdx = itemIndexById.get(ing.stockItemId);
        const stockItem = ingIdx !== undefined ? workingItems[ingIdx] : undefined;
        if (!stockItem) continue;

        const unitConfig = normalizeItemUnitConfig(stockItem.unit, stockItem.unitConfig);
        const stockUnit = unitConfig.stockUnit;
        const totalConsumedUsageQty = roundQty(ing.qtyPerPortion * cartLine.qty * wastageMultiplier);
        const totalConsumedStockQty = convertUnitQty(
          totalConsumedUsageQty,
          ing.usageUnit,
          stockUnit,
          unitConfig,
        );
        const unitCostPaise = rupeesToPaise(stockItem.purchasePrice);
        const totalCostPaise = Math.round(totalConsumedStockQty * unitCostPaise);
        totalRecipeCostPaise += totalCostPaise;

        ingredientSnapshots.push({
          stockItemId: stockItem.id,
          stockItemName: stockItem.shortName || stockItem.name,
          qtyPerPortion: ing.qtyPerPortion,
          usageUnit: ing.usageUnit,
          wastagePercent,
          totalConsumedUsageQty,
          totalConsumedStockQty,
          stockUnit,
          unitCostPaise,
          totalCostPaise,
        });

        if (shouldDeductNow && stockItem.trackStock && totalConsumedStockQty > 0) {
          pendingDeductions.push({
            stockItemId: stockItem.id,
            deltaQty: totalConsumedStockQty,
            movementType: 'Recipe Consumption',
            notes: `Recipe "${catalogItem.shortName || catalogItem.name}" × ${cartLine.qty} (+${wastagePercent}% wastage) on ${input.bill.invoiceNumber}`,
            unitCostPaise,
            totalCostPaise,
          });
        }
      }

      const unitCostPaise =
        cartLine.qty > 0 ? Math.round(totalRecipeCostPaise / cartLine.qty) : totalRecipeCostPaise;

      const snapshot: InvoiceLineConsumptionSnapshot = {
        sellMode: 'recipe',
        trackStock: false,
        capturedAt,
        unitCostPaise,
        totalCostPaise: totalRecipeCostPaise,
        wastagePercent,
        ingredients: ingredientSnapshots,
      };

      return {
        ...cartLine,
        sellMode: 'recipe' as const,
        consumptionSnapshot: snapshot,
      };
    }

    // Direct item (trackStock = true or false)
    const unitCostPaise = rupeesToPaise(catalogItem.purchasePrice);
    const totalCostPaise = Math.round(unitCostPaise * cartLine.qty);
    const snapshot: InvoiceLineConsumptionSnapshot = {
      sellMode: 'direct',
      trackStock: catalogItem.trackStock,
      capturedAt,
      unitCostPaise,
      totalCostPaise,
    };

    if (shouldDeductNow && catalogItem.trackStock && cartLine.qty > 0) {
      pendingDeductions.push({
        stockItemId: catalogItem.id,
        deltaQty: roundQty(cartLine.qty),
        movementType: 'Confirmed Sales Invoice',
        notes: `POS sale (${input.bill.modeUsed.toUpperCase()}) to ${input.bill.customer.name}`,
        unitCostPaise,
        totalCostPaise,
      });
    }

    return {
      ...cartLine,
      sellMode: 'direct' as const,
      consumptionSnapshot: snapshot,
    };
  });

  // Step 1: Validate total demand per stock item when negative stock is disallowed
  if (shouldDeductNow && !featureFlags.allowNegativeStock) {
    const demandByItem = new Map<string, number>();
    for (const d of pendingDeductions) {
      demandByItem.set(d.stockItemId, roundQty((demandByItem.get(d.stockItemId) ?? 0) + d.deltaQty));
    }

    const shortages: {
      itemId: string;
      itemName: string;
      requiredQty: number;
      availableQty: number;
      unit: string;
    }[] = [];

    for (const [stockItemId, requiredQty] of demandByItem.entries()) {
      const idx = itemIndexById.get(stockItemId);
      if (idx === undefined) continue;
      const item = workingItems[idx];
      if (roundQty(item.stock - requiredQty) < 0) {
        const unitConfig = normalizeItemUnitConfig(item.unit, item.unitConfig);
        shortages.push({
          itemId: item.id,
          itemName: item.shortName || item.name,
          requiredQty,
          availableQty: item.stock,
          unit: unitConfig.stockUnit,
        });
      }
    }

    if (shortages.length > 0) {
      throw new InsufficientStockError(shortages);
    }
  }

  // Step 2: Apply deductions and build StockMovement entries
  for (const d of pendingDeductions) {
    const idx = itemIndexById.get(d.stockItemId);
    if (idx === undefined) continue;
    const item = workingItems[idx];
    const unitConfig = normalizeItemUnitConfig(item.unit, item.unitConfig);
    const previousQty = item.stock;
    const newQty = roundQty(previousQty - d.deltaQty);

    workingItems[idx] = {
      ...item,
      stock: newQty,
      updatedAt: capturedAt,
    };

    if (newQty < 0) {
      negativeStockWarnings.push(
        `${item.shortName || item.name} went negative (${newQty} ${unitConfig.stockUnit})`,
      );
    }

    createdMovements.push({
      id: generateUuid(),
      businessId,
      invoiceId,
      reference: input.bill.invoiceNumber,
      productId: item.id,
      productName: item.shortName || item.name,
      type: d.movementType,
      previousQty,
      changedQty: roundQty(-d.deltaQty),
      newQty,
      unit: unitConfig.stockUnit,
      employee: actorName,
      timestamp: timestampLabel,
      notes: d.notes,
      unitCostPaise: d.unitCostPaise,
      totalCostPaise: d.totalCostPaise,
      syncStatus,
    });
  }

  const confirmedBill: CompletedBill = {
    ...input.bill,
    id: invoiceId,
    businessId,
    items: enrichedBillItems,
    status: 'Confirmed',
    stockDeductedOn: featureFlags.stockDeductionTrigger,
    negativeStockWarnings,
  };

  return {
    bill: confirmedBill,
    items: workingItems,
    movements: [...createdMovements.reverse(), ...input.movements],
    createdMovements,
    negativeStockWarnings,
  };
}

export interface CancelInvoiceAtomicInput {
  businessId: string;
  invoiceId: string;
  mode: 'Cancelled' | 'Returned';
  reason: string;
  items: ManagedProduct[];
  movements: StockMovement[];
  invoices: CompletedBill[];
  actorName: string;
  syncStatus?: StockSyncStatus;
}

export interface CancelInvoiceAtomicResult {
  bill: CompletedBill;
  items: ManagedProduct[];
  movements: StockMovement[];
  invoices: CompletedBill[];
  reversalMovements: StockMovement[];
}

/**
 * Atomically cancels or returns a bill and reverses every non-reversed stock movement
 * linked to that invoice (both direct items and recipe raw materials).
 */
export function cancelOrReturnInvoiceAtomic(
  input: CancelInvoiceAtomicInput,
): CancelInvoiceAtomicResult {
  const targetBill = input.invoices.find(
    (inv) => inv.id === input.invoiceId || inv.invoiceNumber === input.invoiceId,
  );
  if (!targetBill) {
    throw new Error(`Invoice not found: ${input.invoiceId}`);
  }
  if (targetBill.status === 'Cancelled' || targetBill.status === 'Returned') {
    throw new Error(`Invoice ${targetBill.invoiceNumber} is already ${targetBill.status}.`);
  }

  const nowIso = new Date().toISOString();
  const timestampLabel = new Date().toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const workingItems = input.items.map((i) => ({ ...i }));
  const itemIndexById = new Map<string, number>();
  workingItems.forEach((item, idx) => itemIndexById.set(item.id, idx));

  const billMatchId = targetBill.id;
  const toReverse = input.movements.filter(
    (m) =>
      !m.isReversed &&
      ((billMatchId && m.invoiceId === billMatchId) || m.reference === targetBill.invoiceNumber) &&
      (m.type === 'Confirmed Sales Invoice' || m.type === 'Recipe Consumption'),
  );

  const reversedIds = new Set<string>();
  const reversalMovements: StockMovement[] = [];
  const movementType = input.mode === 'Returned' ? 'Sales Return' : 'Cancellation';

  for (const orig of toReverse) {
    const idx = itemIndexById.get(orig.productId);
    if (idx === undefined) continue;
    const item = workingItems[idx];
    const restoreQty = roundQty(-orig.changedQty); // orig.changedQty is negative
    const previousQty = item.stock;
    const newQty = roundQty(previousQty + restoreQty);

    workingItems[idx] = {
      ...item,
      stock: newQty,
      updatedAt: nowIso,
    };

    reversedIds.add(orig.id);
    reversalMovements.push({
      id: generateUuid(),
      businessId: input.businessId,
      invoiceId: billMatchId,
      reference: `${input.mode === 'Returned' ? 'RET' : 'CAN'}-${targetBill.invoiceNumber}`,
      productId: item.id,
      productName: item.shortName || item.name,
      type: movementType,
      previousQty,
      changedQty: restoreQty,
      newQty,
      unit: orig.unit,
      employee: input.actorName,
      timestamp: timestampLabel,
      notes: `${input.mode} reversal for ${targetBill.invoiceNumber}: ${input.reason || 'Customer request'}`,
      reason: input.reason,
      unitCostPaise: orig.unitCostPaise,
      totalCostPaise: orig.totalCostPaise,
      syncStatus: input.syncStatus ?? 'Synced',
      reversedMovementId: orig.id,
    });
  }

  const updatedBill: CompletedBill = {
    ...targetBill,
    status: input.mode,
    cancelledAt: timestampLabel,
    cancellationReason: input.reason || 'Cancelled by operator',
  };

  const nextInvoices = input.invoices.map((inv) =>
    inv.invoiceNumber === targetBill.invoiceNumber && inv.id === targetBill.id ? updatedBill : inv,
  );

  const nextMovements = [
    ...reversalMovements,
    ...input.movements.map((m) => (reversedIds.has(m.id) ? { ...m, isReversed: true } : m)),
  ];

  return {
    bill: updatedBill,
    items: workingItems,
    movements: nextMovements,
    invoices: nextInvoices,
    reversalMovements,
  };
}

export function buildPhysicalStockCount(input: {
  businessId: string;
  countedBy: string;
  notes: string;
  countedQuantities: Record<string, number>;
  items: ManagedProduct[];
  movements: StockMovement[];
  syncStatus?: StockSyncStatus;
}): {
  record: PhysicalStockCountRecord;
  items: ManagedProduct[];
  movements: StockMovement[];
  adjustedCount: number;
} {
  const nowIso = new Date().toISOString();
  const timestampLabel = new Date().toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const reference = `PSC-${Date.now().toString().slice(-6)}`;

  const entries: PhysicalStockCountEntry[] = [];
  const createdMovements: StockMovement[] = [];

  const nextItems = input.items.map((item) => {
    if (!item.trackStock) return item;
    if (!(item.id in input.countedQuantities)) return item;
    const countedQty = roundQty(Number(input.countedQuantities[item.id]));
    if (!Number.isFinite(countedQty)) return item;

    const unitConfig = normalizeItemUnitConfig(item.unit, item.unitConfig);
    const varianceQty = roundQty(countedQty - item.stock);
    const unitCostPaise = rupeesToPaise(item.purchasePrice);
    const varianceValuePaise = Math.round(varianceQty * unitCostPaise);

    entries.push({
      itemId: item.id,
      itemName: item.shortName || item.name,
      stockUnit: unitConfig.stockUnit,
      systemQty: item.stock,
      countedQty,
      varianceQty,
      unitCostPaise,
      varianceValuePaise,
    });

    if (varianceQty !== 0) {
      createdMovements.push({
        id: generateUuid(),
        businessId: input.businessId,
        reference,
        productId: item.id,
        productName: item.shortName || item.name,
        type: 'Physical Stock Count',
        previousQty: item.stock,
        changedQty: varianceQty,
        newQty: countedQty,
        unit: unitConfig.stockUnit,
        employee: input.countedBy,
        timestamp: timestampLabel,
        notes: input.notes || 'Physical stock count variance posted',
        reason: 'Physical Stock Count',
        unitCostPaise,
        totalCostPaise: Math.abs(varianceValuePaise),
        syncStatus: input.syncStatus ?? 'Synced',
      });
      return {
        ...item,
        stock: countedQty,
        updatedAt: nowIso,
      };
    }

    return item;
  });

  const record: PhysicalStockCountRecord = {
    id: generateUuid(),
    businessId: input.businessId,
    reference,
    countedAt: timestampLabel,
    countedBy: input.countedBy,
    notes: input.notes || 'Routine physical stock verification',
    entries,
  };

  return {
    record,
    items: nextItems,
    movements: [...createdMovements, ...input.movements],
    adjustedCount: createdMovements.length,
  };
}

export interface IngredientConsumptionReportRow {
  stockItemId: string;
  itemName: string;
  stockUnit: string;
  usageUnit: string;
  consumedStockQty: number;
  consumedUsageQty: number;
  wastageStockQty: number;
  totalCostPaise: number;
  currentStock: number;
  status: StockStatus;
}

export interface DishProfitabilityReportRow {
  itemId: string;
  dishName: string;
  variantLabel?: string;
  sellingPricePaise: number;
  liveRecipeCostPaise: number;
  liveProfitPerPortionPaise: number;
  liveMarginPercent: number;
  canMakePortions: number;
  soldQty: number;
  historicalRevenuePaise: number;
  historicalCogsPaise: number;
  historicalProfitPaise: number;
}

export interface StockSummaryReportRow {
  itemId: string;
  itemName: string;
  sellable: boolean;
  stockUnit: string;
  currentStock: number;
  minStock: number;
  status: StockStatus;
  unitCostPaise: number;
  stockValuePaise: number;
  wastageQty: number;
}

export interface InventoryReportsBundle {
  ingredientConsumption: IngredientConsumptionReportRow[];
  dishProfitability: DishProfitabilityReportRow[];
  stockSummary: StockSummaryReportRow[];
  totalStockValuePaise: number;
  lowStockCount: number;
  negativeStockCount: number;
}

export function computeInventoryReports(
  businessId: string,
  items: ManagedProduct[],
  movements: StockMovement[],
  invoices: CompletedBill[],
): InventoryReportsBundle {
  const scopedItems = items.filter((i) => !i.businessId || i.businessId === businessId);
  const scopedMovements = movements.filter((m) => !m.businessId || m.businessId === businessId);
  const scopedInvoices = invoices.filter(
    (inv) =>
      (!inv.businessId || inv.businessId === businessId) &&
      inv.status !== 'Cancelled' &&
      inv.status !== 'Returned',
  );

  // 1. Ingredient consumption from active (non-reversed) Recipe Consumption + Wastage movements
  const consumptionMap = new Map<
    string,
    { consumedStockQty: number; wastageStockQty: number; totalCostPaise: number }
  >();

  for (const mov of scopedMovements) {
    if (mov.isReversed) continue;
    if (mov.type === 'Recipe Consumption') {
      const prev = consumptionMap.get(mov.productId) ?? {
        consumedStockQty: 0,
        wastageStockQty: 0,
        totalCostPaise: 0,
      };
      const qty = Math.abs(mov.changedQty);
      consumptionMap.set(mov.productId, {
        consumedStockQty: roundQty(prev.consumedStockQty + qty),
        wastageStockQty: prev.wastageStockQty,
        totalCostPaise: prev.totalCostPaise + (mov.totalCostPaise ?? 0),
      });
    } else if (mov.type === 'Wastage / Spoilage' || mov.type === 'Damage / Loss') {
      const prev = consumptionMap.get(mov.productId) ?? {
        consumedStockQty: 0,
        wastageStockQty: 0,
        totalCostPaise: 0,
      };
      const qty = Math.abs(mov.changedQty);
      consumptionMap.set(mov.productId, {
        consumedStockQty: prev.consumedStockQty,
        wastageStockQty: roundQty(prev.wastageStockQty + qty),
        totalCostPaise: prev.totalCostPaise + (mov.totalCostPaise ?? 0),
      });
    }
  }

  const ingredientConsumption: IngredientConsumptionReportRow[] = [];
  for (const item of scopedItems) {
    if (!item.trackStock) continue;
    const agg = consumptionMap.get(item.id);
    // Include all raw materials (trackStock && !sellable) or any item with recipe consumption
    if (!agg && item.sellable) continue;
    const unitConfig = normalizeItemUnitConfig(item.unit, item.unitConfig);
    const consumedStockQty = agg?.consumedStockQty ?? 0;
    const consumedUsageQty = convertUnitQty(
      consumedStockQty,
      unitConfig.stockUnit,
      unitConfig.usageUnit,
      unitConfig,
    );
    const totalCostPaise =
      agg && agg.totalCostPaise > 0
        ? agg.totalCostPaise
        : Math.round(consumedStockQty * rupeesToPaise(item.purchasePrice));

    ingredientConsumption.push({
      stockItemId: item.id,
      itemName: item.shortName || item.name,
      stockUnit: unitConfig.stockUnit,
      usageUnit: unitConfig.usageUnit,
      consumedStockQty,
      consumedUsageQty,
      wastageStockQty: agg?.wastageStockQty ?? 0,
      totalCostPaise,
      currentStock: item.stock,
      status: getStockStatus(item.stock, item.minStock),
    });
  }

  // 2. Dish profitability (Recipe cost vs selling price + frozen historical bill snapshots)
  const historicalByDish = new Map<
    string,
    { soldQty: number; revenuePaise: number; cogsPaise: number }
  >();

  for (const inv of scopedInvoices) {
    for (const line of inv.items) {
      const isRecipeLine =
        line.sellMode === 'recipe' || line.consumptionSnapshot?.sellMode === 'recipe';
      if (!isRecipeLine) continue;
      const prev = historicalByDish.get(line.productId) ?? {
        soldQty: 0,
        revenuePaise: 0,
        cogsPaise: 0,
      };
      const netRevenue = calculateLineMetrics(line, inv.taxEnabled).taxableAmount;
      historicalByDish.set(line.productId, {
        soldQty: roundQty(prev.soldQty + line.qty),
        revenuePaise: prev.revenuePaise + rupeesToPaise(netRevenue),
        cogsPaise: prev.cogsPaise + (line.consumptionSnapshot?.totalCostPaise ?? 0),
      });
    }
  }

  const dishProfitability: DishProfitabilityReportRow[] = scopedItems
    .filter((i) => i.sellMode === 'recipe')
    .map((dish) => {
      const metrics = calculateRecipeMetrics(dish.recipe, scopedItems);
      const sellingPricePaise = rupeesToPaise(dish.price);
      const liveProfitPerPortionPaise = sellingPricePaise - metrics.totalCostPaise;
      const liveMarginPercent =
        sellingPricePaise > 0
          ? roundMoney((liveProfitPerPortionPaise / sellingPricePaise) * 100)
          : 0;
      const hist = historicalByDish.get(dish.id) ?? {
        soldQty: 0,
        revenuePaise: 0,
        cogsPaise: 0,
      };

      return {
        itemId: dish.id,
        dishName: dish.name,
        variantLabel: dish.variantLabel,
        sellingPricePaise,
        liveRecipeCostPaise: metrics.totalCostPaise,
        liveProfitPerPortionPaise,
        liveMarginPercent,
        canMakePortions: metrics.canMakePortions,
        soldQty: hist.soldQty,
        historicalRevenuePaise: hist.revenuePaise,
        historicalCogsPaise: hist.cogsPaise,
        historicalProfitPaise: hist.revenuePaise - hist.cogsPaise,
      };
    });

  // 3. Stock Summary across all tracked stock items
  let totalStockValuePaise = 0;
  let lowStockCount = 0;
  let negativeStockCount = 0;

  const stockSummary: StockSummaryReportRow[] = scopedItems
    .filter((i) => i.trackStock)
    .map((item) => {
      const unitConfig = normalizeItemUnitConfig(item.unit, item.unitConfig);
      const status = getStockStatus(item.stock, item.minStock);
      const unitCostPaise = rupeesToPaise(item.purchasePrice);
      const stockValuePaise = Math.round(item.stock * unitCostPaise);
      if (stockValuePaise > 0) totalStockValuePaise += stockValuePaise;
      if (status === 'Low Stock' || status === 'Out of Stock') lowStockCount++;
      if (status === 'Negative Stock') negativeStockCount++;
      const wastageQty = consumptionMap.get(item.id)?.wastageStockQty ?? 0;

      return {
        itemId: item.id,
        itemName: item.shortName || item.name,
        sellable: item.sellable,
        stockUnit: unitConfig.stockUnit,
        currentStock: item.stock,
        minStock: item.minStock,
        status,
        unitCostPaise,
        stockValuePaise,
        wastageQty,
      };
    });

  return {
    ingredientConsumption,
    dishProfitability,
    stockSummary,
    totalStockValuePaise,
    lowStockCount,
    negativeStockCount,
  };
}
