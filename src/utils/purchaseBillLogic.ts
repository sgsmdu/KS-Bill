import { PricingCalcMode } from '../types/adminSettings';
import { Product } from '../types/billing';
import { VendorLedgerEntry, VendorRecord } from '../types/directory';
import {
  ManagedProduct,
  PurchaseBill,
  PurchaseBillAuditEntry,
  PurchaseBillLine,
  PurchasePaymentMode,
  PurchasePaymentSplit,
  PurchasePaymentStatus,
  StockMovement,
} from '../types/inventory';
import {
  applyStockMovement,
  roundMoney,
  suggestNextPlu,
  suggestShortcutCode,
} from './inventoryLogic';
import { convertUnitQty, normalizeItemUnitConfig } from './itemRecipeLogic';
import { generateUuid, paiseToRupees, rupeesToPaise } from './money';

export interface PricingCalcResult {
  salePrice: number;
  percent: number;
  profitPerUnit: number;
}

/**
 * Computes Margin % or Markup % and profit per unit when the user edits Sale Price.
 * - Margin % = (Sale - Cost) / Sale * 100
 * - Markup % = (Sale - Cost) / Cost * 100
 */
export function calcPricingFromSalePrice(
  purchaseRate: number,
  salePrice: number,
  mode: PricingCalcMode,
): PricingCalcResult {
  const cost = Math.max(0, roundMoney(Number(purchaseRate) || 0));
  const sale = Math.max(0, roundMoney(Number(salePrice) || 0));
  const profitPerUnit = roundMoney(sale - cost);
  let percent = 0;
  if (mode === 'margin') {
    percent = sale > 0 ? roundMoney((profitPerUnit / sale) * 100) : 0;
  } else {
    percent = cost > 0 ? roundMoney((profitPerUnit / cost) * 100) : 0;
  }
  return { salePrice: sale, percent, profitPerUnit };
}

/**
 * Computes Sale Price and profit per unit when the user edits Margin % or Markup %.
 */
export function calcPricingFromPercent(
  purchaseRate: number,
  percentInput: number,
  mode: PricingCalcMode,
): PricingCalcResult {
  const cost = Math.max(0, roundMoney(Number(purchaseRate) || 0));
  const rawPercent = Number(percentInput) || 0;
  if (mode === 'margin') {
    const clamped = Math.min(99.5, Math.max(-500, rawPercent));
    const sale = cost > 0 ? roundMoney(cost / (1 - clamped / 100)) : 0;
    const profitPerUnit = roundMoney(sale - cost);
    return { salePrice: sale, percent: roundMoney(clamped), profitPerUnit };
  }
  const sale = roundMoney(cost * (1 + rawPercent / 100));
  const profitPerUnit = roundMoney(sale - cost);
  return { salePrice: sale, percent: roundMoney(rawPercent), profitPerUnit };
}

/**
 * Computes Sale Price and Margin/Markup % when the user edits Profit per Unit (₹).
 */
export function calcPricingFromProfit(
  purchaseRate: number,
  profitInput: number,
  mode: PricingCalcMode,
): PricingCalcResult {
  const cost = Math.max(0, roundMoney(Number(purchaseRate) || 0));
  const profit = roundMoney(Number(profitInput) || 0);
  const sale = Math.max(0, roundMoney(cost + profit));
  return calcPricingFromSalePrice(cost, sale, mode);
}

/**
 * Computes exact taxable amount, GST amount, and line total for a purchase line
 * supporting % or flat amount discounts and GST inclusive or exclusive pricing.
 */
export function computePurchaseLineTotals(
  line: Pick<
    PurchaseBillLine,
    'qty' | 'purchaseRate' | 'discountType' | 'discountValue' | 'gstRate' | 'taxInclusive'
  >,
): {
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  gstAmount: number;
  lineTotal: number;
} {
  const qty = Math.max(0, Number(line.qty) || 0);
  const ratePaise = rupeesToPaise(Math.max(0, Number(line.purchaseRate) || 0));
  const grossPaise = Math.round(ratePaise * qty);

  let discountPaise = 0;
  const discVal = Math.max(0, Number(line.discountValue) || 0);
  if (line.discountType === 'percent') {
    discountPaise = Math.round((grossPaise * Math.min(100, discVal)) / 100);
  } else {
    discountPaise = Math.min(grossPaise, rupeesToPaise(discVal));
  }

  const netAfterDiscountPaise = Math.max(0, grossPaise - discountPaise);
  const gstRate = Math.max(0, Number(line.gstRate) || 0);

  let taxablePaise: number;
  let gstPaise: number;
  let totalPaise: number;

  if (line.taxInclusive && gstRate > 0) {
    totalPaise = netAfterDiscountPaise;
    taxablePaise = Math.round(totalPaise / (1 + gstRate / 100));
    gstPaise = totalPaise - taxablePaise;
  } else {
    taxablePaise = netAfterDiscountPaise;
    gstPaise = Math.round((taxablePaise * gstRate) / 100);
    totalPaise = taxablePaise + gstPaise;
  }

  return {
    grossAmount: paiseToRupees(grossPaise),
    discountAmount: paiseToRupees(discountPaise),
    taxableAmount: paiseToRupees(taxablePaise),
    gstAmount: paiseToRupees(gstPaise),
    lineTotal: paiseToRupees(totalPaise),
  };
}

export function recalculatePurchaseLine(line: PurchaseBillLine): PurchaseBillLine {
  const calc = computePurchaseLineTotals(line);
  return {
    ...line,
    taxableAmount: calc.taxableAmount,
    gstAmount: calc.gstAmount,
    lineTotal: calc.lineTotal,
  };
}

export function computePurchaseBillTotals(
  lines: PurchaseBillLine[],
  otherCharges: number,
  enableRoundOff = true,
): {
  subtotal: number;
  discountTotal: number;
  gstTotal: number;
  otherCharges: number;
  roundOff: number;
  grandTotal: number;
} {
  let subtotalPaise = 0;
  let discountTotalPaise = 0;
  let gstTotalPaise = 0;
  let lineTotalPaise = 0;

  for (const line of lines) {
    const calc = computePurchaseLineTotals(line);
    subtotalPaise += rupeesToPaise(calc.taxableAmount);
    discountTotalPaise += rupeesToPaise(calc.discountAmount);
    gstTotalPaise += rupeesToPaise(calc.gstAmount);
    lineTotalPaise += rupeesToPaise(calc.lineTotal);
  }

  const extraPaise = rupeesToPaise(Math.max(0, Number(otherCharges) || 0));
  const rawTotalPaise = lineTotalPaise + extraPaise;
  const roundedPaise = enableRoundOff ? Math.round(rawTotalPaise / 100) * 100 : rawTotalPaise;
  const roundOffPaise = roundedPaise - rawTotalPaise;

  return {
    subtotal: paiseToRupees(subtotalPaise),
    discountTotal: paiseToRupees(discountTotalPaise),
    gstTotal: paiseToRupees(gstTotalPaise),
    otherCharges: paiseToRupees(extraPaise),
    roundOff: paiseToRupees(roundOffPaise),
    grandTotal: paiseToRupees(roundedPaise),
  };
}

export function computePurchasePaymentStatus(
  grandTotal: number,
  payments: PurchasePaymentSplit[],
  dueDateIso: string,
  todayIso: string = new Date().toISOString().slice(0, 10),
): {
  paidAmount: number;
  balanceDue: number;
  paymentStatus: PurchasePaymentStatus;
} {
  const grandPaise = rupeesToPaise(Math.max(0, grandTotal));
  const paidPaise = payments.reduce((sum, p) => {
    if (p.mode === 'Credit') return sum;
    return sum + rupeesToPaise(Math.max(0, Number(p.amount) || 0));
  }, 0);
  const clampedPaidPaise = Math.min(grandPaise, paidPaise);
  const balancePaise = Math.max(0, grandPaise - clampedPaidPaise);

  let paymentStatus: PurchasePaymentStatus = 'Pending';
  if (grandPaise > 0 && balancePaise === 0) {
    paymentStatus = 'Paid';
  } else if (clampedPaidPaise > 0 && balancePaise > 0) {
    paymentStatus = dueDateIso && dueDateIso < todayIso ? 'Overdue' : 'Partial';
  } else if (balancePaise > 0) {
    paymentStatus = dueDateIso && dueDateIso < todayIso ? 'Overdue' : 'Pending';
  }

  return {
    paidAmount: paiseToRupees(clampedPaidPaise),
    balanceDue: paiseToRupees(balancePaise),
    paymentStatus,
  };
}

/**
 * Checks if the same vendor already has a non-cancelled bill with the same bill number.
 */
export function findDuplicateVendorBill(
  bills: PurchaseBill[],
  vendorId: string,
  billNumber: string,
  excludeBillId?: string,
): PurchaseBill | null {
  const cleanBill = billNumber.trim().toLowerCase();
  if (!vendorId || !cleanBill) return null;
  return (
    bills.find(
      (b) =>
        b.id !== excludeBillId &&
        b.status !== 'Cancelled' &&
        b.vendorId === vendorId &&
        b.billNumber.trim().toLowerCase() === cleanBill,
    ) ?? null
  );
}

/**
 * Blocks items without a valid sale price or flagged as pendingSalePrice from being billed.
 */
export function isProductBlockedFromBilling(product: Product | ManagedProduct): {
  blocked: boolean;
  reason?: string;
} {
  if (product.kotSoldOut) {
    return {
      blocked: true,
      reason: `Cannot add "${product.shortName || product.name}": Stopped / Sold Out in Kitchen Dishes Master.`,
    };
  }
  if (product.pendingSalePrice || (product.sellable !== false && (!Number.isFinite(product.price) || product.price <= 0))) {
    return {
      blocked: true,
      reason: `Cannot bill "${product.shortName || product.name}": Sale price is pending setup. Set sale price in Inventory → Pending Items. / விற்பனை விலை அமைக்கப்படவில்லை.`,
    };
  }
  return { blocked: false };
}

export interface PendingSetupItemRow {
  rowKey: string;
  purchaseBillId: string;
  billNumber: string;
  billDate: string;
  vendorId: string;
  vendorName: string;
  lineId: string;
  productId?: string;
  itemName: string;
  qty: number;
  unit: string;
  purchaseRate: number;
  salePrice?: number;
  pricingPercent?: number;
  rackNumber: string;
  putAwayLocation: string;
  pendingSalePrice: boolean;
  pendingRack: boolean;
  pendingStockPutAway: boolean;
}

export function collectPendingSetupItems(
  bills: PurchaseBill[],
  products: ManagedProduct[],
): PendingSetupItemRow[] {
  const rows: PendingSetupItemRow[] = [];
  const productMap = new Map(products.map((p) => [p.id, p]));

  for (const bill of bills) {
    if (bill.status !== 'Confirmed') continue;
    for (const line of bill.lines) {
      if (!line.pendingSalePrice && !line.pendingRack && !line.pendingStockPutAway) continue;
      const prod = line.productId ? productMap.get(line.productId) : undefined;
      rows.push({
        rowKey: `${bill.id}:${line.id}`,
        purchaseBillId: bill.id,
        billNumber: bill.billNumber,
        billDate: bill.billDate,
        vendorId: bill.vendorId,
        vendorName: bill.vendorName,
        lineId: line.id,
        productId: line.productId,
        itemName: prod?.name || line.itemName,
        qty: line.qty,
        unit: line.unit,
        purchaseRate: line.purchaseRate,
        salePrice: prod && prod.price > 0 ? prod.price : line.salePrice,
        pricingPercent: line.pricingPercent,
        rackNumber: line.rackNumber || prod?.rackNumber || '',
        putAwayLocation: line.putAwayLocation || prod?.putAwayLocation || '',
        pendingSalePrice: line.pendingSalePrice,
        pendingRack: line.pendingRack,
        pendingStockPutAway: line.pendingStockPutAway,
      });
    }
  }
  return rows;
}

export function calculateVendorPayableBalance(
  vendor: VendorRecord,
  vendorLedger: VendorLedgerEntry[],
  businessId?: string,
): number {
  const entries = vendorLedger.filter(
    (e) =>
      e.vendorId === vendor.id &&
      e.status === 'Confirmed' &&
      (!businessId || !e.businessId || e.businessId === businessId),
  );
  const openingPaise = rupeesToPaise(vendor.openingBalance || 0);
  const deltaPaise = entries.reduce(
    (sum, e) => sum + rupeesToPaise(e.credit) - rupeesToPaise(e.debit),
    0,
  );
  return paiseToRupees(openingPaise + deltaPaise);
}

/**
 * Computes remaining unused Vendor Advance balance strictly scoped by `businessId` + `vendorId`.
 * = sum(Confirmed 'Vendor Advance' debit entries) - sum('Advance' splits applied to non-cancelled bills).
 */
export function calculateVendorAdvanceBalance(
  vendorId: string,
  businessId: string,
  vendorLedger: VendorLedgerEntry[],
  bills: PurchaseBill[],
): number {
  if (!vendorId) return 0;
  const totalAdvancePaise = vendorLedger
    .filter(
      (e) =>
        e.vendorId === vendorId &&
        e.status === 'Confirmed' &&
        e.type === 'Vendor Advance' &&
        (!e.businessId || e.businessId === businessId),
    )
    .reduce((sum, e) => sum + rupeesToPaise(e.debit), 0);

  const usedAdvancePaise = bills
    .filter(
      (b) =>
        b.vendorId === vendorId &&
        b.status !== 'Cancelled' &&
        (!b.businessId || b.businessId === businessId),
    )
    .reduce(
      (sum, b) =>
        sum +
        b.payments
          .filter((p) => p.mode === 'Advance')
          .reduce((pSum, p) => pSum + rupeesToPaise(p.amount), 0),
      0,
    );

  return Math.max(0, paiseToRupees(totalAdvancePaise - usedAdvancePaise));
}

function nowTimestamp(): string {
  return new Date().toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function createAuditEntry(
  actor: string,
  action: PurchaseBillAuditEntry['action'],
  summary: string,
  reason?: string,
): PurchaseBillAuditEntry {
  return {
    id: generateUuid(),
    timestamp: nowTimestamp(),
    actor,
    action,
    summary,
    reason,
  };
}

export interface PurchaseBillDraftInput {
  id?: string;
  businessId: string;
  vendorId: string;
  vendorName: string;
  vendorPhone: string;
  vendorGstin: string;
  billNumber: string;
  billDate: string;
  entryDate: string;
  dueDate: string;
  notes: string;
  attachmentDataUrl?: string;
  attachmentName?: string;
  source: 'Manual' | 'OCR Gemini' | 'OCR Offline';
  pricingModeUsed: PricingCalcMode;
  lines: PurchaseBillLine[];
  otherCharges: number;
  enableRoundOff?: boolean;
  payments: PurchasePaymentSplit[];
}

export function buildPurchaseBillEntity(
  input: PurchaseBillDraftInput,
  status: PurchaseBill['status'],
  actorName: string,
  existing?: PurchaseBill,
): PurchaseBill {
  const recalculatedLines = input.lines.map(recalculatePurchaseLine);
  const totals = computePurchaseBillTotals(
    recalculatedLines,
    input.otherCharges,
    input.enableRoundOff ?? true,
  );
  const paymentSummary = computePurchasePaymentStatus(
    totals.grandTotal,
    input.payments,
    input.dueDate,
  );
  const nowIso = new Date().toISOString();

  const auditHistory: PurchaseBillAuditEntry[] = existing
    ? [...existing.auditHistory]
    : [
        createAuditEntry(
          actorName,
          status === 'Confirmed' ? 'Confirmed' : 'Created',
          `${status === 'Confirmed' ? 'Confirmed' : 'Saved Draft'} purchase bill ${input.billNumber} (${recalculatedLines.length} items, ₹${totals.grandTotal.toFixed(2)}).`,
        ),
      ];

  return {
    id: existing?.id || input.id || generateUuid(),
    businessId: input.businessId,
    vendorId: input.vendorId,
    vendorName: input.vendorName,
    vendorPhone: input.vendorPhone,
    vendorGstin: input.vendorGstin,
    billNumber: input.billNumber.trim(),
    billDate: input.billDate,
    entryDate: input.entryDate,
    dueDate: input.dueDate,
    notes: input.notes,
    attachmentDataUrl: input.attachmentDataUrl,
    attachmentName: input.attachmentName,
    source: input.source,
    pricingModeUsed: input.pricingModeUsed,
    lines: recalculatedLines,
    subtotal: totals.subtotal,
    discountTotal: totals.discountTotal,
    gstTotal: totals.gstTotal,
    otherCharges: totals.otherCharges,
    roundOff: totals.roundOff,
    grandTotal: totals.grandTotal,
    payments: input.payments.map((p) => ({
      ...p,
      id: p.id || generateUuid(),
    })),
    paidAmount: paymentSummary.paidAmount,
    balanceDue: paymentSummary.balanceDue,
    status,
    paymentStatus: paymentSummary.paymentStatus,
    auditHistory,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Saves or updates a Draft purchase bill without touching stock or vendor ledger.
 */
export function savePurchaseBillDraftAtomic(params: {
  input: PurchaseBillDraftInput;
  bills: PurchaseBill[];
  actorName: string;
}): { bill: PurchaseBill; bills: PurchaseBill[] } {
  const existing = params.input.id
    ? params.bills.find((b) => b.id === params.input.id)
    : undefined;
  if (existing && existing.status === 'Confirmed') {
    throw new Error('Confirmed purchase bills cannot be downgraded to Draft.');
  }
  const bill = buildPurchaseBillEntity(params.input, 'Draft', params.actorName, existing);
  if (existing) {
    bill.auditHistory = [
      createAuditEntry(
        params.actorName,
        'Edited',
        `Updated draft bill ${bill.billNumber} (${bill.lines.length} items, ₹${bill.grandTotal.toFixed(2)}).`,
      ),
      ...bill.auditHistory,
    ];
  }
  const nextBills = existing
    ? params.bills.map((b) => (b.id === bill.id ? bill : b))
    : [bill, ...params.bills];
  return { bill, bills: nextBills };
}

/**
 * Confirms a new or Draft Purchase Bill atomically:
 * 1. Creates any new products (NEVER fabricating barcodes or hardcoded rack/margin!)
 * 2. Increases stock via immutable StockMovement records (respecting purchase->stock unit conversion)
 * 3. Updates product pricing / pending flags
 * 4. Posts Vendor Ledger payable (credit) + immediate payments (debit)
 */
export function confirmPurchaseBillAtomic(params: {
  input: PurchaseBillDraftInput;
  items: ManagedProduct[];
  movements: StockMovement[];
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
  actorName: string;
  allowNegativeStock?: boolean;
}): {
  bill: PurchaseBill;
  items: ManagedProduct[];
  movements: StockMovement[];
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
} {
  const { input, actorName } = params;
  if (!input.vendorId) {
    throw new Error('Select or add a vendor before confirming the purchase bill.');
  }
  if (!input.billNumber.trim()) {
    throw new Error('Vendor bill number is required.');
  }
  if (input.lines.length === 0) {
    throw new Error('Add at least one item line before confirming.');
  }

  const existing = input.id ? params.bills.find((b) => b.id === input.id) : undefined;
  if (existing && existing.status === 'Confirmed') {
    return editConfirmedPurchaseBillAtomic({
      billId: existing.id,
      updatedInput: input,
      items: params.items,
      movements: params.movements,
      bills: params.bills,
      vendorLedger: params.vendorLedger,
      actorName,
      allowNegativeStock: params.allowNegativeStock,
    });
  }

  let workingItems = [...params.items];
  let workingMovements = [...params.movements];
  const nowIso = new Date().toISOString();

  const resolvedLines: PurchaseBillLine[] = input.lines.map((rawLine) => {
    const line = recalculatePurchaseLine(rawLine);
    let targetProductId = line.productId;
    let targetProduct = targetProductId
      ? workingItems.find((p) => p.id === targetProductId)
      : undefined;

    if (!targetProduct) {
      const plu = suggestNextPlu(workingItems);
      const shortcutCode = suggestShortcutCode(
        line.itemName,
        workingItems.map((p) => p.shortcutCode),
      );
      const unitConfig = normalizeItemUnitConfig(line.unit || 'Nos');
      const resolvedSalePrice =
        line.setPricingNow && typeof line.salePrice === 'number' && line.salePrice > 0
          ? roundMoney(line.salePrice)
          : 0;
      const pendingSalePrice = resolvedSalePrice <= 0 ? true : line.pendingSalePrice;
      const pendingRack = !line.rackNumber.trim() ? true : line.pendingRack;

      targetProduct = {
        id: generateUuid(),
        businessId: input.businessId,
        plu,
        shortcutCode,
        sku: `SKU-${plu}`,
        // GLOBAL RULE: never fabricate fake barcodes
        barcode: line.barcode.trim(),
        hsnCode: line.hsnCode.trim(),
        name: line.itemName.trim(),
        shortName:
          line.itemName.trim().length > 18
            ? `${line.itemName.trim().slice(0, 16)}…`
            : line.itemName.trim(),
        tamilName: line.itemName.trim(),
        categoryId: 'other',
        price: resolvedSalePrice,
        purchasePrice: roundMoney(line.purchaseRate),
        taxRate: line.gstRate,
        gstMode: line.taxInclusive ? 'inclusive' : 'exclusive',
        unit: unitConfig.stockUnit,
        unitConfig,
        trackStock: true,
        sellable: true,
        sellMode: 'direct',
        stock: 0,
        minStock: 5,
        brand: '',
        rackNumber: line.rackNumber.trim(),
        putAwayLocation: line.putAwayLocation.trim(),
        marginType: 'percent',
        marginValue: line.pricingPercent ?? 0,
        supplierId: input.vendorId,
        supplierName: input.vendorName,
        pendingSalePrice,
        pendingRack,
        pendingStockPutAway: line.pendingStockPutAway,
        description: `Added via Purchase Bill ${input.billNumber.trim()}`,
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      workingItems = [targetProduct, ...workingItems];
      targetProductId = targetProduct.id;
    } else {
      // Update existing product purchase rate, optional sale price, rack & pending flags
      const nextSalePrice =
        line.setPricingNow && typeof line.salePrice === 'number' && line.salePrice > 0
          ? roundMoney(line.salePrice)
          : targetProduct.price;
      const nextPendingSalePrice =
        line.setPricingNow && nextSalePrice > 0
          ? false
          : nextSalePrice <= 0
            ? true
            : line.pendingSalePrice;
      workingItems = workingItems.map((p) =>
        p.id === targetProduct!.id
          ? {
              ...p,
              purchasePrice: roundMoney(line.purchaseRate),
              price: nextSalePrice,
              taxRate: line.gstRate >= 0 ? line.gstRate : p.taxRate,
              gstMode: line.taxInclusive
                ? 'inclusive'
                : p.gstMode === 'exempt' && line.gstRate === 0
                  ? 'exempt'
                  : 'exclusive',
              hsnCode: line.hsnCode.trim() || p.hsnCode,
              rackNumber: line.rackNumber.trim() || p.rackNumber,
              putAwayLocation: line.putAwayLocation.trim() || p.putAwayLocation,
              pendingSalePrice: nextPendingSalePrice,
              pendingRack: line.pendingRack,
              pendingStockPutAway: line.pendingStockPutAway,
              supplierId: input.vendorId,
              supplierName: input.vendorName,
              updatedAt: nowIso,
            }
          : p,
      );
    }

    // Apply stock increase (convert purchase unit -> stock unit if applicable)
    const stockItem = workingItems.find((p) => p.id === targetProductId)!;
    const stockDelta = stockItem.trackStock
      ? convertUnitQty(
          line.qty,
          line.unit || stockItem.unit,
          stockItem.unitConfig?.stockUnit || stockItem.unit,
          stockItem.unitConfig,
        )
      : 0;

    if (stockItem.trackStock && stockDelta > 0) {
      const moved = applyStockMovement(workingItems, workingMovements, {
        businessId: input.businessId,
        productId: stockItem.id,
        type: 'Confirmed Purchase',
        deltaQty: stockDelta,
        reference: input.billNumber.trim(),
        employee: actorName,
        notes: `Purchase Bill ${input.billNumber.trim()} from ${input.vendorName} (${line.qty} ${line.unit} @ ₹${line.purchaseRate.toFixed(2)})`,
        unitCostPaise: rupeesToPaise(line.purchaseRate),
        totalCostPaise: rupeesToPaise(line.lineTotal),
        allowNegativeStock: params.allowNegativeStock,
      });
      workingItems = moved.products;
      workingMovements = moved.movements;
    }

    return {
      ...line,
      productId: targetProductId,
      isNewProduct: false,
      pendingSalePrice:
        (line.setPricingNow && typeof line.salePrice === 'number' && line.salePrice > 0)
          ? false
          : stockItem.price <= 0
            ? true
            : line.pendingSalePrice,
    };
  });

  const bill = buildPurchaseBillEntity(
    { ...input, lines: resolvedLines },
    'Confirmed',
    actorName,
    existing,
  );
  if (existing) {
    bill.auditHistory = [
      createAuditEntry(
        actorName,
        'Confirmed',
        `Confirmed draft bill ${bill.billNumber} — stock increased for ${resolvedLines.length} item(s), vendor payable ₹${bill.grandTotal.toFixed(2)} posted.`,
      ),
      ...bill.auditHistory,
    ];
  }

  // Post to Vendor Ledger: Purchase Bill = credit (increases payable)
  const newLedgerEntries: VendorLedgerEntry[] = [
    {
      id: generateUuid(),
      businessId: input.businessId,
      vendorId: bill.vendorId,
      purchaseBillId: bill.id,
      date: bill.billDate,
      reference: bill.billNumber,
      type: 'Purchase Bill',
      credit: bill.grandTotal,
      debit: 0,
      status: 'Confirmed',
      notes: `Purchase bill ${bill.billNumber} (${bill.lines.length} items) — ${bill.source}`,
    },
  ];

  // Post immediate split payments = debit (reduces payable; skip 'Advance' because cash left when advance was recorded)
  for (const pay of bill.payments) {
    if (pay.mode === 'Credit' || pay.mode === 'Advance' || pay.amount <= 0) continue;
    newLedgerEntries.push({
      id: generateUuid(),
      businessId: input.businessId,
      vendorId: bill.vendorId,
      purchaseBillId: bill.id,
      date: pay.paidAt || bill.billDate,
      reference: pay.referenceNo || `PAY-${bill.billNumber}`,
      type: 'Payment Made',
      credit: 0,
      debit: roundMoney(pay.amount),
      paymentMode: pay.mode,
      status: 'Confirmed',
      notes: `Payment on purchase bill ${bill.billNumber} via ${pay.mode}${pay.referenceNo ? ` (Ref: ${pay.referenceNo})` : ''}`,
    });
  }

  // Automatically apply remaining vendor advance for this vendor & businessId (only when not editing an already-confirmed bill)
  if (!existing && bill.balanceDue > 0) {
    const availableAdvance = calculateVendorAdvanceBalance(
      bill.vendorId,
      input.businessId,
      params.vendorLedger,
      params.bills,
    );
    if (availableAdvance > 0) {
      const applyPaise = Math.min(
        rupeesToPaise(availableAdvance),
        rupeesToPaise(bill.balanceDue),
      );
      if (applyPaise > 0) {
        const applyAmount = paiseToRupees(applyPaise);
        const remainingAdvanceAfter = Math.max(
          0,
          paiseToRupees(rupeesToPaise(availableAdvance) - applyPaise),
        );
        const advSplit: PurchasePaymentSplit = {
          id: generateUuid(),
          mode: 'Advance',
          amount: applyAmount,
          referenceNo: `ADV-AUTO-${bill.billNumber}`,
          paidAt: bill.billDate,
          notes: `Auto-applied from Vendor Advance (Remaining: ₹${remainingAdvanceAfter.toFixed(2)})`,
        };
        const updatedPayments = [...bill.payments, advSplit];
        const advSummary = computePurchasePaymentStatus(
          bill.grandTotal,
          updatedPayments,
          bill.dueDate,
        );
        bill.payments = updatedPayments;
        bill.paidAmount = advSummary.paidAmount;
        bill.balanceDue = advSummary.balanceDue;
        bill.paymentStatus = advSummary.paymentStatus;
        bill.auditHistory = [
          createAuditEntry(
            actorName,
            'Payment Recorded',
            `Auto-applied ₹${applyAmount.toFixed(2)} from Vendor Advance. Balance due: ₹${advSummary.balanceDue.toFixed(2)} · Remaining advance: ₹${remainingAdvanceAfter.toFixed(2)}.`,
          ),
          ...bill.auditHistory,
        ];
        newLedgerEntries.push({
          id: generateUuid(),
          businessId: input.businessId,
          vendorId: bill.vendorId,
          purchaseBillId: bill.id,
          date: bill.billDate,
          reference: advSplit.referenceNo,
          type: 'Advance Applied',
          credit: 0,
          debit: 0,
          paymentMode: 'Advance',
          status: 'Confirmed',
          notes: `Auto-adjusted ₹${applyAmount.toFixed(2)} advance on ${bill.billNumber}. Remaining advance: ₹${remainingAdvanceAfter.toFixed(2)}`,
        });
      }
    }
  }

  const nextBills = existing
    ? params.bills.map((b) => (b.id === bill.id ? bill : b))
    : [bill, ...params.bills];
  const nextVendorLedger = [...newLedgerEntries.reverse(), ...params.vendorLedger];

  return {
    bill,
    items: workingItems,
    movements: workingMovements,
    bills: nextBills,
    vendorLedger: nextVendorLedger,
  };
}

/**
 * Edits a Confirmed Purchase Bill safely:
 * - Never hard-deletes the bill
 * - Computes stock quantity deltas and logs Stock Adjustment movements
 * - Adjusts Vendor Ledger if total or paid amount changed
 * - Appends an immutable audit trail entry
 */
export function editConfirmedPurchaseBillAtomic(params: {
  billId: string;
  updatedInput: PurchaseBillDraftInput;
  items: ManagedProduct[];
  movements: StockMovement[];
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
  actorName: string;
  editReason?: string;
  allowNegativeStock?: boolean;
}): {
  bill: PurchaseBill;
  items: ManagedProduct[];
  movements: StockMovement[];
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
} {
  const existing = params.bills.find((b) => b.id === params.billId);
  if (!existing) {
    throw new Error('Purchase bill not found.');
  }
  if (existing.status === 'Cancelled') {
    throw new Error('Cancelled purchase bills cannot be edited.');
  }

  let workingItems = [...params.items];
  let workingMovements = [...params.movements];
  let workingLedger = [...params.vendorLedger];

  // Build old stock qty map per productId
  const oldQtyByProduct = new Map<string, number>();
  for (const oldLine of existing.lines) {
    if (!oldLine.productId) continue;
    const prod = workingItems.find((p) => p.id === oldLine.productId);
    if (!prod || !prod.trackStock) continue;
    const stockQty = convertUnitQty(
      oldLine.qty,
      oldLine.unit || prod.unit,
      prod.unitConfig?.stockUnit || prod.unit,
      prod.unitConfig,
    );
    oldQtyByProduct.set(oldLine.productId, (oldQtyByProduct.get(oldLine.productId) ?? 0) + stockQty);
  }

  const newQtyByProduct = new Map<string, number>();
  const normalizedLines = params.updatedInput.lines.map((raw) => {
    const line = recalculatePurchaseLine(raw);
    if (line.productId) {
      const prod = workingItems.find((p) => p.id === line.productId);
      if (prod && prod.trackStock) {
        const stockQty = convertUnitQty(
          line.qty,
          line.unit || prod.unit,
          prod.unitConfig?.stockUnit || prod.unit,
          prod.unitConfig,
        );
        newQtyByProduct.set(line.productId, (newQtyByProduct.get(line.productId) ?? 0) + stockQty);
      }
    }
    return line;
  });

  // Apply stock deltas for every affected product
  const allProductIds = new Set([...oldQtyByProduct.keys(), ...newQtyByProduct.keys()]);
  for (const pid of allProductIds) {
    const delta = roundMoney((newQtyByProduct.get(pid) ?? 0) - (oldQtyByProduct.get(pid) ?? 0));
    if (delta === 0) continue;
    const moved = applyStockMovement(workingItems, workingMovements, {
      businessId: existing.businessId,
      productId: pid,
      type: 'Stock Adjustment',
      deltaQty: delta,
      reference: `EDIT-${params.updatedInput.billNumber.trim()}`,
      employee: params.actorName,
      notes: `Purchase bill ${existing.billNumber} edited (${delta > 0 ? '+' : ''}${delta})${params.editReason ? ` — ${params.editReason}` : ''}`,
      allowNegativeStock: params.allowNegativeStock,
    });
    workingItems = moved.products;
    workingMovements = moved.movements;
  }

  const updatedBill = buildPurchaseBillEntity(
    { ...params.updatedInput, id: existing.id, lines: normalizedLines },
    'Confirmed',
    params.actorName,
    existing,
  );

  // Post Vendor Ledger delta if grandTotal changed
  const totalDeltaPaise =
    rupeesToPaise(updatedBill.grandTotal) - rupeesToPaise(existing.grandTotal);
  if (totalDeltaPaise !== 0) {
    workingLedger = [
      {
        id: generateUuid(),
        businessId: existing.businessId,
        vendorId: updatedBill.vendorId,
        purchaseBillId: updatedBill.id,
        date: updatedBill.billDate,
        reference: `ADJ-${updatedBill.billNumber}`,
        type: totalDeltaPaise > 0 ? 'Purchase Bill' : 'Debit Note',
        credit: totalDeltaPaise > 0 ? paiseToRupees(totalDeltaPaise) : 0,
        debit: totalDeltaPaise < 0 ? paiseToRupees(Math.abs(totalDeltaPaise)) : 0,
        status: 'Confirmed',
        notes: `Bill edit adjustment for ${updatedBill.billNumber} (₹${existing.grandTotal.toFixed(2)} → ₹${updatedBill.grandTotal.toFixed(2)})`,
      },
      ...workingLedger,
    ];
  }

  // Post Vendor Ledger delta if paidAmount changed
  const paidDeltaPaise =
    rupeesToPaise(updatedBill.paidAmount) - rupeesToPaise(existing.paidAmount);
  if (paidDeltaPaise > 0) {
    workingLedger = [
      {
        id: generateUuid(),
        businessId: existing.businessId,
        vendorId: updatedBill.vendorId,
        purchaseBillId: updatedBill.id,
        date: new Date().toISOString().slice(0, 10),
        reference: `PAY-${updatedBill.billNumber}`,
        type: 'Payment Made',
        credit: 0,
        debit: paiseToRupees(paidDeltaPaise),
        paymentMode: updatedBill.payments[updatedBill.payments.length - 1]?.mode || 'Cash',
        status: 'Confirmed',
        notes: `Additional payment recorded while editing ${updatedBill.billNumber}`,
      },
      ...workingLedger,
    ];
  }

  updatedBill.auditHistory = [
    createAuditEntry(
      params.actorName,
      'Edited',
      `Edited bill ${existing.billNumber}: Total ₹${existing.grandTotal.toFixed(2)} → ₹${updatedBill.grandTotal.toFixed(2)}, Paid ₹${existing.paidAmount.toFixed(2)} → ₹${updatedBill.paidAmount.toFixed(2)}.`,
      params.editReason,
    ),
    ...existing.auditHistory,
  ];

  const nextBills = params.bills.map((b) => (b.id === updatedBill.id ? updatedBill : b));
  return {
    bill: updatedBill,
    items: workingItems,
    movements: workingMovements,
    bills: nextBills,
    vendorLedger: workingLedger,
  };
}

/**
 * Cancels a Purchase Bill with a mandatory reason and reverses stock + Vendor Ledger atomically.
 * Confirmed bills are NEVER hard-deleted.
 */
export function cancelPurchaseBillAtomic(params: {
  billId: string;
  reason: string;
  items: ManagedProduct[];
  movements: StockMovement[];
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
  actorName: string;
}): {
  bill: PurchaseBill;
  items: ManagedProduct[];
  movements: StockMovement[];
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
} {
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    throw new Error('Cancellation reason is required to cancel a purchase bill.');
  }

  const target = params.bills.find((b) => b.id === params.billId);
  if (!target) {
    throw new Error('Purchase bill not found.');
  }
  if (target.status === 'Cancelled') {
    throw new Error('Purchase bill is already cancelled.');
  }

  let workingItems = [...params.items];
  let workingMovements = [...params.movements];
  let workingLedger = [...params.vendorLedger];

  if (target.status === 'Confirmed') {
    // 1. Reverse stock for each tracked line item
    for (const line of target.lines) {
      if (!line.productId) continue;
      const prod = workingItems.find((p) => p.id === line.productId);
      if (!prod || !prod.trackStock) continue;
      const stockDelta = convertUnitQty(
        line.qty,
        line.unit || prod.unit,
        prod.unitConfig?.stockUnit || prod.unit,
        prod.unitConfig,
      );
      if (stockDelta > 0) {
        const moved = applyStockMovement(workingItems, workingMovements, {
          businessId: target.businessId,
          productId: prod.id,
          type: 'Cancellation',
          deltaQty: -stockDelta,
          reference: `CANCEL-${target.billNumber}`,
          employee: params.actorName,
          notes: `Cancelled purchase bill ${target.billNumber}: ${cleanReason}`,
          reason: cleanReason,
          allowNegativeStock: true,
        });
        workingItems = moved.products;
        workingMovements = moved.movements;
      }
    }

    // 2. Reverse Vendor Ledger entries (mark original entries cancelled + add explicit reversal note)
    const billLedgerExists = workingLedger.some((e) => e.purchaseBillId === target.id);
    if (billLedgerExists) {
      workingLedger = workingLedger.map((entry) =>
        entry.purchaseBillId === target.id
          ? {
              ...entry,
              status: 'Cancelled' as const,
              notes: `${entry.notes} [Cancelled: ${cleanReason}]`,
            }
          : entry,
      );
    } else if (target.grandTotal > 0) {
      // Fallback reversal if legacy bill had no linked purchaseBillId
      workingLedger = [
        {
          id: generateUuid(),
          businessId: target.businessId,
          vendorId: target.vendorId,
          purchaseBillId: target.id,
          date: new Date().toISOString().slice(0, 10),
          reference: `CANCEL-${target.billNumber}`,
          type: 'Debit Note',
          credit: 0,
          debit: target.grandTotal,
          status: 'Confirmed',
          notes: `Reversal for cancelled purchase bill ${target.billNumber}: ${cleanReason}`,
        },
        ...workingLedger,
      ];
    }
  }

  const nowIso = new Date().toISOString();
  const cancelledBill: PurchaseBill = {
    ...target,
    status: 'Cancelled',
    cancelledReason: cleanReason,
    cancelledAt: nowIso,
    balanceDue: 0,
    updatedAt: nowIso,
    auditHistory: [
      createAuditEntry(
        params.actorName,
        'Cancelled',
        `Cancelled purchase bill ${target.billNumber} and reversed stock & vendor ledger.`,
        cleanReason,
      ),
      ...target.auditHistory,
    ],
  };

  const nextBills = params.bills.map((b) => (b.id === target.id ? cancelledBill : b));
  return {
    bill: cancelledBill,
    items: workingItems,
    movements: workingMovements,
    bills: nextBills,
    vendorLedger: workingLedger,
  };
}

export interface VendorBillAllocation {
  billId: string;
  amount: number;
}

/**
 * Settles one or many pending/partial/overdue vendor purchase bills (partial payments allowed)
 * and posts Payment Made (debit) entries to the Vendor Ledger atomically.
 */
export function settleVendorBillsAtomic(params: {
  businessId: string;
  vendorId: string;
  allocations: VendorBillAllocation[];
  mode: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>;
  referenceNo: string;
  paidAt: string;
  notes?: string;
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
  actorName: string;
}): {
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
  totalSettled: number;
  settledBillCount: number;
} {
  const validAllocs = params.allocations.filter((a) => Number(a.amount) > 0);
  if (validAllocs.length === 0) {
    throw new Error('Enter a payment amount for at least one pending purchase bill.');
  }

  let workingBills = [...params.bills];
  const newLedgerEntries: VendorLedgerEntry[] = [];
  let totalSettledPaise = 0;
  let settledBillCount = 0;

  for (const alloc of validAllocs) {
    const bill = workingBills.find(
      (b) => b.id === alloc.billId && b.vendorId === params.vendorId && b.status === 'Confirmed',
    );
    if (!bill || bill.balanceDue <= 0) continue;

    const allocPaise = Math.min(rupeesToPaise(bill.balanceDue), rupeesToPaise(alloc.amount));
    if (allocPaise <= 0) continue;
    const allocAmount = paiseToRupees(allocPaise);

    const split: PurchasePaymentSplit = {
      id: generateUuid(),
      mode: params.mode,
      amount: allocAmount,
      referenceNo: params.referenceNo.trim(),
      paidAt: params.paidAt,
      notes: params.notes?.trim() || '',
    };

    const nextPayments = [...bill.payments, split];
    const paySummary = computePurchasePaymentStatus(
      bill.grandTotal,
      nextPayments,
      bill.dueDate,
    );

    const updatedBill: PurchaseBill = {
      ...bill,
      payments: nextPayments,
      paidAmount: paySummary.paidAmount,
      balanceDue: paySummary.balanceDue,
      paymentStatus: paySummary.paymentStatus,
      updatedAt: new Date().toISOString(),
      auditHistory: [
        createAuditEntry(
          params.actorName,
          'Payment Recorded',
          `Settled ₹${allocAmount.toFixed(2)} via ${params.mode}${params.referenceNo ? ` (Ref: ${params.referenceNo})` : ''}. Balance: ₹${paySummary.balanceDue.toFixed(2)}.`,
        ),
        ...bill.auditHistory,
      ],
    };

    workingBills = workingBills.map((b) => (b.id === bill.id ? updatedBill : b));
    newLedgerEntries.push({
      id: generateUuid(),
      businessId: params.businessId,
      vendorId: params.vendorId,
      purchaseBillId: bill.id,
      date: params.paidAt,
      reference: params.referenceNo.trim() || `PAY-${bill.billNumber}`,
      type: 'Payment Made',
      credit: 0,
      debit: allocAmount,
      paymentMode: params.mode,
      status: 'Confirmed',
      notes:
        params.notes?.trim() ||
        `Bill settlement for ${bill.billNumber} via ${params.mode}`,
    });

    totalSettledPaise += allocPaise;
    settledBillCount += 1;
  }

  return {
    bills: workingBills,
    vendorLedger: [...newLedgerEntries.reverse(), ...params.vendorLedger],
    totalSettled: paiseToRupees(totalSettledPaise),
    settledBillCount,
  };
}

/**
 * Records a Vendor Advance payment (strictly scoped by `businessId` + `vendorId`).
 * When `autoApplyToOpenBills` is true (default), FIFO-applies available advance against open Confirmed bills
 * for that vendor + businessId and leaves any excess as Remaining Advance balance for future bills.
 */
export function recordVendorAdvanceAtomic(params: {
  businessId: string;
  vendorId: string;
  amount: number;
  mode: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>;
  referenceNo: string;
  paidAt: string;
  notes?: string;
  autoApplyToOpenBills?: boolean;
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
  actorName: string;
}): {
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
  advanceAmount: number;
  appliedAmount: number;
  appliedBillCount: number;
  remainingAdvanceBalance: number;
} {
  if (!params.vendorId) {
    throw new Error('Select a vendor before recording an advance payment.');
  }
  const advancePaise = rupeesToPaise(params.amount);
  if (advancePaise <= 0) {
    throw new Error('Enter an advance payment amount greater than ₹0.');
  }

  const advanceAmount = paiseToRupees(advancePaise);
  const advanceEntry: VendorLedgerEntry = {
    id: generateUuid(),
    businessId: params.businessId,
    vendorId: params.vendorId,
    date: params.paidAt,
    reference: params.referenceNo.trim() || `ADV-${params.paidAt.replace(/-/g, '')}`,
    type: 'Vendor Advance',
    credit: 0,
    debit: advanceAmount,
    paymentMode: params.mode,
    status: 'Confirmed',
    notes:
      params.notes?.trim() ||
      `Vendor advance paid via ${params.mode}${params.referenceNo.trim() ? ` (Ref: ${params.referenceNo.trim()})` : ''}`,
  };

  let workingLedger: VendorLedgerEntry[] = [advanceEntry, ...params.vendorLedger];
  let workingBills = [...params.bills];
  let totalAppliedPaise = 0;
  let appliedBillCount = 0;

  if (params.autoApplyToOpenBills !== false) {
    const availableAdvanceBefore = calculateVendorAdvanceBalance(
      params.vendorId,
      params.businessId,
      workingLedger,
      workingBills,
    );
    let remainingPoolPaise = rupeesToPaise(availableAdvanceBefore);

    const openBills = workingBills
      .filter(
        (b) =>
          b.vendorId === params.vendorId &&
          b.status === 'Confirmed' &&
          b.balanceDue > 0 &&
          (!b.businessId || b.businessId === params.businessId),
      )
      .sort((a, b) => a.billDate.localeCompare(b.billDate) || a.createdAt.localeCompare(b.createdAt));

    const appliedEntries: VendorLedgerEntry[] = [];
    for (const bill of openBills) {
      if (remainingPoolPaise <= 0) break;
      const duePaise = rupeesToPaise(bill.balanceDue);
      const applyPaise = Math.min(remainingPoolPaise, duePaise);
      if (applyPaise <= 0) continue;

      const applyAmount = paiseToRupees(applyPaise);
      remainingPoolPaise -= applyPaise;
      totalAppliedPaise += applyPaise;
      appliedBillCount += 1;

      const split: PurchasePaymentSplit = {
        id: generateUuid(),
        mode: 'Advance',
        amount: applyAmount,
        referenceNo: advanceEntry.reference,
        paidAt: params.paidAt,
        notes: params.notes?.trim() || 'Auto-applied from Vendor Advance',
      };

      const nextPayments = [...bill.payments, split];
      const paySummary = computePurchasePaymentStatus(
        bill.grandTotal,
        nextPayments,
        bill.dueDate,
      );

      const updatedBill: PurchaseBill = {
        ...bill,
        payments: nextPayments,
        paidAmount: paySummary.paidAmount,
        balanceDue: paySummary.balanceDue,
        paymentStatus: paySummary.paymentStatus,
        updatedAt: new Date().toISOString(),
        auditHistory: [
          createAuditEntry(
            params.actorName,
            'Payment Recorded',
            `Applied ₹${applyAmount.toFixed(2)} from Vendor Advance (${advanceEntry.reference}). Balance due: ₹${paySummary.balanceDue.toFixed(2)}.`,
          ),
          ...bill.auditHistory,
        ],
      };

      workingBills = workingBills.map((b) => (b.id === bill.id ? updatedBill : b));
      appliedEntries.push({
        id: generateUuid(),
        businessId: params.businessId,
        vendorId: params.vendorId,
        purchaseBillId: bill.id,
        date: params.paidAt,
        reference: advanceEntry.reference,
        type: 'Advance Applied',
        credit: 0,
        debit: 0,
        paymentMode: 'Advance',
        status: 'Confirmed',
        notes: `Advance adjusted ₹${applyAmount.toFixed(2)} onto bill ${bill.billNumber}`,
      });
    }

    if (appliedEntries.length > 0) {
      workingLedger = [...appliedEntries.reverse(), ...workingLedger];
    }
  }

  const remainingAdvanceBalance = calculateVendorAdvanceBalance(
    params.vendorId,
    params.businessId,
    workingLedger,
    workingBills,
  );

  return {
    bills: workingBills,
    vendorLedger: workingLedger,
    advanceAmount,
    appliedAmount: paiseToRupees(totalAppliedPaise),
    appliedBillCount,
    remainingAdvanceBalance,
  };
}

/**
 * Resolves pending setup flags (Sale Price, Rack, Stock Put-away) inline from the Pending Items screen.
 * Updates both the PurchaseBill line and the corresponding ManagedProduct atomically.
 */
export function resolvePendingItemSetupAtomic(params: {
  purchaseBillId: string;
  lineId: string;
  salePrice?: number;
  pricingPercent?: number;
  rackNumber?: string;
  putAwayLocation?: string;
  markStockPlaced?: boolean;
  items: ManagedProduct[];
  bills: PurchaseBill[];
  actorName: string;
}): {
  items: ManagedProduct[];
  bills: PurchaseBill[];
} {
  const bill = params.bills.find((b) => b.id === params.purchaseBillId);
  if (!bill) throw new Error('Purchase bill not found.');
  const line = bill.lines.find((l) => l.id === params.lineId);
  if (!line) throw new Error('Purchase line item not found.');

  const nextSalePrice =
    typeof params.salePrice === 'number' && params.salePrice > 0
      ? roundMoney(params.salePrice)
      : line.salePrice;
  const nextRack =
    params.rackNumber !== undefined ? params.rackNumber.trim() : line.rackNumber;
  const nextPutAway =
    params.putAwayLocation !== undefined ? params.putAwayLocation.trim() : line.putAwayLocation;

  const nextPendingSalePrice =
    typeof nextSalePrice === 'number' && nextSalePrice > 0 ? false : line.pendingSalePrice;
  const nextPendingRack = nextRack ? false : line.pendingRack;
  const nextPendingPutAway = params.markStockPlaced ? false : line.pendingStockPutAway;

  const updatedLine: PurchaseBillLine = {
    ...line,
    salePrice: nextSalePrice,
    pricingPercent: params.pricingPercent ?? line.pricingPercent,
    profitPerUnit:
      typeof nextSalePrice === 'number' && nextSalePrice > 0
        ? roundMoney(nextSalePrice - line.purchaseRate)
        : line.profitPerUnit,
    rackNumber: nextRack,
    putAwayLocation: nextPutAway,
    pendingSalePrice: nextPendingSalePrice,
    pendingRack: nextPendingRack,
    pendingStockPutAway: nextPendingPutAway,
  };

  const nowIso = new Date().toISOString();
  const nextItems = params.items.map((p) => {
    if (p.id !== line.productId) return p;
    return {
      ...p,
      price:
        typeof nextSalePrice === 'number' && nextSalePrice > 0 ? nextSalePrice : p.price,
      rackNumber: nextRack || p.rackNumber,
      putAwayLocation: nextPutAway || p.putAwayLocation,
      pendingSalePrice: nextPendingSalePrice,
      pendingRack: nextPendingRack,
      pendingStockPutAway: nextPendingPutAway,
      updatedAt: nowIso,
    };
  });

  const nextBills = params.bills.map((b) => {
    if (b.id !== bill.id) return b;
    return {
      ...b,
      lines: b.lines.map((l) => (l.id === line.id ? updatedLine : l)),
      updatedAt: nowIso,
      auditHistory: [
        createAuditEntry(
          params.actorName,
          'Pending Resolved',
          `Updated setup for "${line.itemName}": ${nextSalePrice ? `Sale ₹${nextSalePrice.toFixed(2)}` : ''}${nextRack ? ` · Rack ${nextRack}` : ''}${params.markStockPlaced ? ` · Placed (${nextPutAway || 'Store'})` : ''}.`,
        ),
        ...b.auditHistory,
      ],
    };
  });

  return { items: nextItems, bills: nextBills };
}
