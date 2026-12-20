import assert from 'node:assert/strict';
import test from 'node:test';
import { ADDONS_CATALOG } from '../data/platformSeed';
import { createDefaultKotBucket, loadKotBucket, saveKotBucket } from '../services/kotStore';
import { MemoryStorage } from '../repositories/localBillingRepository';
import {
  assignBalancedCook,
  buildSmartScheduleSuggestions,
  checkExpoPlateColorMismatch,
  completeKotBatch,
  createKotTicketFromOrder,
  formatSortedPaperKot,
  getCooktopSlotUsage,
  pullKotItemToDisplay,
  startKotBatch,
  syncCookCount,
  verifyTicketExpo,
} from './kotScheduler';
import { mapKeyboardEventToKotAction, pollGamepadActions } from './kotInputAdapter';
import { canAccessShopView, getVisibleShopNavIds, isKotSchedulerAllowed } from './shopGating';

test('kot_scheduler add-on is completed in catalogue and gated per Super Admin & role', () => {
  const catalogItem = ADDONS_CATALOG.find((a) => a.id === 'kot_scheduler');
  assert.ok(catalogItem);
  assert.equal(catalogItem.status, 'completed');

  // Off in store plan
  assert.equal(isKotSchedulerAllowed('admin', ['inventory_stock']), false);
  assert.equal(canAccessShopView('admin', 'kot', ['inventory_stock']), false);
  assert.equal(getVisibleShopNavIds('admin', ['inventory_stock']).includes('kot'), false);

  // On in store plan -> Admin allowed, Cashier strictly blocked
  assert.equal(isKotSchedulerAllowed('admin', ['kot_scheduler']), true);
  assert.equal(canAccessShopView('admin', 'kot', ['kot_scheduler']), true);
  assert.equal(getVisibleShopNavIds('admin', ['kot_scheduler']).includes('kot'), true);
  assert.equal(isKotSchedulerAllowed('cashier', ['kot_scheduler']), false);
  assert.equal(canAccessShopView('cashier', 'kot', ['kot_scheduler']), false);
});

test('With-GST and Without-GST KOT buckets remain strictly isolated', () => {
  const mem = new MemoryStorage();
  const gstBucket = createKotTicketFromOrder(
    createDefaultKotBucket('biz_with_gst'),
    {
      tableNumber: 'T1',
      customerNotes: 'GST hall special',
      createdBy: 'Admin',
      lines: [{ dishId: 'dish-plain-dosa', qty: 2 }],
    },
    '2026-12-20T09:00:00.000Z',
  );
  saveKotBucket('biz_with_gst', gstBucket, mem);

  const loadedGst = loadKotBucket('biz_with_gst', mem);
  const loadedNoGst = loadKotBucket('biz_without_gst', mem);

  assert.equal(loadedGst.tickets.length, 1);
  assert.equal(loadedGst.tickets[0].customerNotes, 'GST hall special');
  assert.equal(loadedNoGst.tickets.length, 0);
  assert.equal(loadedNoGst.businessId, 'biz_without_gst');
});

test('Slot lock on Start, block when capacity full, and release on Done for next batch wave', () => {
  // Set tawa totalSlots = 1 so Start locks the entire burner until Done
  let bucket = createDefaultKotBucket('biz_rest');
  bucket = {
    ...bucket,
    cooktops: bucket.cooktops.map((c) =>
      c.id === 'cooktop-tawa' ? { ...c, totalSlots: 1 } : c,
    ),
  };

  // Order 4 Dosa A (2 per slot) + Starter C + Chapathi D
  bucket = createKotTicketFromOrder(
    bucket,
    {
      tableNumber: 'T1',
      customerNotes: 'Extra crisp dosa',
      createdBy: 'Admin',
      lines: [
        { dishId: 'dish-plain-dosa', qty: 4 },
        { dishId: 'dish-chicken-65', qty: 1 },
        { dishId: 'dish-chapathi', qty: 1 },
      ],
    },
    '2026-12-20T10:00:00.000Z',
  );

  const nowMs = Date.parse('2026-12-20T10:02:00.000Z');
  const wave1Suggestions = buildSmartScheduleSuggestions(bucket, nowMs);
  const dosaSug = wave1Suggestions.find((s) => s.cooktopId === 'cooktop-tawa')!;
  const starterSug = wave1Suggestions.find((s) => s.cooktopId === 'cooktop-starter')!;
  const chapathiSug = wave1Suggestions.find((s) => s.cooktopId === 'cooktop-side')!;

  assert.ok(dosaSug && starterSug && chapathiSug);
  // Wave 1 packs 2 Dosa A (leaving 2 for Next wave) + Starter C + Chapathi D concurrently
  assert.equal(dosaSug.entries[0].suggestedQty, 2);
  assert.equal(dosaSug.entries[0].remainingAfterBatch, 2);
  assert.match(dosaSug.nextWaveLabel ?? '', /2 × Plain Dosa/);

  // Start Wave 1 across Tawa, Starter, and Side
  const s1 = startKotBatch(bucket, dosaSug, 'Admin', undefined, '2026-12-20T10:02:05.000Z');
  assert.equal(s1.ok, true);
  bucket = s1.bucket;

  // Verify Tawa slot is now locked (1/1 locked, 0 free) and starting another Tawa batch is blocked
  const tawaUsageLocked = getCooktopSlotUsage(bucket, 'cooktop-tawa');
  assert.equal(tawaUsageLocked.lockedSlots, 1);
  assert.equal(tawaUsageLocked.freeSlots, 0);
  const blockedSecond = startKotBatch(bucket, dosaSug, 'Admin');
  assert.equal(blockedSecond.ok, false);

  const s2 = startKotBatch(bucket, starterSug, 'Admin', undefined, '2026-12-20T10:02:06.000Z');
  assert.equal(s2.ok, true);
  bucket = s2.bucket;
  const s3 = startKotBatch(bucket, chapathiSug, 'Admin', undefined, '2026-12-20T10:02:07.000Z');
  assert.equal(s3.ok, true);
  bucket = s3.bucket;

  // Mark Tawa batch 1 Done -> releases slot & unlocks Next 2 Dosa!
  const done1 = completeKotBatch(bucket, s1.batch!.id, 'Admin', '2026-12-20T10:04:00.000Z');
  assert.equal(done1.ok, true);
  bucket = done1.bucket;

  const tawaUsageReleased = getCooktopSlotUsage(bucket, 'cooktop-tawa');
  assert.equal(tawaUsageReleased.lockedSlots, 0);
  assert.equal(tawaUsageReleased.freeSlots, 1);

  // Remaining 2 Dosa appear in wave 2 suggestion cleanly
  const wave2Suggestions = buildSmartScheduleSuggestions(bucket, Date.parse('2026-12-20T10:04:05.000Z'));
  const next2Dosa = wave2Suggestions.find((s) => s.cooktopId === 'cooktop-tawa')!;
  assert.ok(next2Dosa);
  assert.equal(next2Dosa.entries[0].suggestedQty, 2);
  assert.equal(next2Dosa.entries[0].remainingAfterBatch, 0);
});

test('Cross-table batching and max-wait order-age priority scheduling', () => {
  let bucket = createDefaultKotBucket('biz_rest');
  bucket = {
    ...bucket,
    settings: { ...bucket.settings, maxWaitThresholdSec: 300 },
  };

  // Older Table T1 orders 1 Plain Dosa + waited 7 minutes (exceeds 300s max-wait guard)
  bucket = createKotTicketFromOrder(
    bucket,
    {
      tableNumber: 'T1',
      createdBy: 'Admin',
      lines: [{ dishId: 'dish-plain-dosa', qty: 1 }],
    },
    '2026-12-20T10:00:00.000Z',
  );

  // Newer Table T3 orders 1 Plain Dosa (fits into same 2-dosa Tawa slot!) and 1 Ghee Roast
  bucket = createKotTicketFromOrder(
    bucket,
    {
      tableNumber: 'T3',
      createdBy: 'Admin',
      lines: [
        { dishId: 'dish-plain-dosa', qty: 1 },
        { dishId: 'dish-ghee-roast', qty: 1 },
      ],
    },
    '2026-12-20T10:06:00.000Z',
  );

  const nowMs = Date.parse('2026-12-20T10:07:00.000Z');
  const suggestions = buildSmartScheduleSuggestions(bucket, nowMs);

  const crossBatch = suggestions.find((s) => s.isCrossTable)!;
  assert.ok(crossBatch, 'should suggest cross-table batch packing T1 + T3 dosas into 1 slot');
  assert.equal(crossBatch.entries.length, 2);
  assert.equal(crossBatch.entries[0].tableNumber, 'T1');
  assert.equal(crossBatch.entries[1].tableNumber, 'T3');
  assert.equal(crossBatch.maxWaitTriggered, true);
  assert.equal(suggestions[0].id, crossBatch.id, 'max-wait old ticket batch must sort first');
});

test('Take Order pulls only when allowedDishes matches and blocks incompatible pulls', () => {
  let bucket = createDefaultKotBucket('biz_rest');
  bucket = createKotTicketFromOrder(
    bucket,
    {
      tableNumber: 'T2',
      createdBy: 'Admin',
      lines: [
        { dishId: 'dish-chicken-65', qty: 1 }, // Category: Starters -> disp-starters
        { dishId: 'dish-steamed-rice', qty: 1 }, // Category: Pre-Cooked -> allowed on disp-main & disp-side
      ],
    },
    '2026-12-20T11:00:00.000Z',
  );

  const ticket = bucket.tickets[0];
  const starterItem = ticket.items.find((i) => i.dishId === 'dish-chicken-65')!;
  const riceItem = ticket.items.find((i) => i.dishId === 'dish-steamed-rice')!;

  // Incompatible pull: Starters -> Side Display (Side Display only allows Side + Pre-Cooked)
  const blocked = pullKotItemToDisplay(bucket, ticket.id, starterItem.id, 'disp-side', 'Admin');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.blocked, true);
  assert.match(blocked.warning ?? '', /does not allow/i);
  bucket = blocked.bucket;
  assert.equal(
    bucket.tickets[0].items.find((i) => i.id === starterItem.id)!.displayId,
    'disp-starters',
  );

  // Compatible pull: Pre-Cooked Steamed Rice (Main) -> Side Display (allows Pre-Cooked)
  const allowed = pullKotItemToDisplay(bucket, ticket.id, riceItem.id, 'disp-side', 'Admin');
  assert.equal(allowed.ok, true);
  assert.equal(allowed.blocked, false);
  const movedRice = allowed.bucket.tickets[0].items.find((i) => i.id === riceItem.id)!;
  assert.equal(movedRice.displayId, 'disp-side');
  assert.equal(movedRice.pulledFromDisplayId, 'disp-main');
});

test('Custom editable plate colours bind to KOT, catch expo mismatch, auto-balance cooks, and sort paper KOT', () => {
  let bucket = createDefaultKotBucket('biz_rest');
  // Add custom non-fixed plate colour for Table T9 and assign 2 cooks to all displays
  bucket = {
    ...bucket,
    cooks: syncCookCount(
      bucket.cooks.map((c) => ({
        ...c,
        assignedDisplayIds: bucket.displays.map((d) => d.id),
      })),
      2,
      bucket.displays,
    ),
    settings: { ...bucket.settings, numberOfCooks: 2, autoBalanceCooks: true },
    tablePlates: [
      ...bucket.tablePlates,
      {
        tableNumber: 'T9',
        tableLabel: 'Garden Table 9',
        plateColorName: 'Lavender Purple',
        plateColorHex: '#7C3AED',
      },
    ],
  };

  bucket = createKotTicketFromOrder(
    bucket,
    {
      tableNumber: 'T9',
      customerNotes: 'No onion, serve starters first',
      createdBy: 'Admin',
      lines: [
        { dishId: 'dish-steamed-rice', qty: 1 }, // Pre-Cooked (30s)
        { dishId: 'dish-chicken-65', qty: 1 }, // Starters (180s)
        { dishId: 'dish-ghee-roast', qty: 1 }, // Main (150s)
      ],
    },
    '2026-12-20T12:00:00.000Z',
  );

  const ticket = bucket.tickets[0];
  assert.equal(ticket.plateColorName, 'Lavender Purple');
  assert.equal(ticket.plateColorHex, '#7C3AED');

  // Expo mismatch warning when wrong colour plate presented
  const mismatchCheck = checkExpoPlateColorMismatch(ticket, 'Blue');
  assert.equal(mismatchCheck.mismatch, true);
  assert.match(mismatchCheck.message ?? '', /Expected Lavender Purple plate, got Blue/i);

  const failedVerify = verifyTicketExpo(bucket, ticket.id, 'Blue', 'Admin');
  assert.equal(failedVerify.ok, false);
  assert.equal(failedVerify.mismatch, true);

  const goodVerify = verifyTicketExpo(failedVerify.bucket, ticket.id, 'Lavender Purple', 'Admin');
  assert.equal(goodVerify.ok, true);
  assert.equal(goodVerify.mismatch, false);

  // Sorted Paper KOT includes bound plate colour, customer notes, and station/category sort
  const paper = formatSortedPaperKot(ticket);
  assert.match(paper.text, /PLATE COLOUR: LAVENDER PURPLE/);
  assert.match(paper.text, /NOTE: No onion, serve starters first/);
  assert.equal(paper.sortedItems[0].category, 'Main'); // Main station sorts before Starters alphabetically

  // Cook auto-balance picks least loaded cook
  const sug = buildSmartScheduleSuggestions(goodVerify.bucket)[0];
  const cookFirst = assignBalancedCook(goodVerify.bucket, sug.displayId);
  assert.ok(cookFirst);
  const started = startKotBatch(goodVerify.bucket, sug, 'Admin', cookFirst.id);
  const cookSecond = assignBalancedCook(started.bucket, sug.displayId);
  assert.ok(cookSecond);
  assert.notEqual(cookSecond.id, cookFirst.id);
});

test('Keyboard & Gamepad/Joystick adapter maps controls cleanly with rising-edge trigger', () => {
  assert.equal(mapKeyboardEventToKotAction({ key: 'ArrowDown' }), 'NAV_NEXT');
  assert.equal(mapKeyboardEventToKotAction({ key: 'Enter' }), 'START_SELECTED');
  assert.equal(mapKeyboardEventToKotAction({ key: 'd' }), 'DONE_SELECTED');
  assert.equal(mapKeyboardEventToKotAction({ key: 't' }), 'TAKE_ORDER_PULL');
  assert.equal(
    mapKeyboardEventToKotAction({ key: 'd', target: { tagName: 'INPUT' } }),
    null,
    'shortcuts must ignore typing inside form inputs',
  );

  // Gamepad rising-edge check
  const padPressed = {
    index: 0,
    id: 'Arcade Controller',
    connected: true,
    buttons: Array.from({ length: 16 }, (_, idx) => ({ pressed: idx === 0 })),
    axes: [0, 0],
  };
  const poll1 = pollGamepadActions(padPressed, []);
  assert.deepEqual(poll1.actions, ['START_SELECTED']);

  // Holding the same button next frame does not re-fire
  const pollHeld = pollGamepadActions(padPressed, poll1.nextButtonsState);
  assert.deepEqual(pollHeld.actions, []);
});
