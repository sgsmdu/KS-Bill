import { PricingCalcMode } from '../types/adminSettings';
import { VendorLedgerEntry } from '../types/directory';
import {
  ManagedProduct,
  PurchaseBill,
  PurchaseBillLine,
  PurchasePaymentMode,
  StockMovement,
} from '../types/inventory';
import { roundMoney } from './inventoryLogic';
import { generateUuid } from './money';
import {
  PurchaseBillDraftInput,
  confirmPurchaseBillAtomic,
  findDuplicateVendorBill,
  recalculatePurchaseLine,
} from './purchaseBillLogic';

export const VENDOR_IMPORTER_MIN_WIDTH_PX = 768;

/**
 * Side-by-side Vendor Bill OCR importer is restricted strictly to PC & Tablet viewports (>= 768px).
 */
export function isVendorImporterSupportedViewport(widthPx: number): boolean {
  return Number.isFinite(widthPx) && widthPx >= VENDOR_IMPORTER_MIN_WIDTH_PX;
}

export interface OcrSelectableOutputState {
  rawText: string;
  lines: string[];
  autoFilledRowsCount: 0;
}

/**
 * Produces a selectable/clickable raw OCR output payload for manual copy-paste ONLY.
 * Never auto-fills line-item rows.
 */
export function formatOcrSelectableOutput(rawText: string): OcrSelectableOutputState {
  const normalized = (rawText || '').replace(/\r\n/g, '\n').trim();
  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    rawText: normalized,
    lines,
    autoFilledRowsCount: 0,
  };
}

export interface VendorImporterDraftRow {
  id: string;
  productId?: string;
  itemName: string;
  qty: number;
  unit: string;
  purchaseRate: number;
  gstRate: number;
  taxInclusive: boolean;
  rackNumber: string;
  hsnCode: string;
  barcode: string;
  note: string;
  rawText?: string;
  ambiguous: boolean;
  ambiguousReason?: string;
  mergedFromCount?: number;
}

export interface VendorImporterMergeUndo {
  prevRows: VendorImporterDraftRow[];
  mergedRowId: string;
  mergedItemName: string;
  addedQty: number;
}

export interface MergeRowResult {
  rows: VendorImporterDraftRow[];
  merged: boolean;
  requiresRateSplitChoice: boolean;
  conflictingRowId?: string;
  undoSnapshot: VendorImporterMergeUndo | null;
}

export interface VendorBillImportInput {
  businessId: string;
  vendorId: string;
  vendorName: string;
  vendorPhone: string;
  vendorGstin: string;
  billNumber: string;
  billDate: string;
  dueDate?: string;
  notes?: string;
  attachmentName?: string;
  paymentMode?: PurchasePaymentMode;
  paidAmount?: number;
  pricingModeUsed: PricingCalcMode;
  importSubmissionKey?: string;
  rows: VendorImporterDraftRow[];
}

export interface VendorBillImportResult {
  ok: boolean;
  error?: string;
  duplicateBlocked?: boolean;
  idempotentHit?: boolean;
  existingBill?: PurchaseBill;
  bill?: PurchaseBill;
  items: ManagedProduct[];
  movements: StockMovement[];
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
}

export function createEmptyImporterRow(
  overrides: Partial<VendorImporterDraftRow> = {},
): VendorImporterDraftRow {
  return {
    id: generateUuid(),
    itemName: '',
    qty: 1,
    unit: 'Nos',
    purchaseRate: 0,
    gstRate: 0,
    taxInclusive: false,
    rackNumber: '',
    hsnCode: '',
    barcode: '',
    note: '',
    ambiguous: false,
    ...overrides,
  };
}

function cleanNumberToken(token: string): number | null {
  const cleaned = token
    .replace(/₹|rs\.?|inr|%/gi, '')
    .replace(/,/g, '')
    .trim();
  if (!cleaned) return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

function isLikelyHeaderLine(line: string): boolean {
  const lower = line.toLowerCase();
  const hits = ['item', 'qty', 'quantity', 'rate', 'price', 'gst', 'tax', 'amount', 'total'].filter(
    (k) => lower.includes(k),
  );
  return hits.length >= 2 && !/\d/.test(line);
}

/**
 * Bulk Paste "Split into rows" parser:
 * Converts pasted lines (TSV, CSV, pipe-delimited, or free text) into editable draft rows.
 * Unparseable / ambiguous lines are flagged for quick inline edit without blocking entry.
 */
export function parseBulkVendorLinesToRows(
  rawText: string,
  options: { defaultTaxInclusive?: boolean; defaultGstRate?: number } = {},
): VendorImporterDraftRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: VendorImporterDraftRow[] = [];
  const defaultTaxInc = Boolean(options.defaultTaxInclusive);
  const defaultGst = Math.max(0, Number(options.defaultGstRate) || 0);

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (i === 0 && isLikelyHeaderLine(raw)) continue;

    const delimiter = raw.includes('\t')
      ? '\t'
      : raw.includes('|')
        ? '|'
        : raw.includes(',')
          ? ','
          : null;

    if (delimiter) {
      const parts = raw.split(delimiter).map((p) => p.trim());
      const itemName = (parts[0] || '').trim();
      const qtyNum = parts[1] !== undefined ? cleanNumberToken(parts[1]) : null;
      const rateNum = parts[2] !== undefined ? cleanNumberToken(parts[2]) : null;
      const gstNum = parts[3] !== undefined ? cleanNumberToken(parts[3]) : null;
      const rackText = parts[4] ? parts[4].trim() : '';
      const hsnText = parts[5] ? parts[5].trim() : '';

      const problems: string[] = [];
      if (!itemName) problems.push('Missing item name');
      if (qtyNum === null || qtyNum <= 0) problems.push('Check quantity');
      if (rateNum === null || rateNum < 0) problems.push('Check rate');
      if (parts[3] !== undefined && parts[3].trim() !== '' && gstNum === null) {
        problems.push('Check GST %');
      }

      rows.push(
        createEmptyImporterRow({
          itemName: itemName || raw,
          qty: qtyNum !== null && qtyNum > 0 ? qtyNum : 1,
          purchaseRate: rateNum !== null && rateNum >= 0 ? roundMoney(rateNum) : 0,
          gstRate: gstNum !== null && gstNum >= 0 ? gstNum : defaultGst,
          taxInclusive: defaultTaxInc,
          rackNumber: rackText,
          hsnCode: hsnText,
          rawText: raw,
          ambiguous: problems.length > 0,
          ambiguousReason: problems.length > 0 ? problems.join(' · ') : undefined,
        }),
      );
      continue;
    }

    const normalized = raw
      .replace(/gst\s*[:@]?\s*/gi, ' ')
      .replace(/\s+[xX×*@]\s+/g, ' ');
    const tokens = normalized.split(/\s+/).filter(Boolean);

    const trailingNumbers: number[] = [];
    let splitIdx = tokens.length;
    while (splitIdx > 1 && trailingNumbers.length < 3) {
      const candidate = cleanNumberToken(tokens[splitIdx - 1]);
      if (candidate === null) break;
      trailingNumbers.unshift(candidate);
      splitIdx -= 1;
    }

    const namePart = tokens.slice(0, splitIdx).join(' ').trim();
    const hasTrailingNums = trailingNumbers.length >= 2;
    let qty = 1;
    let rate = 0;
    let gst = defaultGst;
    const problems: string[] = [];

    if (trailingNumbers.length === 1) {
      qty = trailingNumbers[0] > 0 ? trailingNumbers[0] : 1;
      problems.push('Rate not found — verify rate & GST%');
    } else if (trailingNumbers.length === 2) {
      qty = trailingNumbers[0] > 0 ? trailingNumbers[0] : 1;
      rate = trailingNumbers[1] >= 0 ? roundMoney(trailingNumbers[1]) : 0;
      if (trailingNumbers[0] <= 0) problems.push('Check quantity');
    } else if (trailingNumbers.length >= 3) {
      qty = trailingNumbers[0] > 0 ? trailingNumbers[0] : 1;
      rate = trailingNumbers[1] >= 0 ? roundMoney(trailingNumbers[1]) : 0;
      gst = trailingNumbers[2] >= 0 && trailingNumbers[2] <= 40 ? trailingNumbers[2] : defaultGst;
      if (trailingNumbers[2] > 40) problems.push('Last number > 40% GST — verify columns');
    } else {
      problems.push('Could not parse qty/rate — edit inline');
    }

    if (!namePart || !/[a-zA-Z\u0B80-\u0BFF]/.test(namePart)) {
      problems.push('Verify item name');
    }

    rows.push(
      createEmptyImporterRow({
        itemName: namePart || raw,
        qty,
        purchaseRate: rate,
        gstRate: gst,
        taxInclusive: defaultTaxInc,
        rawText: raw,
        ambiguous: !hasTrailingNums || problems.length > 0,
        ambiguousReason: problems.length > 0 ? problems.join(' · ') : undefined,
      }),
    );
  }

  return rows;
}

/**
 * Autocomplete filter strictly scoped to `businessId` (`With-GST` and `Without-GST` never mix).
 */
export function searchBusinessCatalogItems(
  products: ManagedProduct[],
  businessId: string,
  query: string,
  limit = 8,
): ManagedProduct[] {
  const scoped = products.filter(
    (p) => p.status === 'active' && (!p.businessId || p.businessId === businessId),
  );
  const q = query.trim().toLowerCase();
  if (!q) return scoped.slice(0, limit);

  return scoped
    .filter((p) => {
      const hay = `${p.name} ${p.shortName} ${p.shortcutCode} ${p.plu} ${p.sku} ${p.barcode}`.toLowerCase();
      return hay.includes(q);
    })
    .slice(0, limit);
}

/**
 * Reuses existing rack/bin master values from products and confirmed purchase bills,
 * strictly isolated to the active `businessId`.
 */
export function collectStoreRackOptions(
  products: ManagedProduct[],
  bills: PurchaseBill[],
  businessId: string,
): string[] {
  const seen = new Set<string>();
  const add = (val?: string) => {
    const clean = (val ?? '').trim();
    if (clean) seen.add(clean);
  };

  for (const p of products) {
    if (p.businessId && p.businessId !== businessId) continue;
    add(p.rackNumber);
    add(p.putAwayLocation);
  }
  for (const b of bills) {
    if (b.businessId && b.businessId !== businessId) continue;
    for (const l of b.lines) {
      add(l.rackNumber);
      add(l.putAwayLocation);
    }
  }

  return Array.from(seen).sort((a, b) => a.localeCompare(b));
}

function sameDraftIdentity(
  row: VendorImporterDraftRow,
  candidate: { productId?: string; itemName: string },
  businessCatalog: ManagedProduct[],
): boolean {
  if (candidate.productId && row.productId && row.productId === candidate.productId) {
    return true;
  }
  const candNorm = candidate.itemName.trim().toLowerCase();
  const rowNorm = row.itemName.trim().toLowerCase();
  if (candNorm && rowNorm && candNorm === rowNorm) {
    return true;
  }
  if (candidate.productId) {
    const linked = businessCatalog.find((p) => p.id === candidate.productId);
    if (
      linked &&
      (linked.name.trim().toLowerCase() === rowNorm ||
        linked.shortName.trim().toLowerCase() === rowNorm)
    ) {
      return true;
    }
  }
  return false;
}

export function applyCatalogSelectionOrMergeRow(params: {
  rows: VendorImporterDraftRow[];
  targetRowId?: string;
  product: ManagedProduct;
  businessId: string;
  qtyToAdd?: number;
  purchaseRateOverride?: number;
  gstRateOverride?: number;
  defaultTaxInclusive?: boolean;
  allowSplitOnRateDiff?: boolean;
}): MergeRowResult {
  const { rows, targetRowId, product, businessId, allowSplitOnRateDiff = false } = params;
  if (product.businessId && product.businessId !== businessId) {
    return {
      rows,
      merged: false,
      requiresRateSplitChoice: false,
      undoSnapshot: null,
    };
  }

  const targetRow = targetRowId ? rows.find((r) => r.id === targetRowId) : undefined;
  const candidateQty = Math.max(0.01, Number(params.qtyToAdd ?? targetRow?.qty ?? 1) || 1);
  const candidateRate = roundMoney(
    params.purchaseRateOverride ??
      (targetRow && targetRow.purchaseRate > 0 ? targetRow.purchaseRate : product.purchasePrice),
  );
  const candidateGst =
    params.gstRateOverride ??
    (targetRow && targetRow.gstRate > 0 ? targetRow.gstRate : product.taxRate);

  const duplicateRow = rows.find(
    (r) =>
      r.id !== targetRowId &&
      sameDraftIdentity(r, { productId: product.id, itemName: product.name }, [product]),
  );

  if (duplicateRow && !allowSplitOnRateDiff) {
    const rateDiffers = Math.abs(roundMoney(duplicateRow.purchaseRate) - candidateRate) > 0.009;
    const gstDiffers = Math.abs((duplicateRow.gstRate || 0) - (candidateGst || 0)) > 0.009;

    if (rateDiffers || gstDiffers) {
      const updatedTargetList = targetRowId
        ? rows.map((r) =>
            r.id === targetRowId
              ? {
                  ...r,
                  productId: product.id,
                  itemName: product.name,
                  unit: product.unit || r.unit,
                  hsnCode: product.hsnCode || r.hsnCode,
                  barcode: product.barcode || r.barcode,
                  rackNumber: r.rackNumber || product.rackNumber || '',
                  ambiguous: false,
                  ambiguousReason: undefined,
                }
              : r,
          )
        : [
            ...rows,
            createEmptyImporterRow({
              productId: product.id,
              itemName: product.name,
              qty: candidateQty,
              unit: product.unit || 'Nos',
              purchaseRate: candidateRate,
              gstRate: candidateGst,
              hsnCode: product.hsnCode || '',
              barcode: product.barcode || '',
              rackNumber: product.rackNumber || '',
            }),
          ];
      return {
        rows: updatedTargetList,
        merged: false,
        requiresRateSplitChoice: true,
        conflictingRowId: duplicateRow.id,
        undoSnapshot: null,
      };
    }

    const prevSnapshot = rows.map((r) => ({ ...r }));
    const nextRows = rows
      .filter((r) => r.id !== targetRowId)
      .map((r) =>
        r.id === duplicateRow.id
          ? {
              ...r,
              productId: product.id,
              itemName: product.name,
              qty: roundMoney(r.qty + candidateQty),
              unit: product.unit || r.unit,
              hsnCode: product.hsnCode || r.hsnCode,
              barcode: product.barcode || r.barcode,
              rackNumber: r.rackNumber || product.rackNumber || '',
              ambiguous: false,
              ambiguousReason: undefined,
              mergedFromCount: (r.mergedFromCount ?? 1) + 1,
            }
          : r,
      );

    return {
      rows: nextRows,
      merged: true,
      requiresRateSplitChoice: false,
      undoSnapshot: {
        prevRows: prevSnapshot,
        mergedRowId: duplicateRow.id,
        mergedItemName: product.name,
        addedQty: candidateQty,
      },
    };
  }

  if (targetRowId && targetRow) {
    const nextRows = rows.map((r) =>
      r.id === targetRowId
        ? {
            ...r,
            productId: product.id,
            itemName: product.name,
            qty: candidateQty,
            unit: product.unit || r.unit,
            purchaseRate: candidateRate,
            gstRate: candidateGst,
            taxInclusive:
              r.taxInclusive || Boolean(params.defaultTaxInclusive) || product.gstMode === 'inclusive',
            hsnCode: product.hsnCode || r.hsnCode,
            barcode: product.barcode || r.barcode,
            rackNumber: r.rackNumber || product.rackNumber || '',
            ambiguous: false,
            ambiguousReason: undefined,
          }
        : r,
    );
    return {
      rows: nextRows,
      merged: false,
      requiresRateSplitChoice: false,
      undoSnapshot: null,
    };
  }

  const newRow = createEmptyImporterRow({
    productId: product.id,
    itemName: product.name,
    qty: candidateQty,
    unit: product.unit || 'Nos',
    purchaseRate: candidateRate,
    gstRate: candidateGst,
    taxInclusive: Boolean(params.defaultTaxInclusive) || product.gstMode === 'inclusive',
    hsnCode: product.hsnCode || '',
    barcode: product.barcode || '',
    rackNumber: product.rackNumber || '',
  });
  return {
    rows: [...rows, newRow],
    merged: false,
    requiresRateSplitChoice: false,
    undoSnapshot: null,
  };
}

export function mergeConflictingRowIntoExisting(params: {
  rows: VendorImporterDraftRow[];
  sourceRowId: string;
  targetRowId: string;
}): { rows: VendorImporterDraftRow[]; undoSnapshot: VendorImporterMergeUndo | null } {
  const src = params.rows.find((r) => r.id === params.sourceRowId);
  const tgt = params.rows.find((r) => r.id === params.targetRowId);
  if (!src || !tgt || src.id === tgt.id) {
    return { rows: params.rows, undoSnapshot: null };
  }
  const prevSnapshot = params.rows.map((r) => ({ ...r }));
  const nextRows = params.rows
    .filter((r) => r.id !== src.id)
    .map((r) =>
      r.id === tgt.id
        ? {
            ...r,
            qty: roundMoney(r.qty + src.qty),
            mergedFromCount: (r.mergedFromCount ?? 1) + 1,
          }
        : r,
    );
  return {
    rows: nextRows,
    undoSnapshot: {
      prevRows: prevSnapshot,
      mergedRowId: tgt.id,
      mergedItemName: tgt.itemName,
      addedQty: src.qty,
    },
  };
}

export function applyRackCodeToRows(
  rows: VendorImporterDraftRow[],
  rackCode: string,
  onlyEmpty = false,
): VendorImporterDraftRow[] {
  const clean = rackCode.trim();
  return rows.map((r) => {
    if (onlyEmpty && r.rackNumber.trim()) return r;
    return { ...r, rackNumber: clean };
  });
}

export function applyTaxInclusiveModeToRows(
  rows: VendorImporterDraftRow[],
  taxInclusive: boolean,
): VendorImporterDraftRow[] {
  return rows.map((r) => ({ ...r, taxInclusive }));
}

export function buildPurchaseDraftInputFromImport(
  input: VendorBillImportInput,
): PurchaseBillDraftInput {
  const today = input.billDate || new Date().toISOString().slice(0, 10);
  const lines: PurchaseBillLine[] = input.rows.map((r) => {
    const rackClean = r.rackNumber.trim();
    return recalculatePurchaseLine({
      id: r.id || generateUuid(),
      productId: r.productId,
      isNewProduct: !r.productId,
      itemName: r.itemName.trim(),
      barcode: r.barcode.trim(),
      hsnCode: r.hsnCode.trim(),
      qty: r.qty,
      unit: r.unit.trim() || 'Nos',
      purchaseRate: r.purchaseRate,
      discountType: 'amount',
      discountValue: 0,
      gstRate: r.gstRate,
      taxInclusive: r.taxInclusive,
      taxableAmount: 0,
      gstAmount: 0,
      lineTotal: 0,
      setPricingNow: false,
      pendingSalePrice: !r.productId,
      pendingRack: !rackClean,
      pendingStockPutAway: false,
      rackNumber: rackClean,
      putAwayLocation: rackClean,
    });
  });

  const payMode: PurchasePaymentMode = input.paymentMode || 'Credit';
  const paidAmt = payMode === 'Credit' ? 0 : Math.max(0, roundMoney(input.paidAmount ?? 0));
  const idTag = input.importSubmissionKey
    ? `[import-key:${input.importSubmissionKey}]`
    : '';
  const combinedNotes = [input.notes?.trim() || '', idTag].filter(Boolean).join(' ');

  return {
    businessId: input.businessId,
    vendorId: input.vendorId,
    vendorName: input.vendorName,
    vendorPhone: input.vendorPhone,
    vendorGstin: input.vendorGstin,
    billNumber: input.billNumber.trim(),
    billDate: today,
    entryDate: today,
    dueDate: input.dueDate || today,
    notes: combinedNotes,
    attachmentName: input.attachmentName,
    source: 'Manual',
    pricingModeUsed: input.pricingModeUsed,
    lines,
    otherCharges: 0,
    enableRoundOff: true,
    payments:
      payMode === 'Credit' || paidAmt <= 0
        ? []
        : [
            {
              id: generateUuid(),
              mode: payMode,
              amount: paidAmt,
              referenceNo: input.billNumber.trim(),
              paidAt: today,
              notes: 'Recorded via Vendor Bill Importer',
            },
          ],
  };
}

export function saveVendorBillImportIdempotent(params: {
  input: VendorBillImportInput;
  items: ManagedProduct[];
  movements: StockMovement[];
  bills: PurchaseBill[];
  vendorLedger: VendorLedgerEntry[];
  actorName: string;
  allowNegativeStock?: boolean;
}): VendorBillImportResult {
  const { input } = params;
  const businessId = input.businessId.trim();
  const billNo = input.billNumber.trim();

  if (!businessId) {
    return {
      ok: false,
      error: 'Active business context is required.',
      items: params.items,
      movements: params.movements,
      bills: params.bills,
      vendorLedger: params.vendorLedger,
    };
  }
  if (!input.vendorId.trim()) {
    return {
      ok: false,
      error: 'Select a vendor before saving the bill.',
      items: params.items,
      movements: params.movements,
      bills: params.bills,
      vendorLedger: params.vendorLedger,
    };
  }
  if (!billNo) {
    return {
      ok: false,
      error: 'Vendor bill number is required.',
      items: params.items,
      movements: params.movements,
      bills: params.bills,
      vendorLedger: params.vendorLedger,
    };
  }
  if (input.rows.length === 0) {
    return {
      ok: false,
      error: 'Add or split at least one line item row before saving.',
      items: params.items,
      movements: params.movements,
      bills: params.bills,
      vendorLedger: params.vendorLedger,
    };
  }

  for (let i = 0; i < input.rows.length; i += 1) {
    const r = input.rows[i];
    if (!r.itemName.trim()) {
      return {
        ok: false,
        error: `Row ${i + 1}: Item name is required.`,
        items: params.items,
        movements: params.movements,
        bills: params.bills,
        vendorLedger: params.vendorLedger,
      };
    }
    if (!Number.isFinite(r.qty) || r.qty <= 0) {
      return {
        ok: false,
        error: `Row ${i + 1} (${r.itemName}): Quantity must be greater than zero.`,
        items: params.items,
        movements: params.movements,
        bills: params.bills,
        vendorLedger: params.vendorLedger,
      };
    }
    if (!Number.isFinite(r.purchaseRate) || r.purchaseRate < 0) {
      return {
        ok: false,
        error: `Row ${i + 1} (${r.itemName}): Rate cannot be negative.`,
        items: params.items,
        movements: params.movements,
        bills: params.bills,
        vendorLedger: params.vendorLedger,
      };
    }
  }

  const businessBills = params.bills.filter(
    (b) => !b.businessId || b.businessId === businessId,
  );

  if (input.importSubmissionKey) {
    const keyMarker = `[import-key:${input.importSubmissionKey}]`;
    const keyHit = businessBills.find(
      (b) => b.status !== 'Cancelled' && (b.notes || '').includes(keyMarker),
    );
    if (keyHit) {
      return {
        ok: true,
        duplicateBlocked: true,
        idempotentHit: true,
        existingBill: keyHit,
        bill: keyHit,
        items: params.items,
        movements: params.movements,
        bills: params.bills,
        vendorLedger: params.vendorLedger,
      };
    }
  }

  const dup = findDuplicateVendorBill(businessBills, input.vendorId, billNo);
  if (dup) {
    return {
      ok: false,
      duplicateBlocked: true,
      idempotentHit: true,
      existingBill: dup,
      error: `Duplicate bill blocked: "${billNo}" for ${dup.vendorName} already posted on ${dup.billDate}. Stock was not double-added.`,
      items: params.items,
      movements: params.movements,
      bills: params.bills,
      vendorLedger: params.vendorLedger,
    };
  }

  const draftInput = buildPurchaseDraftInputFromImport(input);
  const confirmed = confirmPurchaseBillAtomic({
    input: draftInput,
    items: params.items,
    movements: params.movements,
    bills: params.bills,
    vendorLedger: params.vendorLedger,
    actorName: params.actorName,
    allowNegativeStock: params.allowNegativeStock,
  });

  return {
    ok: true,
    bill: confirmed.bill,
    items: confirmed.items,
    movements: confirmed.movements,
    bills: confirmed.bills,
    vendorLedger: confirmed.vendorLedger,
  };
}

/**
 * Counts pages in a raw PDF byte buffer locally.
 */
export function countPdfPagesInBuffer(bytes: Uint8Array): number {
  try {
    const text = new TextDecoder('latin1').decode(bytes);
    const matches = text.match(/\/Type\s*\/Page\b(?!s)/g);
    if (matches && matches.length > 0) {
      return matches.length;
    }
    const countMatch = text.match(/\/Count\s+(\d+)/);
    if (countMatch) {
      const parsed = parseInt(countMatch[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Safe fallback
  }
  return 1;
}
