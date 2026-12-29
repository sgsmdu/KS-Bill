import {
  KotActiveBatch,
  KotBatchSuggestion,
  KotBusinessBucket,
  KotCookProfile,
  KotDishCategory,
  KotDishMaster,
  KotDisplayConfig,
  KotLocalStaffAccount,
  KotOrderType,
  KotSeatOrderItem,
  KotServantBillingStyle,
  KotStaffRole,
  KotTableSeatSession,
  KotTicket,
  KotTicketItem,
  KotWaitTimerBand,
  TablePlateColorConfig,
} from '../types/kot';
import { CartItem, CompletedBill, HeldBill, Product } from '../types/billing';
import { ManagedProduct, StockMovement } from '../types/inventory';
import { PlatformRole, StoreRecord } from '../types/platform';
import { isAddonCompleted } from '../data/platformSeed';
import { StorageLike } from '../services/platformStore';
import { loadKotBucket, DEFAULT_KOT_DISH_CATEGORIES } from '../services/kotStore';
import { deriveAddOnStatus } from './addOnLogic';
import { confirmInvoiceWithStockAtomic } from './itemRecipeLogic';
import { createSaltedPinHashRecord, verifyStaffPinSync } from './kotCrypto';
import { isLicenceUsableForNewBills, normalizeEmail } from './licenceLogic';
import { generateUuid } from './money';

const roundQty = (val: number): number =>
  Math.round((val + Number.EPSILON) * 1000) / 1000;

const CATEGORY_PRINT_ORDER: Record<KotDishCategory, number> = {
  Starters: 1,
  Main: 2,
  Side: 3,
  Gravy: 4,
  'Pre-Cooked': 5,
};

export interface CooktopSlotUsage {
  cooktopId: string;
  name: string;
  station: string;
  totalSlots: number;
  lockedSlots: number;
  freeSlots: number;
}

export interface CreateKotOrderLineInput {
  dishId: string;
  qty: number;
  note?: string;
  modifiers?: string[];
}

export interface CreateKotTicketInput {
  tableNumber: string;
  tableLabel?: string;
  seatNumber?: number;
  seatLabel?: string;
  plateColorName?: string;
  plateColorHex?: string;
  tokenNumber?: string;
  orderType?: KotOrderType;
  customerNotes?: string;
  createdBy: string;
  servantName?: string;
  paymentTag?: 'paid' | 'pay_later';
  stockDeductedOnKot?: boolean;
  lines: CreateKotOrderLineInput[];
}

export function syncCookCount(
  existingCooks: KotCookProfile[],
  numberOfCooks: number,
  displays: KotDisplayConfig[],
): KotCookProfile[] {
  const count = Math.max(1, Math.min(16, Math.floor(numberOfCooks)));
  const activeDisplayIds = displays.map((d) => d.id);
  const next: KotCookProfile[] = [];
  for (let i = 0; i < count; i++) {
    const prev = existingCooks[i];
    if (prev) {
      next.push({
        ...prev,
        active: true,
        assignedDisplayIds:
          prev.assignedDisplayIds.length > 0 ? prev.assignedDisplayIds : activeDisplayIds,
      });
    } else {
      next.push({
        id: `cook-${i + 1}`,
        name: `Cook ${i + 1}`,
        assignedDisplayIds: activeDisplayIds,
        active: true,
      });
    }
  }
  return next;
}

export function getCooktopSlotUsage(
  bucket: KotBusinessBucket,
  cooktopId: string,
): CooktopSlotUsage {
  const cooktop = bucket.cooktops.find((c) => c.id === cooktopId);
  const totalSlots = cooktop ? Math.max(1, cooktop.totalSlots) : 1;
  const lockedSlots = bucket.activeBatches
    .filter((b) => b.cooktopId === cooktopId && !b.doneAt)
    .reduce((sum, b) => sum + Math.max(0, b.lockedSlots), 0);
  const freeSlots = Math.max(0, totalSlots - lockedSlots);
  return {
    cooktopId,
    name: cooktop?.name ?? cooktopId,
    station: cooktop?.station ?? 'Main',
    totalSlots,
    lockedSlots,
    freeSlots,
  };
}

export function getAllCooktopUsages(bucket: KotBusinessBucket): CooktopSlotUsage[] {
  return bucket.cooktops.map((c) => getCooktopSlotUsage(bucket, c.id));
}

export function canDisplayAcceptDish(
  display: KotDisplayConfig,
  dish: Pick<KotDishMaster, 'id' | 'category'>,
): boolean {
  if (display.allowedDishIds.includes(dish.id)) return true;
  return display.allowedCategories.includes(dish.category);
}

export function resolveInitialDisplayForDish(
  displays: KotDisplayConfig[],
  dish: KotDishMaster,
): string {
  const exactStation = displays.find(
    (d) =>
      d.station.toLowerCase() === dish.station.toLowerCase() &&
      canDisplayAcceptDish(d, dish),
  );
  if (exactStation) return exactStation.id;
  const anyCompatible = displays.find((d) => canDisplayAcceptDish(d, dish));
  if (anyCompatible) return anyCompatible.id;
  return displays[0]?.id ?? 'disp-main';
}

export function assignBalancedCook(
  bucket: KotBusinessBucket,
  displayId: string,
  manualCookId?: string,
): KotCookProfile | null {
  const activeCooks = bucket.cooks
    .slice(0, Math.max(1, bucket.settings.numberOfCooks))
    .filter((c) => c.active);
  if (activeCooks.length === 0) return null;

  if (manualCookId) {
    const manual = activeCooks.find((c) => c.id === manualCookId);
    if (manual) return manual;
  }

  const eligible = activeCooks.filter(
    (c) => c.assignedDisplayIds.length === 0 || c.assignedDisplayIds.includes(displayId),
  );
  const pool = eligible.length > 0 ? eligible : activeCooks;

  if (!bucket.settings.autoBalanceCooks) {
    return pool[0];
  }

  const activeLoadByCook = new Map<string, number>();
  for (const cook of pool) activeLoadByCook.set(cook.id, 0);

  for (const batch of bucket.activeBatches) {
    if (!batch.doneAt && batch.cookId && activeLoadByCook.has(batch.cookId)) {
      activeLoadByCook.set(batch.cookId, (activeLoadByCook.get(batch.cookId) ?? 0) + 1);
    }
  }
  for (const ticket of bucket.tickets) {
    for (const item of ticket.items) {
      if (item.status === 'in_progress' && item.assignedCookId && activeLoadByCook.has(item.assignedCookId)) {
        activeLoadByCook.set(
          item.assignedCookId,
          (activeLoadByCook.get(item.assignedCookId) ?? 0) + 1,
        );
      }
    }
  }

  return [...pool].sort((a, b) => {
    const diff = (activeLoadByCook.get(a.id) ?? 0) - (activeLoadByCook.get(b.id) ?? 0);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  })[0];
}

export function createKotTicketFromOrder(
  bucket: KotBusinessBucket,
  input: CreateKotTicketInput,
  nowIso: string = new Date().toISOString(),
): KotBusinessBucket {
  const validLines = input.lines.filter((l) => Number.isFinite(l.qty) && l.qty > 0);
  if (validLines.length === 0) {
    throw new Error('Add at least one dish to create a KOT ticket.');
  }

  const tableTrimmed = input.tableNumber.trim() || 'T1';
  const configuredTable = bucket.tablePlates.find(
    (t) => t.tableNumber.toLowerCase() === tableTrimmed.toLowerCase(),
  );
  const plateColorName =
    (input.plateColorName || configuredTable?.plateColorName || 'White').trim();
  const plateColorHex =
    (input.plateColorHex || configuredTable?.plateColorHex || '#64748B').trim();
  const tokenNumber =
    (input.tokenNumber || configuredTable?.tokenNumber || tableTrimmed).trim();
  const tableLabel =
    (input.tableLabel || configuredTable?.tableLabel || `Table ${tableTrimmed}`).trim();
  const orderType: KotOrderType = input.orderType ?? 'dine_in';
  const stationPrinters = bucket.settings.stationPrinters ?? {};

  const nextSeq = bucket.kotSeq + 1;
  const ticketId = generateUuid();
  const kotNumber = `KOT-${String(nextSeq).padStart(3, '0')}`;

  const items: KotTicketItem[] = [];
  for (const line of validLines) {
    const dish = bucket.dishes.find((d) => d.id === line.dishId);
    if (!dish) continue;
    if (dish.soldOut) {
      throw new Error(`"${dish.name}" is Stopped / Sold Out and cannot be ordered right now.`);
    }
    const resolvedPrinter =
      dish.printerName ||
      stationPrinters[dish.category] ||
      stationPrinters[dish.station] ||
      bucket.settings.defaultKitchenPrinter ||
      'Main Kitchen Printer';
    items.push({
      id: generateUuid(),
      ticketId,
      dishId: dish.id,
      dishName: dish.name,
      shortCode: dish.shortCode,
      category: dish.category,
      qty: line.qty,
      doneQty: 0,
      station: dish.station,
      displayId: resolveInitialDisplayForDish(bucket.displays, dish),
      cooktopId: dish.cooktopId,
      cookTimeSec: dish.cookTimeSec,
      prepBufferSec: dish.prepBufferSec,
      batchUnitsPerSlot: Math.max(1, dish.batchUnitsPerSlot),
      status: 'pending',
      note: line.note?.trim() || undefined,
      modifiers: line.modifiers?.filter(Boolean),
      printerName: resolvedPrinter,
    });
  }

  if (items.length === 0) {
    throw new Error('No matching dish master found for KOT items.');
  }

  const ticket: KotTicket = {
    id: ticketId,
    businessId: bucket.businessId,
    kotNumber,
    orderType,
    tableNumber: configuredTable?.tableNumber ?? tableTrimmed,
    tableLabel,
    seatNumber: input.seatNumber,
    seatLabel: input.seatLabel,
    plateColorName,
    plateColorHex,
    tokenNumber,
    customerNotes: (input.customerNotes || '').trim(),
    createdAt: nowIso,
    createdBy: input.createdBy,
    servantName: input.servantName,
    paymentTag: input.paymentTag,
    stockDeductedOnKot: Boolean(input.stockDeductedOnKot),
    reprintCount: 0,
    items,
  };

  return {
    ...bucket,
    kotSeq: nextSeq,
    tickets: [...bucket.tickets, ticket],
    auditLogs: [
      {
        id: generateUuid(),
        timestamp: nowIso,
        actor: input.createdBy,
        action: 'kot_created',
        detail: `${kotNumber} created for ${tableLabel} (${plateColorName} plate) with ${items.length} line(s)`,
      },
      ...bucket.auditLogs.slice(0, 199),
    ],
  };
}

export function computeOrderPriority(
  ticketCreatedAtIso: string,
  cookTimeSec: number,
  prepBufferSec: number,
  maxWaitThresholdSec: number,
  nowMs: number,
): { ageSec: number; maxWaitTriggered: boolean; score: number } {
  const createdMs = Date.parse(ticketCreatedAtIso);
  const ageSec = Number.isFinite(createdMs) ? Math.max(0, Math.floor((nowMs - createdMs) / 1000)) : 0;
  const maxWaitTriggered = ageSec >= Math.max(30, maxWaitThresholdSec);
  const score =
    Math.round((ageSec * 2 + (maxWaitTriggered ? 5000 : 0) + (cookTimeSec + prepBufferSec) * 0.5) * 100) /
    100;
  return { ageSec, maxWaitTriggered, score };
}

interface PendingCandidate {
  ticket: KotTicket;
  item: KotTicketItem;
  remainingQty: number;
  ageSec: number;
  maxWaitTriggered: boolean;
  priorityScore: number;
  totalCookSec: number;
}

/**
 * Smart Scheduler & Cross-Table Batch Suggestions:
 * - Priority driven by order age, max-wait guard, cook times + prep buffer, and cooktop capacity.
 * - Combines same-dish / compatible pending orders across distinct tables up to `batch_units_per_slot`
 *   to pack cooktop slots efficiently.
 * - Splits oversized line quantities into Wave 1 (up to batch_units_per_slot) + "Next wave" hint
 *   so companion Starters / Sides can cook concurrently (e.g., 2 Dosa A + Starter C + Chapathi D, then next 2 Dosa A).
 */
export function buildSmartScheduleSuggestions(
  bucket: KotBusinessBucket,
  nowMs: number = Date.now(),
): KotBatchSuggestion[] {
  const waitingSet = new Set(bucket.waitingListItemIds ?? []);
  const skippedSet = new Set(bucket.skippedSuggestionIds ?? []);
  const candidates: PendingCandidate[] = [];
  for (const ticket of bucket.tickets) {
    if (ticket.voided) continue;
    for (const item of ticket.items) {
      const remainingQty = Math.max(0, item.qty - item.doneQty);
      if (item.status !== 'pending' || remainingQty <= 0) continue;
      if (waitingSet.has(item.id)) continue;
      const pri = computeOrderPriority(
        ticket.createdAt,
        item.cookTimeSec,
        item.prepBufferSec,
        bucket.settings.maxWaitThresholdSec,
        nowMs,
      );
      candidates.push({
        ticket,
        item,
        remainingQty,
        ageSec: pri.ageSec,
        maxWaitTriggered: pri.maxWaitTriggered,
        priorityScore: pri.score,
        totalCookSec: item.cookTimeSec + item.prepBufferSec,
      });
    }
  }

  candidates.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    if (b.totalCookSec !== a.totalCookSec) return b.totalCookSec - a.totalCookSec;
    return a.ticket.kotNumber.localeCompare(b.ticket.kotNumber);
  });

  const usedItemIds = new Set<string>();
  const suggestions: KotBatchSuggestion[] = [];
  const cooktopUsageCache = new Map<string, CooktopSlotUsage>();
  for (const ct of bucket.cooktops) {
    cooktopUsageCache.set(ct.id, getCooktopSlotUsage(bucket, ct.id));
  }

  // Group compatible pending candidates per cooktop + dish (cross-table slot packing)
  for (const lead of candidates) {
    if (usedItemIds.has(lead.item.id)) continue;

    const usage = cooktopUsageCache.get(lead.item.cooktopId) ?? {
      cooktopId: lead.item.cooktopId,
      name: lead.item.cooktopId,
      station: lead.item.station,
      totalSlots: 1,
      lockedSlots: 0,
      freeSlots: 1,
    };

    const capacityPerSlot = Math.max(1, lead.item.batchUnitsPerSlot);
    const entries: KotBatchSuggestion['entries'] = [];
    let batchRemainingRoom = capacityPerSlot;

    // 1. Add lead candidate chunk (up to batch_units_per_slot)
    const leadBatchQty = Math.min(lead.remainingQty, batchRemainingRoom);
    batchRemainingRoom -= leadBatchQty;
    usedItemIds.add(lead.item.id);
    entries.push({
      ticketId: lead.ticket.id,
      kotNumber: lead.ticket.kotNumber,
      ticketItemId: lead.item.id,
      dishId: lead.item.dishId,
      dishName: lead.item.dishName,
      tableNumber: lead.ticket.tableNumber,
      plateColorName: lead.ticket.plateColorName,
      plateColorHex: lead.ticket.plateColorHex,
      suggestedQty: leadBatchQty,
      remainingAfterBatch: Math.max(0, lead.remainingQty - leadBatchQty),
      orderAgeSec: lead.ageSec,
    });

    // 2. Cross-table pack: fill remaining capacity in the same cooktop slot with same dish from other tables
    if (batchRemainingRoom > 0) {
      for (const peer of candidates) {
        if (usedItemIds.has(peer.item.id)) continue;
        if (
          peer.item.cooktopId !== lead.item.cooktopId ||
          peer.item.dishId !== lead.item.dishId
        ) {
          continue;
        }
        const takeQty = Math.min(peer.remainingQty, batchRemainingRoom);
        if (takeQty <= 0) continue;
        batchRemainingRoom -= takeQty;
        usedItemIds.add(peer.item.id);
        entries.push({
          ticketId: peer.ticket.id,
          kotNumber: peer.ticket.kotNumber,
          ticketItemId: peer.item.id,
          dishId: peer.item.dishId,
          dishName: peer.item.dishName,
          tableNumber: peer.ticket.tableNumber,
          plateColorName: peer.ticket.plateColorName,
          plateColorHex: peer.ticket.plateColorHex,
          suggestedQty: takeQty,
          remainingAfterBatch: Math.max(0, peer.remainingQty - takeQty),
          orderAgeSec: peer.ageSec,
        });
        if (batchRemainingRoom <= 0) break;
      }
    }

    const distinctTables = new Set(entries.map((e) => e.tableNumber));
    const isCrossTable = distinctTables.size > 1;
    const slotsNeeded = 1;
    const canStartNow = usage.freeSlots >= slotsNeeded;

    const remainingTotal = entries.reduce((sum, e) => sum + e.remainingAfterBatch, 0);
    const totalBatchQty = entries.reduce((sum, e) => sum + e.suggestedQty, 0);
    const tableListText = Array.from(distinctTables).join(' + ');
    const maxWaitTriggered = entries.some((e) => e.orderAgeSec >= bucket.settings.maxWaitThresholdSec);
    const highestPriority = Math.max(
      ...entries.map((e) => {
        const match = candidates.find((c) => c.item.id === e.ticketItemId);
        return match?.priorityScore ?? lead.priorityScore;
      }),
    );

    const summaryLabel = isCrossTable
      ? `${totalBatchQty} × ${lead.item.dishName} (${tableListText} cross-table)`
      : `${totalBatchQty} × ${lead.item.dishName} (${lead.ticket.tableNumber})`;

    const nextWaveLabel =
      remainingTotal > 0 ? `Next wave: ${remainingTotal} × ${lead.item.dishName}` : undefined;

    const sugId = `sug-${lead.item.id}`;
    if (skippedSet.has(sugId)) continue;

    suggestions.push({
      id: sugId,
      cooktopId: lead.item.cooktopId,
      cooktopName: usage.name,
      displayId: lead.item.displayId,
      station: lead.item.station,
      slotsNeeded,
      canStartNow,
      reasonIfBlocked: canStartNow
        ? undefined
        : `${usage.name}: 0/${usage.totalSlots} slots free — press Done to release`,
      isCrossTable,
      maxWaitTriggered,
      priorityScore: highestPriority,
      estimatedTotalSec: lead.totalCookSec,
      summaryLabel,
      nextWaveLabel,
      entries,
    });
  }

  return suggestions;
}

export function startKotBatch(
  bucket: KotBusinessBucket,
  suggestion: KotBatchSuggestion,
  actorName: string,
  manualCookId?: string,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; error?: string; bucket: KotBusinessBucket; batch?: KotActiveBatch } {
  const usage = getCooktopSlotUsage(bucket, suggestion.cooktopId);
  if (usage.freeSlots < suggestion.slotsNeeded) {
    return {
      ok: false,
      error: `${usage.name} capacity full (${usage.lockedSlots}/${usage.totalSlots} slots locked). Complete active batches first.`,
      bucket,
    };
  }

  const assignedCook = assignBalancedCook(bucket, suggestion.displayId, manualCookId);
  const batchId = generateUuid();
  const entryMap = new Map(suggestion.entries.map((e) => [e.ticketItemId, e]));

  const nextTickets = bucket.tickets.map((t) => ({
    ...t,
    items: t.items.map((item) => {
      if (!entryMap.has(item.id)) return item;
      return {
        ...item,
        status: 'in_progress' as const,
        assignedCookId: assignedCook?.id,
        assignedCookName: assignedCook?.name,
        startedAt: nowIso,
      };
    }),
  }));

  const batch: KotActiveBatch = {
    id: batchId,
    businessId: bucket.businessId,
    cooktopId: suggestion.cooktopId,
    displayId: suggestion.displayId,
    cookId: assignedCook?.id,
    cookName: assignedCook?.name,
    lockedSlots: suggestion.slotsNeeded,
    startedAt: nowIso,
    label: suggestion.summaryLabel,
    items: suggestion.entries.map((e) => ({
      ticketId: e.ticketId,
      kotNumber: e.kotNumber,
      ticketItemId: e.ticketItemId,
      dishId: e.dishId,
      dishName: e.dishName,
      tableNumber: e.tableNumber,
      plateColorName: e.plateColorName,
      plateColorHex: e.plateColorHex,
      batchQty: e.suggestedQty,
    })),
  };

  return {
    ok: true,
    batch,
    bucket: {
      ...bucket,
      tickets: nextTickets,
      activeBatches: [batch, ...bucket.activeBatches],
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'batch_started',
          detail: `Started batch "${suggestion.summaryLabel}" locking ${suggestion.slotsNeeded} slot on ${usage.name} (${assignedCook?.name ?? 'Kitchen'})`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function completeKotBatch(
  bucket: KotBusinessBucket,
  batchId: string,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  const targetBatch = bucket.activeBatches.find((b) => b.id === batchId && !b.doneAt);
  if (!targetBatch) {
    return { ok: false, error: 'Active batch not found or already completed.', bucket };
  }

  const batchQtyByItem = new Map(targetBatch.items.map((i) => [i.ticketItemId, i.batchQty]));

  const nextTickets = bucket.tickets.map((t) => ({
    ...t,
    items: t.items.map((item) => {
      const finishedInBatch = batchQtyByItem.get(item.id);
      if (finishedInBatch === undefined) return item;
      const nextDoneQty = Math.min(item.qty, item.doneQty + finishedInBatch);
      const isFullyDone = nextDoneQty >= item.qty;
      return {
        ...item,
        doneQty: nextDoneQty,
        status: isFullyDone ? ('done' as const) : ('pending' as const),
        doneAt: isFullyDone ? nowIso : undefined,
      };
    }),
  }));

  const nextBatches = bucket.activeBatches.map((b) =>
    b.id === batchId ? { ...b, doneAt: nowIso } : b,
  );

  return {
    ok: true,
    bucket: {
      ...bucket,
      tickets: nextTickets,
      activeBatches: nextBatches,
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'batch_done',
          detail: `Completed batch "${targetBatch.label}" and released ${targetBatch.lockedSlots} slot(s)`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function startKotTicketItem(
  bucket: KotBusinessBucket,
  ticketId: string,
  ticketItemId: string,
  actorName: string,
  manualCookId?: string,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; error?: string; bucket: KotBusinessBucket; batch?: KotActiveBatch } {
  const ticket = bucket.tickets.find((t) => t.id === ticketId);
  const item = ticket?.items.find((i) => i.id === ticketItemId);
  if (!ticket || !item) {
    return { ok: false, error: 'KOT item not found.', bucket };
  }
  const remaining = Math.max(0, item.qty - item.doneQty);
  if (remaining <= 0) {
    return { ok: false, error: 'Item is already completed.', bucket };
  }
  const batchQty = Math.min(remaining, Math.max(1, item.batchUnitsPerSlot));
  const syntheticSuggestion: KotBatchSuggestion = {
    id: `manual-${item.id}`,
    cooktopId: item.cooktopId,
    cooktopName: bucket.cooktops.find((c) => c.id === item.cooktopId)?.name ?? item.cooktopId,
    displayId: item.displayId,
    station: item.station,
    slotsNeeded: 1,
    canStartNow: true,
    isCrossTable: false,
    maxWaitTriggered: false,
    priorityScore: 0,
    estimatedTotalSec: item.cookTimeSec + item.prepBufferSec,
    summaryLabel: `${batchQty} × ${item.dishName} (${ticket.tableNumber})`,
    entries: [
      {
        ticketId: ticket.id,
        kotNumber: ticket.kotNumber,
        ticketItemId: item.id,
        dishId: item.dishId,
        dishName: item.dishName,
        tableNumber: ticket.tableNumber,
        plateColorName: ticket.plateColorName,
        plateColorHex: ticket.plateColorHex,
        suggestedQty: batchQty,
        remainingAfterBatch: Math.max(0, remaining - batchQty),
        orderAgeSec: 0,
      },
    ],
  };

  return startKotBatch(bucket, syntheticSuggestion, actorName, manualCookId, nowIso);
}

export function completeKotTicketItem(
  bucket: KotBusinessBucket,
  ticketId: string,
  ticketItemId: string,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  const activeBatch = bucket.activeBatches.find(
    (b) => !b.doneAt && b.items.some((i) => i.ticketItemId === ticketItemId),
  );
  if (activeBatch) {
    return completeKotBatch(bucket, activeBatch.id, actorName, nowIso);
  }

  const ticket = bucket.tickets.find((t) => t.id === ticketId);
  const item = ticket?.items.find((i) => i.id === ticketItemId);
  if (!ticket || !item) {
    return { ok: false, error: 'KOT item not found.', bucket };
  }

  return {
    ok: true,
    bucket: {
      ...bucket,
      tickets: bucket.tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              items: t.items.map((i) =>
                i.id === ticketItemId
                  ? { ...i, doneQty: i.qty, status: 'done' as const, doneAt: nowIso }
                  : i,
              ),
            }
          : t,
      ),
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'item_done',
          detail: `Marked ${item.dishName} (${ticket.kotNumber}) Done`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

/**
 * "Take Order" pull between displays:
 * Permitted ONLY when target display's allowedDishes mapping includes the dish / category.
 * Incompatible pulls are blocked with an explicit warning and logged.
 */
export function pullKotItemToDisplay(
  bucket: KotBusinessBucket,
  ticketId: string,
  ticketItemId: string,
  targetDisplayId: string,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; blocked: boolean; warning?: string; bucket: KotBusinessBucket } {
  const ticket = bucket.tickets.find((t) => t.id === ticketId);
  const item = ticket?.items.find((i) => i.id === ticketItemId);
  const targetDisplay = bucket.displays.find((d) => d.id === targetDisplayId);
  const dish = item ? bucket.dishes.find((d) => d.id === item.dishId) : undefined;

  if (!ticket || !item || !targetDisplay) {
    return {
      ok: false,
      blocked: true,
      warning: 'Invalid KOT item or target display selected for Take Order.',
      bucket,
    };
  }

  if (item.displayId === targetDisplayId) {
    return { ok: true, blocked: false, bucket };
  }

  const dishCheck: Pick<KotDishMaster, 'id' | 'category'> = dish ?? {
    id: item.dishId,
    category: item.category,
  };

  if (!canDisplayAcceptDish(targetDisplay, dishCheck)) {
    const warning = `Take Order blocked: "${targetDisplay.name}" does not allow "${item.dishName}" (${item.category}). Allowed: ${targetDisplay.allowedCategories.join(', ')}.`;
    return {
      ok: false,
      blocked: true,
      warning,
      bucket: {
        ...bucket,
        auditLogs: [
          {
            id: generateUuid(),
            timestamp: nowIso,
            actor: actorName,
            action: 'take_order_blocked',
            detail: warning,
          },
          ...bucket.auditLogs.slice(0, 199),
        ],
      },
    };
  }

  const sourceDisplayId = item.displayId;
  const sourceDisplayName =
    bucket.displays.find((d) => d.id === sourceDisplayId)?.name ?? sourceDisplayId;

  return {
    ok: true,
    blocked: false,
    bucket: {
      ...bucket,
      tickets: bucket.tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              items: t.items.map((i) =>
                i.id === ticketItemId
                  ? {
                      ...i,
                      displayId: targetDisplay.id,
                      station: targetDisplay.station,
                      pulledFromDisplayId: sourceDisplayId,
                    }
                  : i,
              ),
            }
          : t,
      ),
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'take_order',
          detail: `Pulled ${item.dishName} (${ticket.kotNumber}) from ${sourceDisplayName} to ${targetDisplay.name}`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export interface ExpoPlateColorCheckResult {
  mismatch: boolean;
  expectedColor: string;
  expectedHex: string;
  actualColor: string;
  message?: string;
}

export function checkExpoPlateColorMismatch(
  ticket: KotTicket,
  presentedColorName: string,
): ExpoPlateColorCheckResult {
  const expected = ticket.plateColorName.trim();
  const actual = presentedColorName.trim();
  const mismatch = !actual || expected.toLowerCase() !== actual.toLowerCase();
  return {
    mismatch,
    expectedColor: expected,
    expectedHex: ticket.plateColorHex,
    actualColor: actual || '(none)',
    message: mismatch
      ? `Plate colour mismatch for ${ticket.tableLabel} (${ticket.kotNumber}): Expected ${expected} plate, got ${actual || 'Unspecified'}.`
      : undefined,
  };
}

export function verifyTicketExpo(
  bucket: KotBusinessBucket,
  ticketId: string,
  presentedColorName: string,
  actorName: string,
  allowOverride: boolean = false,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; mismatch: boolean; warning?: string; bucket: KotBusinessBucket } {
  const ticket = bucket.tickets.find((t) => t.id === ticketId);
  if (!ticket) {
    return { ok: false, mismatch: true, warning: 'Ticket not found.', bucket };
  }

  const check = checkExpoPlateColorMismatch(ticket, presentedColorName);
  if (check.mismatch && !allowOverride) {
    return {
      ok: false,
      mismatch: true,
      warning: check.message,
      bucket: {
        ...bucket,
        tickets: bucket.tickets.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                expoPlateCheckColor: presentedColorName,
                expoMismatchWarning: check.message,
              }
            : t,
        ),
        auditLogs: [
          {
            id: generateUuid(),
            timestamp: nowIso,
            actor: actorName,
            action: 'expo_mismatch',
            detail: check.message || 'Plate mismatch at expo',
          },
          ...bucket.auditLogs.slice(0, 199),
        ],
      },
    };
  }

  return {
    ok: true,
    mismatch: check.mismatch,
    warning: check.mismatch ? check.message : undefined,
    bucket: {
      ...bucket,
      tickets: bucket.tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              expoVerified: true,
              expoVerifiedAt: nowIso,
              expoPlateCheckColor: presentedColorName,
              expoMismatchWarning: check.mismatch ? check.message : undefined,
            }
          : t,
      ),
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'expo_verified',
          detail: check.mismatch
            ? `Expo verified with override on ${ticket.kotNumber} (${check.message})`
            : `Expo verified ${ticket.kotNumber} with matching ${ticket.plateColorName} plate`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export interface FormattedPaperKot {
  ticketId: string;
  kotNumber: string;
  tableNumber: string;
  tableLabel: string;
  plateColorName: string;
  customerNotes: string;
  sortedItems: KotTicketItem[];
  text: string;
}

export function formatSortedPaperKot(ticket: KotTicket): FormattedPaperKot {
  const sortedItems = [...ticket.items].sort((a, b) => {
    const stationCmp = a.station.localeCompare(b.station);
    if (stationCmp !== 0) return stationCmp;
    const catCmp =
      (CATEGORY_PRINT_ORDER[a.category] ?? 99) - (CATEGORY_PRINT_ORDER[b.category] ?? 99);
    if (catCmp !== 0) return catCmp;
    const cookA = a.cookTimeSec + a.prepBufferSec;
    const cookB = b.cookTimeSec + b.prepBufferSec;
    if (cookB !== cookA) return cookB - cookA;
    return a.dishName.localeCompare(b.dishName);
  });

  const divider = '--------------------------------';
  const orderTypeLabel = (ticket.orderType ?? 'dine_in').replace('_', '-').toUpperCase();
  const lines: string[] = [
    ticket.voided
      ? '   KITCHEN ORDER TICKET [VOID]   '
      : ticket.reprintCount && ticket.reprintCount > 0
        ? ` KITCHEN ORDER TICKET [REPRINT #${ticket.reprintCount}]`
        : '       KITCHEN ORDER TICKET       ',
    divider,
    `KOT: ${ticket.kotNumber} [${orderTypeLabel}]   TABLE: ${ticket.tableLabel}`,
    `PLATE COLOUR: ${ticket.plateColorName.toUpperCase()} | TOKEN: ${(ticket.tokenNumber || ticket.tableNumber).toUpperCase()}`,
    `TIME: ${ticket.createdAt.slice(0, 19).replace('T', ' ')}`,
  ];
  if (ticket.customerNotes) {
    lines.push(`NOTE: ${ticket.customerNotes}`);
  }
  lines.push(divider);

  let currentStation = '';
  for (const item of sortedItems) {
    if (item.station !== currentStation) {
      currentStation = item.station;
      lines.push(`[${currentStation.toUpperCase()} STATION]`);
    }
    const secTotal = item.cookTimeSec + item.prepBufferSec;
    const cancelledTag = item.status === 'cancelled' ? ' [CANCELLED]' : '';
    lines.push(
      ` ${String(item.qty).padStart(2, ' ')}x ${item.dishName} (${item.category}, ~${Math.round((secTotal / 60) * 10) / 10}m)${cancelledTag}`,
    );
    if (item.modifiers && item.modifiers.length > 0) {
      lines.push(`     + ${item.modifiers.join(', ')}`);
    }
    if (item.note) {
      lines.push(`     * ${item.note}`);
    }
  }
  lines.push(divider);

  return {
    ticketId: ticket.id,
    kotNumber: ticket.kotNumber,
    tableNumber: ticket.tableNumber,
    tableLabel: ticket.tableLabel,
    plateColorName: ticket.plateColorName,
    customerNotes: ticket.customerNotes,
    sortedItems,
    text: lines.join('\n'),
  };
}

// =========================================================================
// UNLIMITED LOCAL SUB-ACCOUNTS (TABLE SERVANTS & KITCHEN MASTERS)
// =========================================================================

export interface CreateKotStaffInput {
  name: string;
  username?: string;
  pinOrPassword: string;
  role: KotStaffRole;
  linkedShopEmail?: string;
  servantBillingStyle?: KotServantBillingStyle;
  assignedStation?: string;
  assignedDisplayIds?: string[];
}

export function normalizeStaffUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '');
}

/**
 * Creates a local Table Servant or Kitchen Master account strictly scoped to `bucket.businessId`.
 * Unlimited per business (not restricted by main store Seat/User licence limits).
 */
export function createKotLocalStaffAccount(
  bucket: KotBusinessBucket,
  input: CreateKotStaffInput,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; error?: string; account?: KotLocalStaffAccount; bucket: KotBusinessBucket } {
  const name = input.name.trim();
  const pin = input.pinOrPassword.trim();
  if (!name) {
    return { ok: false, error: 'Staff name is required.', bucket };
  }
  if (!pin || pin.length < 3) {
    return { ok: false, error: 'Password / PIN must be at least 3 characters.', bucket };
  }
  const rolePrefix =
    input.role === 'table_servant'
      ? 'servant'
      : input.role === 'store_keeper'
        ? 'keeper'
        : 'master';
  const baseHandle =
    normalizeStaffUsername(input.username || name) ||
    `${rolePrefix}${bucket.staffAccounts.length + 1}`;

  let candidate = baseHandle;
  let suffix = 2;
  const existingUsernames = new Set(
    (bucket.staffAccounts ?? []).map((a) => normalizeStaffUsername(a.username)),
  );
  while (existingUsernames.has(candidate)) {
    candidate = `${baseHandle}${suffix}`;
    suffix += 1;
  }

  const assignedDisplayIds =
    input.assignedDisplayIds && input.assignedDisplayIds.length > 0
      ? input.assignedDisplayIds
      : bucket.displays.map((d) => d.id);

  const { pinSalt, pinHash } = createSaltedPinHashRecord(pin);

  const linkedShopEmail = input.linkedShopEmail
    ? normalizeEmail(input.linkedShopEmail)
    : undefined;

  const account: KotLocalStaffAccount = {
    id: generateUuid(),
    businessId: bucket.businessId,
    linkedShopEmail,
    name,
    username: candidate,
    pinSalt,
    pinHash,
    role: input.role,
    servantBillingStyle: input.servantBillingStyle ?? 'touch',
    assignedStation:
      input.role === 'kitchen_master'
        ? input.assignedStation?.trim() ||
          bucket.displays.find((d) => assignedDisplayIds.includes(d.id))?.station ||
          'Main'
        : undefined,
    assignedDisplayIds,
    active: true,
    createdAt: nowIso,
  };

  const roleHuman =
    input.role === 'table_servant'
      ? 'Table Servant'
      : input.role === 'store_keeper'
        ? 'Store Keeper'
        : 'Kitchen Master';

  return {
    ok: true,
    account,
    bucket: {
      ...bucket,
      staffAccounts: [...(bucket.staffAccounts ?? []), account],
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'staff_created',
          detail: `Created ${roleHuman} "${name}" (@${candidate})${linkedShopEmail ? ` linked to ${linkedShopEmail}` : ''}`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function updateKotLocalStaffAccount(
  bucket: KotBusinessBucket,
  accountId: string,
  patch: Partial<
    Pick<
      KotLocalStaffAccount,
      | 'name'
      | 'pinOrPassword'
      | 'role'
      | 'linkedShopEmail'
      | 'servantBillingStyle'
      | 'assignedStation'
      | 'assignedDisplayIds'
      | 'active'
    >
  >,
): KotBusinessBucket {
  return {
    ...bucket,
    staffAccounts: (bucket.staffAccounts ?? []).map((acc) => {
      if (acc.id !== accountId) return acc;
      let pinSalt = acc.pinSalt;
      let pinHash = acc.pinHash;
      if (patch.pinOrPassword && patch.pinOrPassword.trim().length >= 3) {
        const hashed = createSaltedPinHashRecord(patch.pinOrPassword.trim());
        pinSalt = hashed.pinSalt;
        pinHash = hashed.pinHash;
      }
      const next: KotLocalStaffAccount = {
        ...acc,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() || acc.name : acc.name,
        pinSalt,
        pinHash,
      };
      delete next.pinOrPassword;
      return next;
    }),
  };
}

export function deleteKotLocalStaffAccount(
  bucket: KotBusinessBucket,
  accountId: string,
): KotBusinessBucket {
  return {
    ...bucket,
    staffAccounts: (bucket.staffAccounts ?? []).filter((acc) => acc.id !== accountId),
  };
}

export function isKotStoreLoginAllowed(
  store: StoreRecord,
  referenceDate: Date | string = new Date(),
): { allowed: boolean; reason?: string } {
  if (!isAddonCompleted('kot_scheduler') || !store.enabledAddons.includes('kot_scheduler')) {
    return { allowed: false, reason: 'Restaurant KOT add-on is not enabled for this store.' };
  }
  if (!isLicenceUsableForNewBills(store.licence, referenceDate)) {
    return {
      allowed: false,
      reason: 'Store licence is expired or suspended. Renew licence to use KOT terminals.',
    };
  }
  const addonRec = (store.addOns ?? []).find((a) => a.addOnId === 'kot_scheduler');
  if (addonRec && deriveAddOnStatus(addonRec.endDate, referenceDate) === 'Expired') {
    return {
      allowed: false,
      reason: 'Restaurant KOT add-on has expired. Renew add-on in Company Console.',
    };
  }
  return { allowed: true };
}

export interface KotLocalAuthResult {
  ok: boolean;
  error?: string;
  blockedReason?: 'licence_expired' | 'invalid_credentials' | 'addon_disabled';
  storeId?: string;
  businessId?: string;
  account?: KotLocalStaffAccount;
}

export function authenticateKotLocalStaff(params: {
  stores: StoreRecord[];
  identifier: string;
  pinOrPassword: string;
  storage?: StorageLike;
  bucketsByBusinessId?: Record<string, KotBusinessBucket>;
  preferredBusinessId?: string;
  preferredStoreId?: string;
  shopEmail?: string;
  referenceDate?: Date | string;
}): KotLocalAuthResult {
  const idClean = params.identifier.trim().toLowerCase();
  const pinClean = params.pinOrPassword.trim();
  if (!idClean || !pinClean) {
    return {
      ok: false,
      blockedReason: 'invalid_credentials',
      error: 'Enter staff Name/ID and Password/PIN.',
    };
  }

  const refDate = params.referenceDate ?? new Date();
  const shopEmailNorm = params.shopEmail ? normalizeEmail(params.shopEmail) : '';

  const candidateStores = params.stores.filter((store) => {
    if (params.preferredStoreId && store.id !== params.preferredStoreId) return false;
    if (shopEmailNorm) {
      const ownerMatches = normalizeEmail(store.ownerEmail) === shopEmailNorm;
      const userMatches = store.users.some(
        (u) => u.active && normalizeEmail(u.email) === shopEmailNorm,
      );
      const kotMailMatches = store.businessUnits.some((u) => {
        const b =
          params.bucketsByBusinessId?.[u.businessId] ??
          loadKotBucket(u.businessId, params.storage);
        return (
          (b.settings.kotCommonEmail &&
            normalizeEmail(b.settings.kotCommonEmail) === shopEmailNorm) ||
          (b.settings.kitchenMailEmail &&
            normalizeEmail(b.settings.kitchenMailEmail) === shopEmailNorm)
        );
      });
      if (!ownerMatches && !userMatches && !kotMailMatches) return false;
    }
    return true;
  });

  // Sort preferredStore/business first for deterministic non-colliding lookup
  for (const store of candidateStores) {
    const units = params.preferredBusinessId
      ? store.businessUnits.filter((u) => u.businessId === params.preferredBusinessId)
      : store.businessUnits;
    if (units.length === 0) continue;

    const licenceCheck = isKotStoreLoginAllowed(store, refDate);

    for (const unit of units) {
      const bucket =
        params.bucketsByBusinessId?.[unit.businessId] ??
        loadKotBucket(unit.businessId, params.storage);
      const kotCommonNorm = bucket.settings.kotCommonEmail
        ? normalizeEmail(bucket.settings.kotCommonEmail)
        : '';
      const kitchenMailNorm = bucket.settings.kitchenMailEmail
        ? normalizeEmail(bucket.settings.kitchenMailEmail)
        : '';
      const isKotCommonLogin = Boolean(shopEmailNorm && kotCommonNorm === shopEmailNorm);
      const isKitchenMailLogin = Boolean(shopEmailNorm && kitchenMailNorm === shopEmailNorm);

      const match = (bucket.staffAccounts ?? []).find((acc) => {
        if (!acc.active || acc.businessId !== unit.businessId) return false;
        if (shopEmailNorm) {
          if (isKotCommonLogin && !isKitchenMailLogin && acc.role !== 'table_servant') {
            return false;
          }
          if (isKitchenMailLogin && !isKotCommonLogin && acc.role === 'table_servant') {
            return false;
          }
          const explicitMatch =
            acc.linkedShopEmail && normalizeEmail(acc.linkedShopEmail) === shopEmailNorm;
          const groupMatch =
            (isKotCommonLogin && acc.role === 'table_servant') ||
            (isKitchenMailLogin &&
              (acc.role === 'kitchen_master' || acc.role === 'store_keeper'));
          if (acc.linkedShopEmail && !explicitMatch && !groupMatch) {
            return false;
          }
        }
        return (
          (acc.username.toLowerCase() === idClean ||
            acc.name.trim().toLowerCase() === idClean) &&
          verifyStaffPinSync(pinClean, acc)
        );
      });
      if (match) {
        if (!licenceCheck.allowed) {
          return {
            ok: false,
            blockedReason: 'licence_expired',
            storeId: store.id,
            businessId: unit.businessId,
            error: licenceCheck.reason || 'Store licence expired or inactive.',
          };
        }
        return {
          ok: true,
          storeId: store.id,
          businessId: unit.businessId,
          account: match,
        };
      }
    }
  }

  return {
    ok: false,
    blockedReason: 'invalid_credentials',
    error: 'Invalid Name/Username or Password/PIN (or Restaurant KOT is disabled for store).',
  };
}

// =========================================================================
// PER-TABLE SEAT SLOTS (1..N), OPEN/REORDER & CLOSE TO CASHIER HOLD LINE
// =========================================================================

export interface TableSeatSlotDescriptor {
  seatKey: string;
  tableNumber: string;
  tableLabel: string;
  seatNumber: number;
  seatLabel: string;
  plateColorName: string;
  plateColorHex: string;
}

export function getSeatKey(tableNumber: string, seatNumber: number): string {
  return `${tableNumber.trim().toUpperCase()}::${Math.max(1, Math.floor(seatNumber))}`;
}

export function getTableSeatSlots(
  table: TablePlateColorConfig,
): TableSeatSlotDescriptor[] {
  const count = Math.max(1, Math.min(20, Math.floor(table.seatCount ?? 4)));
  const slots: TableSeatSlotDescriptor[] = [];
  for (let s = 1; s <= count; s++) {
    slots.push({
      seatKey: getSeatKey(table.tableNumber, s),
      tableNumber: table.tableNumber,
      tableLabel: table.tableLabel,
      seatNumber: s,
      seatLabel: `${table.tableNumber}-${s}`,
      plateColorName: table.plateColorName,
      plateColorHex: table.plateColorHex,
    });
  }
  return slots;
}

export function getEffectiveDishesWithRates(
  bucket: KotBusinessBucket,
  catalogProducts: Product[] = [],
): KotDishMaster[] {
  return bucket.dishes.map((dish) => {
    const matchedProd = catalogProducts.find(
      (p) =>
        (dish.productId && p.id === dish.productId) ||
        p.shortcutCode.toLowerCase() === dish.shortCode.toLowerCase() ||
        p.name.toLowerCase() === dish.name.toLowerCase() ||
        p.shortName.toLowerCase() === dish.name.toLowerCase(),
    );
    return {
      ...dish,
      productId: dish.productId ?? matchedProd?.id,
      rate: dish.rate ?? matchedProd?.price ?? 60,
      taxRate: dish.taxRate ?? matchedProd?.taxRate ?? 5,
      soldOut: Boolean(dish.soldOut || matchedProd?.kotSoldOut),
    };
  });
}

export function openTableSeat(
  bucket: KotBusinessBucket,
  tableNumber: string,
  seatNumber: number,
  actorName: string,
  nowIso: string = new Date().toISOString(),
  orderType: KotOrderType = 'dine_in',
): { ok: boolean; error?: string; bucket: KotBusinessBucket; session?: KotTableSeatSession } {
  const tableCfg = bucket.tablePlates.find(
    (t) => t.tableNumber.toLowerCase() === tableNumber.trim().toLowerCase(),
  );
  if (!tableCfg) {
    return { ok: false, error: `Table ${tableNumber} not found.`, bucket };
  }
  const seatCount = Math.max(1, Math.min(20, tableCfg.seatCount ?? 4));
  if (seatNumber < 1 || seatNumber > seatCount) {
    return { ok: false, error: `Seat ${seatNumber} exceeds ${tableCfg.tableLabel} capacity (${seatCount}).`, bucket };
  }

  const key = getSeatKey(tableCfg.tableNumber, seatNumber);
  const existing = (bucket.seatSessions ?? []).find((s) => s.seatKey === key);
  if (existing && existing.status === 'open') {
    return { ok: true, bucket, session: existing };
  }

  const seatLabel = `${tableCfg.tableNumber}-${seatNumber}`;
  const session: KotTableSeatSession = {
    seatKey: key,
    tableNumber: tableCfg.tableNumber,
    tableLabel: tableCfg.tableLabel,
    seatNumber,
    seatLabel,
    plateColorName: tableCfg.plateColorName,
    plateColorHex: tableCfg.plateColorHex,
    tokenNumber: tableCfg.tokenNumber ?? tableCfg.tableNumber,
    orderType,
    status: 'open',
    openedAt: nowIso,
    openedBy: actorName,
    orders: existing?.orders ?? [],
  };

  const nextSessions = [
    ...(bucket.seatSessions ?? []).filter((s) => s.seatKey !== key),
    session,
  ];

  return {
    ok: true,
    session,
    bucket: {
      ...bucket,
      seatSessions: nextSessions,
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'seat_opened',
          detail: `Opened seat ${seatLabel} (${tableCfg.plateColorName} plate)`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function sendSeatOrderToKitchen(
  bucket: KotBusinessBucket,
  params: {
    tableNumber: string;
    seatNumber: number;
    lines: CreateKotOrderLineInput[];
    orderType?: KotOrderType;
    customerNotes?: string;
    actorName: string;
    servantName?: string;
    catalogProducts?: Product[];
    nowIso?: string;
  },
): {
  ok: boolean;
  error?: string;
  bucket: KotBusinessBucket;
  ticket?: KotTicket;
  seatSession?: KotTableSeatSession;
} {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const openedRes = openTableSeat(
    bucket,
    params.tableNumber,
    params.seatNumber,
    params.actorName,
    nowIso,
    params.orderType ?? 'dine_in',
  );
  if (!openedRes.ok || !openedRes.session) {
    return { ok: false, error: openedRes.error, bucket };
  }

  let nextBucket = openedRes.bucket;
  const seat = openedRes.session;
  const stockDeductedOnKot = Boolean(bucket.settings.deductStockOnKot);

  const nextSeqBefore = nextBucket.kotSeq;
  try {
    nextBucket = createKotTicketFromOrder(
      nextBucket,
      {
        tableNumber: seat.tableNumber,
        tableLabel: `${seat.tableLabel} (${seat.seatLabel})`,
        seatNumber: seat.seatNumber,
        seatLabel: seat.seatLabel,
        plateColorName: seat.plateColorName,
        plateColorHex: seat.plateColorHex,
        tokenNumber: seat.tokenNumber,
        orderType: params.orderType ?? seat.orderType ?? 'dine_in',
        customerNotes: params.customerNotes,
        createdBy: params.actorName,
        servantName: params.servantName ?? params.actorName,
        stockDeductedOnKot,
        lines: params.lines,
      },
      nowIso,
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to send KOT to kitchen.',
      bucket,
    };
  }

  const createdTicket = nextBucket.tickets.find(
    (_, idx) => idx === nextBucket.tickets.length - 1 && nextBucket.kotSeq > nextSeqBefore,
  )!;

  const enrichedDishes = getEffectiveDishesWithRates(nextBucket, params.catalogProducts ?? []);
  const updatedOrders: KotSeatOrderItem[] = [...seat.orders];

  for (const line of params.lines) {
    if (!Number.isFinite(line.qty) || line.qty <= 0) continue;
    const dish = enrichedDishes.find((d) => d.id === line.dishId);
    if (!dish) continue;
    const rate = dish.rate ?? 60;
    const taxRate = dish.taxRate ?? 5;
    const noteClean = line.note?.trim() || undefined;
    const modsKey = (line.modifiers ?? []).join('|');

    const existingIdx = updatedOrders.findIndex(
      (o) =>
        o.dishId === dish.id &&
        o.rate === rate &&
        (o.note ?? '') === (noteClean ?? '') &&
        (o.modifiers ?? []).join('|') === modsKey,
    );
    if (existingIdx >= 0) {
      const prev = updatedOrders[existingIdx];
      updatedOrders[existingIdx] = {
        ...prev,
        qty: prev.qty + line.qty,
        kotNumbers: Array.from(new Set([...prev.kotNumbers, createdTicket.kotNumber])),
        stockDeductedOnKot: prev.stockDeductedOnKot || stockDeductedOnKot,
      };
    } else {
      updatedOrders.push({
        dishId: dish.id,
        productId: dish.productId,
        name: dish.name,
        shortCode: dish.shortCode,
        qty: line.qty,
        rate,
        taxRate,
        note: noteClean,
        modifiers: line.modifiers?.filter(Boolean),
        kotNumbers: [createdTicket.kotNumber],
        stockDeductedOnKot,
      });
    }
  }

  const nextSeatSession: KotTableSeatSession = {
    ...seat,
    orderType: params.orderType ?? seat.orderType ?? 'dine_in',
    status: 'open',
    orders: updatedOrders,
  };

  nextBucket = {
    ...nextBucket,
    seatSessions: nextBucket.seatSessions.map((s) =>
      s.seatKey === seat.seatKey ? nextSeatSession : s,
    ),
  };

  return {
    ok: true,
    bucket: nextBucket,
    ticket: createdTicket,
    seatSession: nextSeatSession,
  };
}

export function buildHeldBillFromSeatOrders(params: {
  businessId: string;
  seatSession: KotTableSeatSession;
  customerNotes?: string;
  taxEnabled?: boolean;
  roundOffEnabled?: boolean;
  nowLabel?: string;
}): HeldBill {
  const items: CartItem[] = params.seatSession.orders.map((ord) => ({
    productId: ord.productId || ord.dishId,
    plu: ord.shortCode,
    shortcutCode: ord.shortCode,
    sku: ord.shortCode,
    barcode: '',
    name: ord.name,
    shortName: ord.name,
    categoryId: 'kitchen',
    qty: ord.qty,
    rate: ord.rate,
    unit: 'plate',
    taxRate: ord.taxRate,
    discountPercent: 0,
  }));

  const kotList = Array.from(
    new Set(params.seatSession.orders.flatMap((o) => o.kotNumbers)),
  ).join(', ');

  const stockDeductedOnKot = params.seatSession.orders.some((o) => Boolean(o.stockDeductedOnKot));

  return {
    id: generateUuid(),
    businessId: params.businessId,
    label: `${params.seatSession.seatLabel} · ${params.seatSession.plateColorName} Plate`,
    createdAt:
      params.nowLabel ??
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    customer: {
      id: `kot-seat-${params.seatSession.seatKey}`,
      businessId: params.businessId,
      name: `${params.seatSession.tableLabel} · Seat ${params.seatSession.seatLabel}`,
      phone: '',
      type: 'Retail',
    },
    items,
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: params.taxEnabled ?? true,
    roundOffEnabled: params.roundOffEnabled ?? true,
    stockDeductedOnKot,
    note: [
      `Table Seat: ${params.seatSession.seatLabel} (${params.seatSession.plateColorName} plate)`,
      params.seatSession.tokenNumber ? `Token: ${params.seatSession.tokenNumber}` : '',
      kotList ? `KOTs: ${kotList}` : '',
      params.customerNotes ? `Note: ${params.customerNotes}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  };
}

/**
 * Closes a SINGLE table seat (preserving all sibling open seats on the same table!)
 * and generates a Cashier Hold Line HeldBill containing all accumulated orders/reorders.
 */
export function closeTableSeatToCashierHold(
  bucket: KotBusinessBucket,
  params: {
    tableNumber: string;
    seatNumber: number;
    actorName: string;
    taxEnabled?: boolean;
    roundOffEnabled?: boolean;
    nowIso?: string;
  },
): {
  ok: boolean;
  error?: string;
  bucket: KotBusinessBucket;
  heldBill?: HeldBill;
  closedSeatLabel?: string;
} {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const key = getSeatKey(params.tableNumber, params.seatNumber);
  const session = (bucket.seatSessions ?? []).find((s) => s.seatKey === key);

  if (!session || session.status !== 'open' || session.orders.length === 0) {
    return {
      ok: false,
      error: `Seat ${params.tableNumber}-${params.seatNumber} has no open orders to send to Cashier Hold Line.`,
      bucket,
    };
  }

  const heldBill = buildHeldBillFromSeatOrders({
    businessId: bucket.businessId,
    seatSession: session,
    taxEnabled: params.taxEnabled,
    roundOffEnabled: params.roundOffEnabled,
  });

  const nextSessions = (bucket.seatSessions ?? []).filter((s) => s.seatKey !== key);

  return {
    ok: true,
    heldBill,
    closedSeatLabel: session.seatLabel,
    bucket: {
      ...bucket,
      seatSessions: nextSessions,
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: params.actorName,
          action: 'seat_closed_to_cashier',
          detail: `Closed ${session.seatLabel} (${session.plateColorName} plate) -> sent ${session.orders.length} line(s) to Cashier Hold Line`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

// =========================================================================
// KITCHEN MASTER DISPLAY INTERCHANGE & NUMBER SHORTCUTS (1, 2, 3 + ENTER)
// =========================================================================

export interface KitchenMasterDisplayLayout {
  mode: 'single' | 'dual_interchange';
  mainDisplay: KotDisplayConfig;
  secondaryDisplay: KotDisplayConfig | null;
}

export function resolveKitchenMasterDisplaySetup(
  bucket: KotBusinessBucket,
  activeDisplayIds: string[],
  primaryDisplayId?: string,
  secondaryDisplayId?: string,
): KitchenMasterDisplayLayout {
  const activeDisplays =
    activeDisplayIds.length > 0
      ? bucket.displays.filter((d) => activeDisplayIds.includes(d.id))
      : bucket.displays;
  const pool = activeDisplays.length > 0 ? activeDisplays : bucket.displays;
  const interchangeEnabled = bucket.settings.enableDisplayInterchange !== false;

  const main =
    pool.find((d) => d.id === (primaryDisplayId || bucket.settings.primaryDisplayId)) ??
    pool[0];

  if (!interchangeEnabled || pool.length < 2) {
    return {
      mode: 'single',
      mainDisplay: main,
      secondaryDisplay: null,
    };
  }

  const secondary =
    pool.find(
      (d) =>
        d.id === (secondaryDisplayId || bucket.settings.secondaryDisplayId) &&
        d.id !== main.id,
    ) ?? pool.find((d) => d.id !== main.id) ?? null;

  return {
    mode: secondary ? 'dual_interchange' : 'single',
    mainDisplay: main,
    secondaryDisplay: secondary,
  };
}

export interface NumberedKitchenQueueItem {
  shortcutNumber: number | null; // 1, 2, 3... on pending items
  ticket: KotTicket;
  item: KotTicketItem;
}

export function buildNumberedKitchenQueue(
  bucket: KotBusinessBucket,
  displayId: string,
): NumberedKitchenQueueItem[] {
  const rows: NumberedKitchenQueueItem[] = [];
  let nextShortcut = 1;

  for (const ticket of bucket.tickets) {
    for (const item of ticket.items) {
      if (item.displayId !== displayId) continue;
      if (item.status === 'done' || item.status === 'cancelled') continue;
      if (item.status === 'pending') {
        rows.push({ shortcutNumber: nextShortcut, ticket, item });
        nextShortcut += 1;
      } else {
        rows.push({ shortcutNumber: null, ticket, item });
      }
    }
  }
  return rows;
}

export function triggerShortcutStartByNumber(
  bucket: KotBusinessBucket,
  displayId: string,
  shortcutNumber: number,
  actorName: string,
  manualCookId?: string,
  nowIso: string = new Date().toISOString(),
): {
  ok: boolean;
  error?: string;
  matchedItem?: NumberedKitchenQueueItem;
  bucket: KotBusinessBucket;
} {
  const queue = buildNumberedKitchenQueue(bucket, displayId);
  const target = queue.find((r) => r.shortcutNumber === shortcutNumber);
  if (!target) {
    return {
      ok: false,
      error: `No pending item with shortcut #${shortcutNumber} on this display.`,
      bucket,
    };
  }
  const started = startKotTicketItem(
    bucket,
    target.ticket.id,
    target.item.id,
    actorName,
    manualCookId,
    nowIso,
  );
  return {
    ok: started.ok,
    error: started.error,
    matchedItem: target,
    bucket: started.bucket,
  };
}

// =========================================================================
// ADVISORY SCHEDULER OVERRIDES (SKIP, OVERRIDE, LATER WAITING LIST)
// =========================================================================

export function skipSchedulerSuggestion(
  bucket: KotBusinessBucket,
  suggestionId: string,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): KotBusinessBucket {
  const skipped = Array.from(new Set([...(bucket.skippedSuggestionIds ?? []), suggestionId]));
  return {
    ...bucket,
    skippedSuggestionIds: skipped,
    auditLogs: [
      {
        id: generateUuid(),
        timestamp: nowIso,
        actor: actorName,
        action: 'scheduler_skipped',
        detail: `Skipped advisory suggestion ${suggestionId}`,
      },
      ...bucket.auditLogs.slice(0, 199),
    ],
  };
}

export function overrideSchedulerSuggestion(
  bucket: KotBusinessBucket,
  suggestion: KotBatchSuggestion,
  actorName: string,
  manualCookId?: string,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; error?: string; bucket: KotBusinessBucket; batch?: KotActiveBatch } {
  // Remove from skipped/waiting-list overrides and force batch start cleanly if slots or override permitted
  const itemIds = new Set(suggestion.entries.map((e) => e.ticketItemId));
  const cleanedBucket: KotBusinessBucket = {
    ...bucket,
    skippedSuggestionIds: (bucket.skippedSuggestionIds ?? []).filter((id) => id !== suggestion.id),
    waitingListItemIds: (bucket.waitingListItemIds ?? []).filter((id) => !itemIds.has(id)),
  };

  // Bypass priority advisory: if slots available, start via standard startKotBatch; otherwise assign emergency slot with overridden flag
  const usage = getCooktopSlotUsage(cleanedBucket, suggestion.cooktopId);
  if (usage.freeSlots >= suggestion.slotsNeeded) {
    const res = startKotBatch(cleanedBucket, suggestion, actorName, manualCookId, nowIso);
    if (!res.ok) return res;
    return {
      ...res,
      bucket: {
        ...res.bucket,
        activeBatches: res.bucket.activeBatches.map((b) =>
          b.id === res.batch?.id ? { ...b, overridden: true } : b,
        ),
        auditLogs: [
          {
            id: generateUuid(),
            timestamp: nowIso,
            actor: actorName,
            action: 'scheduler_override',
            detail: `Scheduler override started "${suggestion.summaryLabel}"`,
          },
          ...res.bucket.auditLogs.slice(0, 199),
        ],
      },
    };
  }

  // Force override start even when burners are busy (marked overridden: true)
  const assignedCook = assignBalancedCook(cleanedBucket, suggestion.displayId, manualCookId);
  const entryMap = new Map(suggestion.entries.map((e) => [e.ticketItemId, e]));
  const batch: KotActiveBatch = {
    id: generateUuid(),
    businessId: cleanedBucket.businessId,
    cooktopId: suggestion.cooktopId,
    displayId: suggestion.displayId,
    cookId: assignedCook?.id,
    cookName: assignedCook?.name,
    lockedSlots: suggestion.slotsNeeded,
    startedAt: nowIso,
    label: suggestion.summaryLabel,
    overridden: true,
    items: suggestion.entries.map((e) => ({
      ticketId: e.ticketId,
      kotNumber: e.kotNumber,
      ticketItemId: e.ticketItemId,
      dishId: e.dishId,
      dishName: e.dishName,
      tableNumber: e.tableNumber,
      plateColorName: e.plateColorName,
      plateColorHex: e.plateColorHex,
      batchQty: e.suggestedQty,
    })),
  };

  return {
    ok: true,
    batch,
    bucket: {
      ...cleanedBucket,
      tickets: cleanedBucket.tickets.map((t) => ({
        ...t,
        items: t.items.map((item) =>
          entryMap.has(item.id)
            ? {
                ...item,
                status: 'in_progress' as const,
                assignedCookId: assignedCook?.id,
                assignedCookName: assignedCook?.name,
                startedAt: nowIso,
              }
            : item,
        ),
      })),
      activeBatches: [batch, ...cleanedBucket.activeBatches],
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'scheduler_override',
          detail: `Force-overrode busy cooktop for "${suggestion.summaryLabel}"`,
        },
        ...cleanedBucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function moveKotItemToWaitingList(
  bucket: KotBusinessBucket,
  ticketItemId: string,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): KotBusinessBucket {
  const waitingList = Array.from(new Set([...(bucket.waitingListItemIds ?? []), ticketItemId]));
  return {
    ...bucket,
    waitingListItemIds: waitingList,
    auditLogs: [
      {
        id: generateUuid(),
        timestamp: nowIso,
        actor: actorName,
        action: 'waiting_list_moved',
        detail: `Moved item ${ticketItemId} to Later Waiting List`,
      },
      ...bucket.auditLogs.slice(0, 199),
    ],
  };
}

export function restoreKotItemFromWaitingList(
  bucket: KotBusinessBucket,
  ticketItemId: string,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): KotBusinessBucket {
  return {
    ...bucket,
    waitingListItemIds: (bucket.waitingListItemIds ?? []).filter((id) => id !== ticketItemId),
    skippedSuggestionIds: (bucket.skippedSuggestionIds ?? []).filter(
      (id) => id !== `sug-${ticketItemId}`,
    ),
    auditLogs: [
      {
        id: generateUuid(),
        timestamp: nowIso,
        actor: actorName,
        action: 'waiting_list_restored',
        detail: `Restored item ${ticketItemId} from Later Waiting List`,
      },
      ...bucket.auditLogs.slice(0, 199),
    ],
  };
}

// =========================================================================
// MENU COOK-TIME ONBOARDING & VALIDATION + DEDUCT STOCK ON KOT TOGGLE
// =========================================================================

const VALID_KOT_CATEGORIES: readonly KotDishCategory[] = [
  'Starters',
  'Main',
  'Side',
  'Gravy',
  'Pre-Cooked',
];

export interface ValidatedDishInput {
  productId?: string;
  name: string;
  shortCode?: string;
  category?: string;
  cookTimeSec?: number;
  prepBufferSec?: number;
  station?: string;
  cooktopId?: string;
  batchUnitsPerSlot?: number;
  rate?: number;
  taxRate?: number;
  printerName?: string;
  rawMaterialIds?: string[];
}

export interface DishValidationOptions {
  allowedCategories?: string[];
  requireRawMaterialForMenuItems?: boolean;
}

export function createValidatedDishMaster(
  input: ValidatedDishInput,
  options?: DishValidationOptions,
): { ok: boolean; error?: string; dish?: KotDishMaster } {
  const name = (input.name || '').trim();
  if (!name) {
    return { ok: false, error: 'Dish name is required.' };
  }
  const allowedCats =
    options?.allowedCategories && options.allowedCategories.length > 0
      ? options.allowedCategories
      : DEFAULT_KOT_DISH_CATEGORIES;

  if (!input.category || !allowedCats.includes(input.category)) {
    return {
      ok: false,
      error: `Dish category (${allowedCats.join(', ')}) is required.`,
    };
  }
  const cookTimeSec = Number(input.cookTimeSec);
  if (!Number.isFinite(cookTimeSec) || cookTimeSec <= 0) {
    return {
      ok: false,
      error: 'Cook time (cook_time_sec > 0) is required for every new menu item.',
    };
  }
  const cleanRawMaterials = (input.rawMaterialIds ?? [])
    .map((id) => id.trim())
    .filter(Boolean);
  if (options?.requireRawMaterialForMenuItems && cleanRawMaterials.length === 0) {
    return {
      ok: false,
      error: 'Select at least one raw material (Raw Material requirement is ON).',
    };
  }

  const shortCode = (input.shortCode || name.slice(0, 6)).trim().toUpperCase();
  const cat = input.category as KotDishCategory;
  const station = (
    input.station || (cat === 'Starters' ? 'Starters' : cat === 'Side' ? 'Side' : 'Main')
  ).trim();
  return {
    ok: true,
    dish: {
      id: generateUuid(),
      productId: input.productId,
      name,
      shortCode,
      category: cat,
      rate: Math.max(0, Number(input.rate ?? 60) || 60),
      taxRate: Math.max(0, Number(input.taxRate ?? 5) || 5),
      cookTimeSec: Math.round(cookTimeSec),
      prepBufferSec: Math.max(0, Number(input.prepBufferSec ?? 15) || 15),
      station,
      cooktopId:
        input.cooktopId ||
        (cat === 'Starters' ? 'cooktop-starter' : cat === 'Side' ? 'cooktop-side' : 'cooktop-tawa'),
      batchUnitsPerSlot: Math.max(1, Number(input.batchUnitsPerSlot ?? 2) || 2),
      printerName: input.printerName,
      rawMaterialIds: cleanRawMaterials,
    },
  };
}

export function findUnconfiguredMenuDishes(
  bucket: KotBusinessBucket,
  catalogProducts: Product[] = [],
): Product[] {
  const allowedCats =
    bucket.dishCategories && bucket.dishCategories.length > 0
      ? bucket.dishCategories
      : VALID_KOT_CATEGORIES;
  return catalogProducts.filter((prod) => {
    if (prod.sellable === false) return false;
    if ((prod as ManagedProduct).notKotMenuItem === true) return false;
    const configured = bucket.dishes.find(
      (d) =>
        (d.productId && d.productId === prod.id) ||
        d.shortCode.toLowerCase() === prod.shortcutCode.toLowerCase() ||
        d.name.toLowerCase() === prod.name.toLowerCase(),
    );
    if (!configured) return true;
    return !allowedCats.includes(configured.category) || configured.cookTimeSec <= 0;
  });
}

/**
 * Synchronizes a ManagedProduct's "Is Menu Item?" flag + KOT Category + Cook Time
 * with `bucket.dishes` cleanly without requiring raw materials/recipes.
 */
export function upsertKotDishFromProduct(
  bucket: KotBusinessBucket,
  product: ManagedProduct,
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  const allowedCats =
    bucket.dishCategories && bucket.dishCategories.length > 0
      ? bucket.dishCategories
      : DEFAULT_KOT_DISH_CATEGORIES;

  if (!product.isMenuItem) {
    const filtered = bucket.dishes.filter(
      (d) => d.productId !== product.id,
    );
    return {
      ok: true,
      bucket:
        filtered.length === bucket.dishes.length
          ? bucket
          : { ...bucket, dishes: filtered },
    };
  }

  const category = (product.kotCategory || '').trim();
  const cookTimeSec = Number(product.kotCookTimeSec);
  if (!category || !allowedCats.includes(category)) {
    return {
      ok: false,
      error: `Menu item "${product.shortName || product.name}" requires a valid Cooking Category (${allowedCats.join(', ')}).`,
      bucket,
    };
  }
  if (!Number.isFinite(cookTimeSec) || cookTimeSec <= 0) {
    return {
      ok: false,
      error: `Menu item "${product.shortName || product.name}" requires Cook Time (cook_time_sec > 0).`,
      bucket,
    };
  }

  const existingIdx = bucket.dishes.findIndex(
    (d) =>
      d.productId === product.id ||
      d.shortCode.toLowerCase() === product.shortcutCode.toLowerCase(),
  );

  const station =
    category === 'Starters' ? 'Starters' : category === 'Side' ? 'Side' : 'Main';
  const cooktopId =
    category === 'Starters'
      ? 'cooktop-starter'
      : category === 'Side'
        ? 'cooktop-side'
        : 'cooktop-tawa';

  if (existingIdx >= 0) {
    const existing = bucket.dishes[existingIdx];
    const updatedDish: KotDishMaster = {
      ...existing,
      productId: product.id,
      name: product.shortName || product.name,
      shortCode: product.shortcutCode || existing.shortCode,
      category,
      cookTimeSec: Math.round(cookTimeSec),
      rate: product.price,
      taxRate: product.taxRate,
      station,
      cooktopId,
    };
    return {
      ok: true,
      bucket: {
        ...bucket,
        dishes: bucket.dishes.map((d, i) => (i === existingIdx ? updatedDish : d)),
      },
    };
  }

  const created = createValidatedDishMaster(
    {
      productId: product.id,
      name: product.shortName || product.name,
      shortCode: product.shortcutCode,
      category,
      cookTimeSec: Math.round(cookTimeSec),
      rate: product.price,
      taxRate: product.taxRate,
      station,
      cooktopId,
    },
    {
      allowedCategories: allowedCats,
      requireRawMaterialForMenuItems: false,
    },
  );
  if (!created.ok || !created.dish) {
    return { ok: false, error: created.error, bucket };
  }

  return {
    ok: true,
    bucket: {
      ...bucket,
      dishes: [...bucket.dishes, created.dish],
    },
  };
}

/**
 * Applies stock deduction for KOT lines ONLY when `bucket.settings.deductStockOnKot === true`
 * (default OFF — when OFF, final bill save handles stock deduction untouched).
 */
export function deductStockForKotLines(params: {
  bucket: KotBusinessBucket;
  ticket: KotTicket;
  items: ManagedProduct[];
  movements: StockMovement[];
  actorName: string;
}): {
  deducted: boolean;
  items: ManagedProduct[];
  movements: StockMovement[];
} {
  if (!params.bucket.settings.deductStockOnKot) {
    return {
      deducted: false,
      items: params.items,
      movements: params.movements,
    };
  }

  // Idempotent guard: never deduct twice for the same KOT ticket or voided ticket
  if (
    params.ticket.voided ||
    params.movements.some(
      (m) =>
        !m.isReversed &&
        (m.invoiceId === params.ticket.id || m.reference === params.ticket.kotNumber),
    )
  ) {
    return {
      deducted: false,
      items: params.items,
      movements: params.movements,
    };
  }

  const cartLines: CartItem[] = [];
  for (const kotItem of params.ticket.items) {
    if (kotItem.status === 'cancelled' || kotItem.qty <= 0) continue;
    const dish = params.bucket.dishes.find((d) => d.id === kotItem.dishId);
    const matchedProd = params.items.find(
      (p) =>
        (dish?.productId && p.id === dish.productId) ||
        p.shortcutCode.toLowerCase() === kotItem.shortCode.toLowerCase() ||
        p.name.toLowerCase() === kotItem.dishName.toLowerCase(),
    );
    if (!matchedProd) continue;
    cartLines.push({
      productId: matchedProd.id,
      plu: matchedProd.plu,
      shortcutCode: matchedProd.shortcutCode,
      sku: matchedProd.sku,
      barcode: matchedProd.barcode,
      name: matchedProd.name,
      shortName: matchedProd.shortName,
      categoryId: matchedProd.categoryId,
      qty: kotItem.qty,
      rate: matchedProd.price,
      unit: matchedProd.unit,
      taxRate: matchedProd.taxRate,
      discountPercent: 0,
    });
  }

  if (cartLines.length === 0) {
    return { deducted: false, items: params.items, movements: params.movements };
  }

  const syntheticBill: CompletedBill = {
    id: params.ticket.id,
    businessId: params.bucket.businessId,
    invoiceNumber: params.ticket.kotNumber,
    createdAt: params.ticket.createdAt,
    customer: {
      id: `kot-${params.ticket.tableNumber}`,
      name: params.ticket.tableLabel,
      phone: '',
      type: 'Retail',
    },
    items: cartLines,
    summary: {
      itemCount: cartLines.length,
      totalQty: cartLines.reduce((s, c) => s + c.qty, 0),
      subtotal: 0,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: 0,
      taxTotal: 0,
      rawGrandTotal: 0,
      roundOff: 0,
      grandTotal: 0,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: false,
    paymentMethod: 'Cash',
    amountTendered: 0,
    changeDue: 0,
    note: `KOT stock deduction (${params.ticket.kotNumber})`,
    modeUsed: 'touch',
    status: 'Confirmed',
  };

  const res = confirmInvoiceWithStockAtomic({
    businessId: params.bucket.businessId,
    bill: syntheticBill,
    items: params.items,
    movements: params.movements,
    featureFlags: {
      presetType: 'restaurant',
      enableRawMaterials: true,
      enableRecipes: true,
      enablePortionVariants: true,
      enableServices: false,
      allowNegativeStock: true,
      outOfStockBehavior: 'warn',
      stockDeductionTrigger: 'bill_save',
      defaultRecipeMarginType: 'percent',
      defaultRecipeMarginValue: 30,
      ocrProvider: 'tesseract',
      purchasePricingMode: 'margin',
      voiceGeminiFallbackEnabled: false,
    },
    actorName: params.actorName,
  });

  return {
    deducted: true,
    items: res.items,
    movements: res.movements,
  };
}

// =========================================================================
// HOTEL-GRADE KOT FEATURES: WAIT TIMER, VOID, TRANSFER, MERGE, SPLIT, PRINT
// =========================================================================

export interface KotWaitTimerState {
  elapsedSec: number;
  elapsedMinutes: number;
  band: KotWaitTimerBand; // green: 0-5m, amber: 5-10m, red: 10m+
  label: string;
}

export function getKotWaitTimerState(
  createdAtIso?: string,
  nowMs: number = Date.now(),
): KotWaitTimerState {
  if (!createdAtIso) {
    return { elapsedSec: 0, elapsedMinutes: 0, band: 'green', label: '0m' };
  }
  const parsedMs = Date.parse(createdAtIso);
  const elapsedSec = Number.isFinite(parsedMs)
    ? Math.max(0, Math.floor((nowMs - parsedMs) / 1000))
    : 0;
  const elapsedMinutes = Math.floor(elapsedSec / 60);
  const remSec = elapsedSec % 60;
  const band: KotWaitTimerBand =
    elapsedSec < 300 ? 'green' : elapsedSec < 600 ? 'amber' : 'red';
  return {
    elapsedSec,
    elapsedMinutes,
    band,
    label: elapsedMinutes > 0 ? `${elapsedMinutes}m ${remSec}s` : `${remSec}s`,
  };
}

const VOID_ALLOWED_ROLES: readonly string[] = ['super_admin', 'admin', 'kitchen_master'];

/**
 * Cancels / voids a whole KOT ticket or a single KOT item after sending,
 * requires reason & permitted role, releases active cooktop batch slots, and writes audit log.
 */
export function voidKotTicketOrItem(
  bucket: KotBusinessBucket,
  params: {
    ticketId: string;
    itemId?: string;
    reason: string;
    actorRole: PlatformRole | KotStaffRole;
    actorName: string;
    nowIso?: string;
  },
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  const cleanReason = (params.reason || '').trim();
  if (!VOID_ALLOWED_ROLES.includes(params.actorRole)) {
    return {
      ok: false,
      error: `Role "${params.actorRole}" is not permitted to void KOTs after sending.`,
      bucket,
    };
  }
  if (!cleanReason) {
    return { ok: false, error: 'Void reason is required.', bucket };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const targetTicket = bucket.tickets.find((t) => t.id === params.ticketId);
  if (!targetTicket) {
    return { ok: false, error: 'KOT ticket not found.', bucket };
  }

  const voidedItemIds = new Set<string>();
  const nextTickets = bucket.tickets.map((t) => {
    if (t.id !== params.ticketId) return t;
    const wholeTicket = !params.itemId;
    const nextItems = t.items.map((item) => {
      if (wholeTicket || item.id === params.itemId) {
        if (item.status !== 'cancelled') voidedItemIds.add(item.id);
        return {
          ...item,
          status: 'cancelled' as const,
          voidReason: cleanReason,
          voidedBy: params.actorName,
          voidedAt: nowIso,
        };
      }
      return item;
    });
    const allCancelled = nextItems.every((i) => i.status === 'cancelled');
    return {
      ...t,
      voided: wholeTicket || allCancelled,
      voidReason: wholeTicket || allCancelled ? cleanReason : t.voidReason,
      voidedBy: wholeTicket || allCancelled ? params.actorName : t.voidedBy,
      voidedAt: wholeTicket || allCancelled ? nowIso : t.voidedAt,
      items: nextItems,
    };
  });

  // Release any active batch locks containing voided items
  const nextBatches = bucket.activeBatches.map((b) => {
    if (b.doneAt) return b;
    const remainingBatchItems = b.items.filter((i) => !voidedItemIds.has(i.ticketItemId));
    if (remainingBatchItems.length === 0) {
      return { ...b, doneAt: nowIso };
    }
    return { ...b, items: remainingBatchItems };
  });

  // Deduct voided items from seat session accumulated orders if present
  const targetItemsList = targetTicket.items.filter((i) => voidedItemIds.has(i.id));
  const nextSessions = (bucket.seatSessions ?? []).map((sess) => {
    if (
      sess.tableNumber !== targetTicket.tableNumber ||
      (targetTicket.seatNumber !== undefined && sess.seatNumber !== targetTicket.seatNumber)
    ) {
      return sess;
    }
    const reducedOrders = sess.orders
      .map((ord) => {
        if (!ord.kotNumbers.includes(targetTicket.kotNumber)) return ord;
        const voidQty = targetItemsList
          .filter((vi) => vi.dishId === ord.dishId)
          .reduce((s, vi) => s + vi.qty, 0);
        if (voidQty <= 0) return ord;
        return { ...ord, qty: Math.max(0, ord.qty - voidQty) };
      })
      .filter((ord) => ord.qty > 0);
    return { ...sess, orders: reducedOrders };
  });

  return {
    ok: true,
    bucket: {
      ...bucket,
      tickets: nextTickets,
      activeBatches: nextBatches,
      seatSessions: nextSessions,
      waitingListItemIds: (bucket.waitingListItemIds ?? []).filter((id) => !voidedItemIds.has(id)),
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: params.actorName,
          action: 'kot_voided',
          detail: params.itemId
            ? `Voided item in ${targetTicket.kotNumber}: ${cleanReason}`
            : `Voided entire ${targetTicket.kotNumber} (${targetTicket.tableLabel}): ${cleanReason}`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function transferSeatOrders(
  bucket: KotBusinessBucket,
  params: {
    fromTable: string;
    fromSeat: number;
    toTable: string;
    toSeat: number;
    actorName: string;
    nowIso?: string;
  },
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const fromKey = getSeatKey(params.fromTable, params.fromSeat);
  const toKey = getSeatKey(params.toTable, params.toSeat);
  if (fromKey === toKey) {
    return { ok: false, error: 'Source and destination seats are identical.', bucket };
  }

  const fromSess = (bucket.seatSessions ?? []).find((s) => s.seatKey === fromKey);
  if (!fromSess || fromSess.status !== 'open') {
    return { ok: false, error: `Source seat ${params.fromTable}-${params.fromSeat} is not open.`, bucket };
  }
  const destOpened = openTableSeat(bucket, params.toTable, params.toSeat, params.actorName, nowIso);
  if (!destOpened.ok || !destOpened.session) {
    return { ok: false, error: destOpened.error, bucket };
  }

  const targetCfg = bucket.tablePlates.find(
    (t) => t.tableNumber.toLowerCase() === params.toTable.trim().toLowerCase(),
  )!;
  const targetSess = destOpened.session;
  const mergedOrders: KotSeatOrderItem[] = [...targetSess.orders];
  for (const ord of fromSess.orders) {
    const idx = mergedOrders.findIndex(
      (m) => m.dishId === ord.dishId && m.rate === ord.rate && (m.note ?? '') === (ord.note ?? ''),
    );
    if (idx >= 0) {
      mergedOrders[idx] = {
        ...mergedOrders[idx],
        qty: mergedOrders[idx].qty + ord.qty,
        kotNumbers: Array.from(new Set([...mergedOrders[idx].kotNumbers, ...ord.kotNumbers])),
      };
    } else {
      mergedOrders.push(ord);
    }
  }

  const nextSessions = (destOpened.bucket.seatSessions ?? [])
    .filter((s) => s.seatKey !== fromKey)
    .map((s) => (s.seatKey === toKey ? { ...s, status: 'open' as const, orders: mergedOrders } : s));

  const nextTickets = destOpened.bucket.tickets.map((t) =>
    t.tableNumber === fromSess.tableNumber && t.seatNumber === fromSess.seatNumber
      ? {
          ...t,
          tableNumber: targetCfg.tableNumber,
          seatNumber: params.toSeat,
          seatLabel: `${targetCfg.tableNumber}-${params.toSeat}`,
          tableLabel: `${targetCfg.tableLabel} (${targetCfg.tableNumber}-${params.toSeat})`,
          plateColorName: targetCfg.plateColorName,
          plateColorHex: targetCfg.plateColorHex,
          tokenNumber: targetCfg.tokenNumber ?? targetCfg.tableNumber,
        }
      : t,
  );

  return {
    ok: true,
    bucket: {
      ...destOpened.bucket,
      seatSessions: nextSessions,
      tickets: nextTickets,
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: params.actorName,
          action: 'seat_transferred',
          detail: `Transferred ${fromSess.seatLabel} -> ${targetSess.seatLabel} (${targetCfg.plateColorName} plate)`,
        },
        ...destOpened.bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function mergeSeatOrders(
  bucket: KotBusinessBucket,
  params: {
    sources: { tableNumber: string; seatNumber: number }[];
    toTable: string;
    toSeat: number;
    actorName: string;
    nowIso?: string;
  },
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  let working = bucket;
  for (const src of params.sources) {
    if (
      src.tableNumber.toUpperCase() === params.toTable.toUpperCase() &&
      src.seatNumber === params.toSeat
    ) {
      continue;
    }
    const res = transferSeatOrders(working, {
      fromTable: src.tableNumber,
      fromSeat: src.seatNumber,
      toTable: params.toTable,
      toSeat: params.toSeat,
      actorName: params.actorName,
      nowIso: params.nowIso,
    });
    if (res.ok) working = res.bucket;
  }
  return { ok: true, bucket: working };
}

export function closeTableAllSeatsToCashierHold(
  bucket: KotBusinessBucket,
  params: {
    tableNumber: string;
    splitMode: 'per_seat' | 'combined_table';
    actorName: string;
    taxEnabled?: boolean;
    roundOffEnabled?: boolean;
    nowIso?: string;
  },
): { ok: boolean; error?: string; bucket: KotBusinessBucket; heldBills: HeldBill[] } {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const matchingSeats = (bucket.seatSessions ?? []).filter(
    (s) =>
      s.tableNumber.toLowerCase() === params.tableNumber.trim().toLowerCase() &&
      s.status === 'open' &&
      s.orders.length > 0,
  );
  if (matchingSeats.length === 0) {
    return {
      ok: false,
      error: `No open orders on ${params.tableNumber} to send to Cashier Hold Line.`,
      bucket,
      heldBills: [],
    };
  }

  if (params.splitMode === 'per_seat') {
    let working = bucket;
    const heldBills: HeldBill[] = [];
    for (const s of matchingSeats) {
      const res = closeTableSeatToCashierHold(working, {
        tableNumber: s.tableNumber,
        seatNumber: s.seatNumber,
        actorName: params.actorName,
        taxEnabled: params.taxEnabled,
        roundOffEnabled: params.roundOffEnabled,
        nowIso,
      });
      if (res.ok && res.heldBill) {
        working = res.bucket;
        heldBills.push(res.heldBill);
      }
    }
    return { ok: true, bucket: working, heldBills };
  }

  // Combined table bill
  const mergedOrders: KotSeatOrderItem[] = [];
  for (const sess of matchingSeats) {
    for (const ord of sess.orders) {
      const idx = mergedOrders.findIndex(
        (m) => m.dishId === ord.dishId && m.rate === ord.rate && (m.note ?? '') === (ord.note ?? ''),
      );
      if (idx >= 0) {
        mergedOrders[idx] = {
          ...mergedOrders[idx],
          qty: mergedOrders[idx].qty + ord.qty,
          kotNumbers: Array.from(new Set([...mergedOrders[idx].kotNumbers, ...ord.kotNumbers])),
        };
      } else {
        mergedOrders.push({ ...ord });
      }
    }
  }
  const combinedSession: KotTableSeatSession = {
    ...matchingSeats[0],
    seatLabel: `${matchingSeats[0].tableNumber}-ALL`,
    orders: mergedOrders,
  };
  const heldBill = buildHeldBillFromSeatOrders({
    businessId: bucket.businessId,
    seatSession: combinedSession,
    taxEnabled: params.taxEnabled,
    roundOffEnabled: params.roundOffEnabled,
  });
  const closedKeys = new Set(matchingSeats.map((s) => s.seatKey));
  return {
    ok: true,
    heldBills: [heldBill],
    bucket: {
      ...bucket,
      seatSessions: (bucket.seatSessions ?? []).filter((s) => !closedKeys.has(s.seatKey)),
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: params.actorName,
          action: 'seat_closed_to_cashier',
          detail: `Closed combined table ${matchingSeats[0].tableLabel} (${matchingSeats.length} seats) -> Cashier Hold Line`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function toggleSeatBillRequest(
  bucket: KotBusinessBucket,
  params: {
    tableNumber: string;
    seatNumber: number;
    requested: boolean;
    actorName: string;
    nowIso?: string;
  },
): KotBusinessBucket {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const key = getSeatKey(params.tableNumber, params.seatNumber);
  return {
    ...bucket,
    seatSessions: (bucket.seatSessions ?? []).map((s) =>
      s.seatKey === key
        ? {
            ...s,
            billRequested: params.requested,
            billRequestedAt: params.requested ? nowIso : undefined,
          }
        : s,
    ),
    auditLogs: [
      {
        id: generateUuid(),
        timestamp: nowIso,
        actor: params.actorName,
        action: 'bill_requested',
        detail: `${params.tableNumber}-${params.seatNumber} ${params.requested ? 'requested bill' : 'cleared bill request'}`,
      },
      ...bucket.auditLogs.slice(0, 199),
    ],
  };
}

export interface KotPrinterRouteChunk {
  printerName: string;
  ticketNumber: string;
  items: KotTicketItem[];
  text: string;
}

export function getPrinterRoutingForTicket(
  ticket: KotTicket,
  bucket: KotBusinessBucket,
): KotPrinterRouteChunk[] {
  const byPrinter = new Map<string, KotTicketItem[]>();
  const printers = bucket.settings.stationPrinters ?? {};
  for (const item of ticket.items) {
    if (item.status === 'cancelled') continue;
    const printer =
      item.printerName ||
      printers[item.category] ||
      printers[item.station] ||
      bucket.settings.defaultKitchenPrinter ||
      'Main Kitchen Printer';
    const list = byPrinter.get(printer) ?? [];
    list.push(item);
    byPrinter.set(printer, list);
  }

  return Array.from(byPrinter.entries()).map(([printerName, items]) => ({
    printerName,
    ticketNumber: ticket.kotNumber,
    items,
    text: formatSortedPaperKot({ ...ticket, items }).text,
  }));
}

export function markKotTicketReprinted(
  bucket: KotBusinessBucket,
  ticketId: string,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): KotBusinessBucket {
  const target = bucket.tickets.find((t) => t.id === ticketId);
  if (!target) return bucket;
  const nextCount = (target.reprintCount ?? 0) + 1;
  return {
    ...bucket,
    tickets: bucket.tickets.map((t) =>
      t.id === ticketId ? { ...t, reprintCount: nextCount } : t,
    ),
    auditLogs: [
      {
        id: generateUuid(),
        timestamp: nowIso,
        actor: actorName,
        action: 'kot_reprinted',
        detail: `Reprinted ${target.kotNumber} (#${nextCount})`,
      },
      ...bucket.auditLogs.slice(0, 199),
    ],
  };
}

// =========================================================================
// EDITABLE CATEGORIES, EMAIL-LINKED SUB-ACCOUNT GATE & STORE KEEPER TRANSFERS
// =========================================================================

export function addKotDishCategory(
  bucket: KotBusinessBucket,
  categoryName: string,
  actorName: string,
  nowIso: string = new Date().toISOString(),
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  const clean = categoryName.trim();
  if (!clean) return { ok: false, error: 'Category name is required.', bucket };
  const current =
    bucket.dishCategories && bucket.dishCategories.length > 0
      ? bucket.dishCategories
      : [...DEFAULT_KOT_DISH_CATEGORIES];
  if (current.some((c) => c.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, error: `Category "${clean}" already exists.`, bucket };
  }
  return {
    ok: true,
    bucket: {
      ...bucket,
      dishCategories: [...current, clean],
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'category_updated',
          detail: `Added dish category "${clean}"`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function renameKotDishCategory(
  bucket: KotBusinessBucket,
  params: { oldName: string; newName: string; actorName: string; nowIso?: string },
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  const oldTrim = params.oldName.trim();
  const newTrim = params.newName.trim();
  const nowIso = params.nowIso ?? new Date().toISOString();
  if (!oldTrim || !newTrim) {
    return { ok: false, error: 'Category name cannot be empty.', bucket };
  }
  const current =
    bucket.dishCategories && bucket.dishCategories.length > 0
      ? bucket.dishCategories
      : [...DEFAULT_KOT_DISH_CATEGORIES];
  if (
    oldTrim.toLowerCase() !== newTrim.toLowerCase() &&
    current.some((c) => c.toLowerCase() === newTrim.toLowerCase())
  ) {
    return { ok: false, error: `Category "${newTrim}" already exists.`, bucket };
  }

  const nextCategories = current.map((c) => (c === oldTrim ? newTrim : c));
  const nextDishes = bucket.dishes.map((d) =>
    d.category === oldTrim ? { ...d, category: newTrim as KotDishCategory } : d,
  );
  const nextDisplays = bucket.displays.map((disp) => ({
    ...disp,
    allowedCategories: disp.allowedCategories.map((c) =>
      c === oldTrim ? (newTrim as KotDishCategory) : c,
    ),
  }));
  const nextTickets = bucket.tickets.map((t) => ({
    ...t,
    items: t.items.map((item) =>
      item.category === oldTrim ? { ...item, category: newTrim as KotDishCategory } : item,
    ),
  }));
  const nextPrinters = { ...(bucket.settings.stationPrinters ?? {}) };
  if (Object.prototype.hasOwnProperty.call(nextPrinters, oldTrim)) {
    const printer = nextPrinters[oldTrim];
    delete nextPrinters[oldTrim];
    nextPrinters[newTrim] = printer;
  }

  return {
    ok: true,
    bucket: {
      ...bucket,
      dishCategories: nextCategories,
      dishes: nextDishes,
      displays: nextDisplays,
      tickets: nextTickets,
      settings: {
        ...bucket.settings,
        stationPrinters: nextPrinters,
      },
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: params.actorName,
          action: 'category_updated',
          detail: `Renamed category "${oldTrim}" -> "${newTrim}"`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function deleteKotDishCategory(
  bucket: KotBusinessBucket,
  params: { categoryName: string; reassignToCategory: string; actorName: string; nowIso?: string },
): { ok: boolean; error?: string; bucket: KotBusinessBucket } {
  const target = params.categoryName.trim();
  const fallback = params.reassignToCategory.trim();
  const nowIso = params.nowIso ?? new Date().toISOString();
  const current =
    bucket.dishCategories && bucket.dishCategories.length > 0
      ? bucket.dishCategories
      : [...DEFAULT_KOT_DISH_CATEGORIES];
  if (current.length <= 1) {
    return { ok: false, error: 'At least one category must remain.', bucket };
  }
  if (!fallback || fallback === target) {
    return { ok: false, error: 'Select a valid replacement category.', bucket };
  }
  return {
    ok: true,
    bucket: {
      ...bucket,
      dishCategories: current.filter((c) => c !== target),
      dishes: bucket.dishes.map((d) =>
        d.category === target ? { ...d, category: fallback as KotDishCategory } : d,
      ),
      displays: bucket.displays.map((disp) => ({
        ...disp,
        allowedCategories: disp.allowedCategories.filter((c) => c !== target),
      })),
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: params.actorName,
          action: 'category_updated',
          detail: `Removed category "${target}" (reassigned dishes to "${fallback}")`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export function updateDishMasterDetails(
  bucket: KotBusinessBucket,
  dishId: string,
  patch: Partial<
    Pick<
      KotDishMaster,
      | 'name'
      | 'shortCode'
      | 'category'
      | 'cookTimeSec'
      | 'prepBufferSec'
      | 'station'
      | 'rate'
      | 'taxRate'
      | 'batchUnitsPerSlot'
      | 'rawMaterialIds'
      | 'soldOut'
    >
  >,
): KotBusinessBucket {
  return {
    ...bucket,
    dishes: bucket.dishes.map((d) =>
      d.id === dishId
        ? {
            ...d,
            ...patch,
            name: patch.name !== undefined ? patch.name.trim() || d.name : d.name,
            shortCode:
              patch.shortCode !== undefined
                ? patch.shortCode.trim().toUpperCase() || d.shortCode
                : d.shortCode,
            cookTimeSec:
              patch.cookTimeSec !== undefined
                ? Math.max(5, Math.round(Number(patch.cookTimeSec) || d.cookTimeSec))
                : d.cookTimeSec,
          }
        : d,
    ),
  };
}

function findLinkedCatalogProduct(
  dish: KotDishMaster,
  products: ManagedProduct[],
  businessId: string,
): ManagedProduct | undefined {
  return products.find(
    (p) =>
      (!p.businessId || p.businessId === businessId) &&
      ((dish.productId && p.id === dish.productId) ||
        p.shortcutCode.toLowerCase() === dish.shortCode.toLowerCase() ||
        p.name.toLowerCase() === dish.name.toLowerCase() ||
        p.shortName.toLowerCase() === dish.name.toLowerCase()),
  );
}

/**
 * Edits a KOT dish master and cascades name/code/rate/category/cook-time/soldOut
 * updates cleanly back to its linked main catalog product.
 */
export function editDishMasterWithProductSync(params: {
  bucket: KotBusinessBucket;
  products: ManagedProduct[];
  dishId: string;
  patch: Partial<
    Pick<
      KotDishMaster,
      | 'name'
      | 'shortCode'
      | 'category'
      | 'cookTimeSec'
      | 'prepBufferSec'
      | 'station'
      | 'rate'
      | 'taxRate'
      | 'batchUnitsPerSlot'
      | 'rawMaterialIds'
      | 'soldOut'
    >
  >;
  actorName: string;
  nowIso?: string;
}): {
  ok: boolean;
  error?: string;
  bucket: KotBusinessBucket;
  products: ManagedProduct[];
} {
  const { bucket, products, dishId, patch, actorName } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const target = bucket.dishes.find((d) => d.id === dishId);
  if (!target) {
    return { ok: false, error: 'Dish not found.', bucket, products };
  }
  if (patch.name !== undefined && !patch.name.trim()) {
    return { ok: false, error: 'Dish name is required.', bucket, products };
  }
  if (
    patch.cookTimeSec !== undefined &&
    (!Number.isFinite(Number(patch.cookTimeSec)) || Number(patch.cookTimeSec) <= 0)
  ) {
    return { ok: false, error: 'Cook time must be greater than 0 seconds.', bucket, products };
  }

  const nextBucketBase = updateDishMasterDetails(bucket, dishId, patch);
  const updatedDish = nextBucketBase.dishes.find((d) => d.id === dishId) ?? target;
  const linkedProd = findLinkedCatalogProduct(target, products, bucket.businessId);

  const nextProducts = linkedProd
    ? products.map((p) =>
        p.id === linkedProd.id
          ? {
              ...p,
              name: patch.name !== undefined ? updatedDish.name : p.name,
              shortName:
                patch.name !== undefined
                  ? updatedDish.name.length > 20
                    ? `${updatedDish.name.slice(0, 18)}…`
                    : updatedDish.name
                  : p.shortName,
              shortcutCode:
                patch.shortCode !== undefined ? updatedDish.shortCode : p.shortcutCode,
              price: patch.rate !== undefined ? Math.max(0, updatedDish.rate ?? p.price) : p.price,
              taxRate:
                patch.taxRate !== undefined ? Math.max(0, updatedDish.taxRate ?? p.taxRate) : p.taxRate,
              isMenuItem: true,
              kotCategory: updatedDish.category,
              kotCookTimeSec: updatedDish.cookTimeSec,
              kotSoldOut: updatedDish.soldOut,
              notKotMenuItem: false,
            }
          : p,
      )
    : products;

  return {
    ok: true,
    products: nextProducts,
    bucket: {
      ...nextBucketBase,
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'dish_updated',
          detail: `Updated dish "${updatedDish.name}" (${updatedDish.category}, ${updatedDish.cookTimeSec}s)`,
        },
        ...nextBucketBase.auditLogs.slice(0, 199),
      ],
    },
  };
}

/**
 * Stop / Sold-Out toggle: blocks NEW selections in Table Servant & Cashier Billing
 * while keeping all already-open KOTs, seat sessions, and Hold-Line bills completely intact.
 */
export function toggleDishSoldOutWithSync(params: {
  bucket: KotBusinessBucket;
  products: ManagedProduct[];
  dishId: string;
  soldOut: boolean;
  actorName: string;
  nowIso?: string;
}): {
  ok: boolean;
  error?: string;
  bucket: KotBusinessBucket;
  products: ManagedProduct[];
} {
  const { bucket, products, dishId, soldOut, actorName } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const target = bucket.dishes.find((d) => d.id === dishId);
  if (!target) {
    return { ok: false, error: 'Dish not found.', bucket, products };
  }

  const nextDishes = bucket.dishes.map((d) =>
    d.id === dishId ? { ...d, soldOut } : d,
  );
  const linkedProd = findLinkedCatalogProduct(target, products, bucket.businessId);
  const nextProducts = linkedProd
    ? products.map((p) =>
        p.id === linkedProd.id ? { ...p, kotSoldOut: soldOut } : p,
      )
    : products;

  return {
    ok: true,
    products: nextProducts,
    bucket: {
      ...bucket,
      dishes: nextDishes,
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'dish_sold_out_toggled',
          detail: `${soldOut ? 'Stopped (Sold Out)' : 'Resumed (Available)'} "${target.name}" — open KOTs preserved`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

/**
 * Deletes a Dish from Dishes Master and cascades to the main product catalog:
 * - If referenced by historical bills (`invoices`), safeguards integrity by archiving (`status: 'inactive'`, `sellable: false`, `isMenuItem: false`) instead of hard-deleting.
 * - If unreferenced in any historical bill, deletes from `products` catalog cleanly.
 * - Already-open KOT tickets, running batches, and Hold-Line sessions remain intact.
 */
export function deleteDishMasterWithCascade(params: {
  bucket: KotBusinessBucket;
  products: ManagedProduct[];
  invoices: CompletedBill[];
  dishId: string;
  actorName: string;
  nowIso?: string;
}): {
  ok: boolean;
  error?: string;
  catalogAction: 'deleted' | 'archived_for_history' | 'none';
  bucket: KotBusinessBucket;
  products: ManagedProduct[];
} {
  const { bucket, products, invoices, dishId, actorName } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const target = bucket.dishes.find((d) => d.id === dishId);
  if (!target) {
    return { ok: false, error: 'Dish not found.', catalogAction: 'none', bucket, products };
  }

  const nextDishes = bucket.dishes.filter((d) => d.id !== dishId);
  const linkedProd = findLinkedCatalogProduct(target, products, bucket.businessId);

  let catalogAction: 'deleted' | 'archived_for_history' | 'none' = 'none';
  let nextProducts = products;

  if (linkedProd) {
    const referencedInHistory = invoices.some((bill) => {
      if (bill.businessId && bill.businessId !== bucket.businessId) return false;
      return bill.items.some(
        (line) =>
          line.productId === linkedProd.id ||
          (target.shortCode && line.shortcutCode.toLowerCase() === target.shortCode.toLowerCase()),
      );
    });

    const referencedInOpenTickets =
      bucket.tickets.some(
        (t) =>
          !t.voided &&
          t.items.some(
            (i) =>
              (i.dishId === dishId || i.shortCode.toLowerCase() === target.shortCode.toLowerCase()) &&
              i.status !== 'cancelled',
          ),
      ) ||
      (bucket.seatSessions ?? []).some(
        (s) =>
          s.status === 'open' &&
          s.orders.some(
            (o) =>
              o.dishId === dishId ||
              o.productId === linkedProd.id ||
              o.shortCode.toLowerCase() === target.shortCode.toLowerCase(),
          ),
      );

    if (referencedInHistory || referencedInOpenTickets) {
      catalogAction = 'archived_for_history';
      nextProducts = products.map((p) =>
        p.id === linkedProd.id
          ? {
              ...p,
              status: 'inactive',
              sellable: false,
              isMenuItem: false,
              kotCategory: undefined,
              kotCookTimeSec: undefined,
              kotSoldOut: undefined,
              notKotMenuItem: true,
              updatedAt: nowIso.slice(0, 10),
            }
          : p,
      );
    } else {
      catalogAction = 'deleted';
      nextProducts = products.filter((p) => p.id !== linkedProd.id);
    }
  }

  return {
    ok: true,
    catalogAction,
    products: nextProducts,
    bucket: {
      ...bucket,
      dishes: nextDishes,
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'dish_deleted',
          detail:
            catalogAction === 'archived_for_history'
              ? `Deleted KOT dish "${target.name}" & archived catalog product (historical bills safeguarded)`
              : catalogAction === 'deleted'
                ? `Deleted KOT dish "${target.name}" & removed unreferenced catalog product`
                : `Deleted KOT dish "${target.name}" from Dishes Master`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

export interface EmailLinkedSubAccountPromptResult {
  shouldPrompt: boolean;
  blockedByLicence: boolean;
  reason?: string;
  businessId: string;
  accounts: KotLocalStaffAccount[];
}

export function resolveEmailLinkedSubAccountPrompt(params: {
  store: StoreRecord | null;
  shopEmail: string;
  bucket: KotBusinessBucket;
  referenceDate?: Date | string;
}): EmailLinkedSubAccountPromptResult {
  const { store, shopEmail, bucket } = params;
  const emailNorm = normalizeEmail(shopEmail);
  if (!store || !store.enabledAddons.includes('kot_scheduler') || !isAddonCompleted('kot_scheduler')) {
    return {
      shouldPrompt: false,
      blockedByLicence: false,
      businessId: bucket.businessId,
      accounts: [],
    };
  }
  const licenceCheck = isKotStoreLoginAllowed(store, params.referenceDate);
  if (!licenceCheck.allowed) {
    return {
      shouldPrompt: false,
      blockedByLicence: true,
      reason: licenceCheck.reason,
      businessId: bucket.businessId,
      accounts: [],
    };
  }

  const kotCommonNorm = bucket.settings.kotCommonEmail
    ? normalizeEmail(bucket.settings.kotCommonEmail)
    : '';
  const kitchenMailNorm = bucket.settings.kitchenMailEmail
    ? normalizeEmail(bucket.settings.kitchenMailEmail)
    : '';
  const isKotCommonLogin = Boolean(emailNorm && kotCommonNorm === emailNorm);
  const isKitchenMailLogin = Boolean(emailNorm && kitchenMailNorm === emailNorm);

  const matching = (bucket.staffAccounts ?? []).filter((acc) => {
    if (!acc.active || acc.businessId !== bucket.businessId) return false;
    if (isKotCommonLogin && !isKitchenMailLogin) {
      return acc.role === 'table_servant';
    }
    if (isKitchenMailLogin && !isKotCommonLogin) {
      return acc.role === 'kitchen_master' || acc.role === 'store_keeper';
    }
    return !acc.linkedShopEmail || normalizeEmail(acc.linkedShopEmail) === emailNorm;
  });

  return {
    shouldPrompt: matching.length > 0,
    blockedByLicence: false,
    businessId: bucket.businessId,
    accounts: matching,
  };
}

export interface FourAccountHierarchySummary {
  businessId: string;
  admins: { id: string; name: string; email: string }[];
  cashiers: { id: string; name: string; email: string }[];
  kotCommon: {
    email: string;
    servants: KotLocalStaffAccount[];
  };
  kitchenMail: {
    email: string;
    masters: KotLocalStaffAccount[];
    storeKeepers: KotLocalStaffAccount[];
    stationBindings: Record<string, string[]>;
  };
}

/**
 * Resolves the 4-account hierarchy for Restaurant KOT:
 * (a) Admin, (b) Cashier, (c) KOT Common Mail -> Table Servants,
 * (d) Kitchen Mail -> Station Kitchen Masters & Store Keepers.
 */
export function resolveFourAccountHierarchy(
  store: StoreRecord | null,
  bucket: KotBusinessBucket,
): FourAccountHierarchySummary {
  const businessId = bucket.businessId;
  const unitIdx = store?.businessUnits.findIndex((b) => b.businessId === businessId) ?? -1;
  const scopedUsers = (store?.users ?? []).filter(
    (u) =>
      u.active &&
      (u.businessAccess === 'both' ||
        (unitIdx === 0 && u.businessAccess === 'business_1') ||
        (unitIdx >= 1 && u.businessAccess === 'business_2')),
  );
  const admins = scopedUsers
    .filter((u) => u.role === 'admin')
    .map((u) => ({ id: u.id, name: u.name, email: u.email }));
  const cashiers = scopedUsers
    .filter((u) => u.role === 'cashier')
    .map((u) => ({ id: u.id, name: u.name, email: u.email }));

  const activeStaff = (bucket.staffAccounts ?? []).filter(
    (acc) => acc.active && acc.businessId === businessId,
  );
  const servants = activeStaff.filter((acc) => acc.role === 'table_servant');
  const masters = activeStaff.filter((acc) => acc.role === 'kitchen_master');
  const storeKeepers = activeStaff.filter((acc) => acc.role === 'store_keeper');

  const stationBindings: Record<string, string[]> = {};
  for (const m of masters) {
    const station =
      m.assignedStation?.trim() ||
      bucket.displays.find((d) => m.assignedDisplayIds.includes(d.id))?.station ||
      'Main';
    if (!stationBindings[station]) stationBindings[station] = [];
    stationBindings[station].push(m.name);
  }

  return {
    businessId,
    admins,
    cashiers,
    kotCommon: {
      email: (bucket.settings.kotCommonEmail || store?.ownerEmail || '').trim().toLowerCase(),
      servants,
    },
    kitchenMail: {
      email: (bucket.settings.kitchenMailEmail || store?.ownerEmail || '').trim().toLowerCase(),
      masters,
      storeKeepers,
      stationBindings,
    },
  };
}

export function transferStoreRoomToKitchenStock(params: {
  bucket: KotBusinessBucket;
  items: ManagedProduct[];
  movements: StockMovement[];
  itemId: string;
  qty: number;
  actorRole: PlatformRole | KotStaffRole;
  actorName: string;
  note?: string;
  allowNegativeStock?: boolean;
  nowIso?: string;
}): {
  ok: boolean;
  error?: string;
  bucket: KotBusinessBucket;
  items: ManagedProduct[];
  movements: StockMovement[];
} {
  const { bucket, items, movements, itemId, actorRole, actorName } = params;
  const allowedRoles: readonly string[] = ['super_admin', 'admin', 'store_keeper'];
  if (!allowedRoles.includes(actorRole)) {
    return {
      ok: false,
      error: `Role "${actorRole}" is not permitted to transfer Store Room stock to Kitchen.`,
      bucket,
      items,
      movements,
    };
  }

  const qty = roundQty(Number(params.qty));
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: 'Transfer quantity must be greater than zero.', bucket, items, movements };
  }

  const idx = items.findIndex(
    (i) => i.id === itemId && (!i.businessId || i.businessId === bucket.businessId),
  );
  if (idx < 0) {
    return {
      ok: false,
      error: 'Item not found in this business Store Room.',
      bucket,
      items,
      movements,
    };
  }

  const targetItem = items[idx];
  const storeStockBefore = targetItem.stock;
  if (!params.allowNegativeStock && storeStockBefore < qty) {
    return {
      ok: false,
      error: `Insufficient Store Room stock for ${targetItem.shortName || targetItem.name}: available ${storeStockBefore} ${targetItem.unit}, requested ${qty}.`,
      bucket,
      items,
      movements,
    };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const storeStockAfter = roundQty(storeStockBefore - qty);
  const kitchenBefore = bucket.kitchenStockBalances?.[targetItem.id] ?? 0;
  const kitchenStockAfter = roundQty(kitchenBefore + qty);

  const updatedItems = items.map((it, i) =>
    i === idx ? { ...it, stock: storeStockAfter, updatedAt: nowIso } : it,
  );

  const transferId = generateUuid();
  const transferRecord = {
    id: transferId,
    businessId: bucket.businessId,
    timestamp: nowIso,
    transferredBy: actorName,
    itemId: targetItem.id,
    itemName: targetItem.shortName || targetItem.name,
    unit: targetItem.unit,
    qty,
    fromRoom: 'Store Room' as const,
    toRoom: 'Kitchen Stock Room' as const,
    storeStockBefore,
    storeStockAfter,
    kitchenStockAfter,
    note: params.note?.trim() || undefined,
  };

  const stockMove: StockMovement = {
    id: generateUuid(),
    businessId: bucket.businessId,
    reference: `KTR-${transferId.slice(0, 6).toUpperCase()}`,
    productId: targetItem.id,
    productName: targetItem.shortName || targetItem.name,
    type: 'Stock Transfer',
    previousQty: storeStockBefore,
    changedQty: -qty,
    newQty: storeStockAfter,
    unit: targetItem.unit,
    employee: actorName,
    timestamp: nowIso,
    notes: `Store Room -> Kitchen Stock Room (${kitchenStockAfter} ${targetItem.unit} in Kitchen)${params.note ? ` · ${params.note.trim()}` : ''}`,
    syncStatus: 'Pending Sync',
  };

  return {
    ok: true,
    items: updatedItems,
    movements: [stockMove, ...movements],
    bucket: {
      ...bucket,
      kitchenStockBalances: {
        ...(bucket.kitchenStockBalances ?? {}),
        [targetItem.id]: kitchenStockAfter,
      },
      storeTransfers: [transferRecord, ...(bucket.storeTransfers ?? [])],
      auditLogs: [
        {
          id: generateUuid(),
          timestamp: nowIso,
          actor: actorName,
          action: 'store_to_kitchen_transfer',
          detail: `Transferred ${qty} ${targetItem.unit} of ${targetItem.shortName || targetItem.name} from Store Room to Kitchen Stock Room`,
        },
        ...bucket.auditLogs.slice(0, 199),
      ],
    },
  };
}

/**
 * Parcel -> Cashier -> Send to Kitchen is ONLY allowed when `kot_scheduler` is enabled & active.
 */
export function isParcelKotAllowed(
  store: StoreRecord | null,
  referenceDate: Date | string = new Date(),
): boolean {
  if (!store) return false;
  return isKotStoreLoginAllowed(store, referenceDate).allowed;
}

export function sendParcelCartToKitchen(
  bucket: KotBusinessBucket,
  params: {
    lines: CartItem[];
    tokenOrBagNo: string;
    paymentStatus: 'paid' | 'pay_later';
    customerName?: string;
    customerNotes?: string;
    actorName: string;
    nowIso?: string;
  },
): { ok: boolean; error?: string; bucket: KotBusinessBucket; ticket?: KotTicket } {
  const tokenClean = params.tokenOrBagNo.trim();
  if (!tokenClean) {
    return { ok: false, error: 'Enter a Token / Bag No. for the parcel KOT.', bucket };
  }
  const activeLines = params.lines.filter((l) => Number.isFinite(l.qty) && l.qty > 0);
  if (activeLines.length === 0) {
    return { ok: false, error: 'Add at least one item to send Parcel to Kitchen.', bucket };
  }

  let workingBucket = bucket;
  const ephemeralDishes: KotDishMaster[] = [];
  const orderLines: CreateKotOrderLineInput[] = [];

  for (const item of activeLines) {
    const matched = workingBucket.dishes.find(
      (d) =>
        (d.productId && d.productId === item.productId) ||
        d.shortCode.toLowerCase() === item.shortcutCode.toLowerCase() ||
        d.name.toLowerCase() === item.name.toLowerCase(),
    );
    if (matched) {
      orderLines.push({ dishId: matched.id, qty: item.qty });
    } else {
      const adHocId = `parcel-dish-${item.productId}`;
      const existingAdHoc = ephemeralDishes.find((d) => d.id === adHocId);
      if (!existingAdHoc) {
        const defaultCat = workingBucket.dishCategories?.[1] || workingBucket.dishCategories?.[0] || 'Main';
        ephemeralDishes.push({
          id: adHocId,
          productId: item.productId,
          name: item.shortName || item.name,
          shortCode: item.shortcutCode || item.plu || 'PCL',
          category: defaultCat,
          rate: item.rate,
          taxRate: item.taxRate,
          cookTimeSec: 120,
          prepBufferSec: 15,
          station: 'Main',
          cooktopId: workingBucket.cooktops[0]?.id ?? 'cooktop-tawa',
          batchUnitsPerSlot: 2,
        });
      }
      orderLines.push({ dishId: adHocId, qty: item.qty });
    }
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const stockDeductedOnKot = Boolean(bucket.settings.deductStockOnKot);
  const tagLabel = params.paymentStatus === 'paid' ? 'Paid' : 'Pay-Later';
  const noteParts = [
    `Parcel (${tagLabel})`,
    `Bag #${tokenClean}`,
    params.customerName ? `Guest: ${params.customerName}` : '',
    params.customerNotes?.trim() || '',
  ]
    .filter(Boolean)
    .join(' · ');

  const withEphemeral: KotBusinessBucket =
    ephemeralDishes.length > 0
      ? { ...workingBucket, dishes: [...workingBucket.dishes, ...ephemeralDishes] }
      : workingBucket;

  const createdBucket = createKotTicketFromOrder(
    withEphemeral,
    {
      tableNumber: 'PARCEL',
      tableLabel: `Parcel Bag #${tokenClean}`,
      plateColorName: `${tagLabel} Parcel`,
      plateColorHex: params.paymentStatus === 'paid' ? '#059669' : '#D97706',
      tokenNumber: tokenClean,
      orderType: 'parcel',
      paymentTag: params.paymentStatus,
      customerNotes: noteParts,
      createdBy: params.actorName,
      stockDeductedOnKot,
      lines: orderLines,
    },
    nowIso,
  );

  // Do not pollute permanent dish master list with temporary ad-hoc cart items
  const finalBucket: KotBusinessBucket = {
    ...createdBucket,
    dishes: bucket.dishes,
    auditLogs: [
      {
        id: generateUuid(),
        timestamp: nowIso,
        actor: params.actorName,
        action: 'kot_parcel_sent',
        detail: `Parcel ${createdBucket.tickets[createdBucket.tickets.length - 1]?.kotNumber} Bag #${tokenClean} (${tagLabel}) sent by ${params.actorName}`,
      },
      ...createdBucket.auditLogs.slice(0, 199),
    ],
  };

  return {
    ok: true,
    bucket: finalBucket,
    ticket: finalBucket.tickets[finalBucket.tickets.length - 1],
  };
}
