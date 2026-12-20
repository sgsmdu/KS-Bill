import {
  KotActiveBatch,
  KotBatchSuggestion,
  KotBusinessBucket,
  KotCookProfile,
  KotDishCategory,
  KotDishMaster,
  KotDisplayConfig,
  KotLocalStaffAccount,
  KotSeatOrderItem,
  KotServantBillingStyle,
  KotStaffRole,
  KotTableSeatSession,
  KotTicket,
  KotTicketItem,
  TablePlateColorConfig,
} from '../types/kot';
import { CartItem, HeldBill, Product } from '../types/billing';
import { StoreRecord } from '../types/platform';
import { isAddonCompleted } from '../data/platformSeed';
import { StorageLike } from '../services/platformStore';
import { loadKotBucket } from '../services/kotStore';
import { generateUuid } from './money';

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
}

export interface CreateKotTicketInput {
  tableNumber: string;
  tableLabel?: string;
  seatNumber?: number;
  seatLabel?: string;
  plateColorName?: string;
  plateColorHex?: string;
  customerNotes?: string;
  createdBy: string;
  servantName?: string;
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
  const tableLabel =
    (input.tableLabel || configuredTable?.tableLabel || `Table ${tableTrimmed}`).trim();

  const nextSeq = bucket.kotSeq + 1;
  const ticketId = generateUuid();
  const kotNumber = `KOT-${String(nextSeq).padStart(3, '0')}`;

  const items: KotTicketItem[] = [];
  for (const line of validLines) {
    const dish = bucket.dishes.find((d) => d.id === line.dishId);
    if (!dish) continue;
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
    });
  }

  if (items.length === 0) {
    throw new Error('No matching dish master found for KOT items.');
  }

  const ticket: KotTicket = {
    id: ticketId,
    businessId: bucket.businessId,
    kotNumber,
    tableNumber: configuredTable?.tableNumber ?? tableTrimmed,
    tableLabel,
    seatNumber: input.seatNumber,
    seatLabel: input.seatLabel,
    plateColorName,
    plateColorHex,
    customerNotes: (input.customerNotes || '').trim(),
    createdAt: nowIso,
    createdBy: input.createdBy,
    servantName: input.servantName,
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
  const candidates: PendingCandidate[] = [];
  for (const ticket of bucket.tickets) {
    for (const item of ticket.items) {
      const remainingQty = Math.max(0, item.qty - item.doneQty);
      if (item.status !== 'pending' || remainingQty <= 0) continue;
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

    suggestions.push({
      id: `sug-${lead.item.id}`,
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
  const lines: string[] = [
    '       KITCHEN ORDER TICKET       ',
    divider,
    `KOT: ${ticket.kotNumber}   TABLE: ${ticket.tableLabel}`,
    `PLATE COLOUR: ${ticket.plateColorName.toUpperCase()}`,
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
    lines.push(
      ` ${String(item.qty).padStart(2, ' ')}x ${item.dishName} (${item.category}, ~${Math.round(secTotal / 60 * 10) / 10}m)`,
    );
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
  servantBillingStyle?: KotServantBillingStyle;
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
  const baseHandle =
    normalizeStaffUsername(input.username || name) ||
    `${input.role === 'table_servant' ? 'servant' : 'master'}${bucket.staffAccounts.length + 1}`;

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

  const account: KotLocalStaffAccount = {
    id: generateUuid(),
    businessId: bucket.businessId,
    name,
    username: candidate,
    pinOrPassword: pin,
    role: input.role,
    servantBillingStyle: input.servantBillingStyle ?? 'touch',
    assignedDisplayIds,
    active: true,
    createdAt: nowIso,
  };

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
          detail: `Created ${input.role === 'table_servant' ? 'Table Servant' : 'Kitchen Master'} "${name}" (@${candidate})`,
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
      'name' | 'pinOrPassword' | 'role' | 'servantBillingStyle' | 'assignedDisplayIds' | 'active'
    >
  >,
): KotBusinessBucket {
  return {
    ...bucket,
    staffAccounts: (bucket.staffAccounts ?? []).map((acc) =>
      acc.id === accountId
        ? {
            ...acc,
            ...patch,
            name: patch.name !== undefined ? patch.name.trim() || acc.name : acc.name,
            pinOrPassword:
              patch.pinOrPassword !== undefined
                ? patch.pinOrPassword.trim() || acc.pinOrPassword
                : acc.pinOrPassword,
          }
        : acc,
    ),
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

export interface KotLocalAuthResult {
  ok: boolean;
  error?: string;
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
}): KotLocalAuthResult {
  const idClean = params.identifier.trim().toLowerCase();
  const pinClean = params.pinOrPassword.trim();
  if (!idClean || !pinClean) {
    return { ok: false, error: 'Enter staff Name/ID and Password/PIN.' };
  }

  for (const store of params.stores) {
    if (!store.enabledAddons.includes('kot_scheduler') || !isAddonCompleted('kot_scheduler')) {
      continue;
    }
    for (const unit of store.businessUnits) {
      if (params.preferredBusinessId && unit.businessId !== params.preferredBusinessId) {
        continue;
      }
      const bucket =
        params.bucketsByBusinessId?.[unit.businessId] ??
        loadKotBucket(unit.businessId, params.storage);
      const match = (bucket.staffAccounts ?? []).find(
        (acc) =>
          acc.active &&
          acc.businessId === unit.businessId &&
          (acc.username.toLowerCase() === idClean ||
            acc.name.trim().toLowerCase() === idClean) &&
          acc.pinOrPassword === pinClean,
      );
      if (match) {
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
    };
  });
}

export function openTableSeat(
  bucket: KotBusinessBucket,
  tableNumber: string,
  seatNumber: number,
  actorName: string,
  nowIso: string = new Date().toISOString(),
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
  );
  if (!openedRes.ok || !openedRes.session) {
    return { ok: false, error: openedRes.error, bucket };
  }

  let nextBucket = openedRes.bucket;
  const seat = openedRes.session;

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
        customerNotes: params.customerNotes,
        createdBy: params.actorName,
        servantName: params.servantName ?? params.actorName,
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

    const existingIdx = updatedOrders.findIndex(
      (o) =>
        o.dishId === dish.id &&
        o.rate === rate &&
        (o.note ?? '') === (noteClean ?? ''),
    );
    if (existingIdx >= 0) {
      const prev = updatedOrders[existingIdx];
      updatedOrders[existingIdx] = {
        ...prev,
        qty: prev.qty + line.qty,
        kotNumbers: Array.from(new Set([...prev.kotNumbers, createdTicket.kotNumber])),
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
        kotNumbers: [createdTicket.kotNumber],
      });
    }
  }

  const nextSeatSession: KotTableSeatSession = {
    ...seat,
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
    gstMode: 'exclusive',
  }));

  const kotList = Array.from(
    new Set(params.seatSession.orders.flatMap((o) => o.kotNumbers)),
  ).join(', ');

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
    note: [
      `Table Seat: ${params.seatSession.seatLabel} (${params.seatSession.plateColorName} plate)`,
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
