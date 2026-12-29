import assert from 'node:assert/strict';
import test from 'node:test';
import { ADDONS_CATALOG, createInitialPlatformState } from '../data/platformSeed';
import {
  KOT_BUCKET_KEY_PREFIX,
  createDefaultKotBucket,
  loadKotBucket,
  saveKotBucket,
} from '../services/kotStore';
import { MemoryStorage } from '../repositories/localBillingRepository';
import { CompletedBill } from '../types/billing';
import { ManagedProduct } from '../types/inventory';
import { KotBusinessBucket } from '../types/kot';
import { AddonId } from '../types/platform';
import { hashStaffPinWebCrypto } from './kotCrypto';
import {
  addKotDishCategory,
  assignBalancedCook,
  authenticateKotLocalStaff,
  buildNumberedKitchenQueue,
  buildSmartScheduleSuggestions,
  checkExpoPlateColorMismatch,
  closeTableAllSeatsToCashierHold,
  closeTableSeatToCashierHold,
  completeKotBatch,
  createKotLocalStaffAccount,
  createKotTicketFromOrder,
  createValidatedDishMaster,
  deductStockForKotLines,
  deleteDishMasterWithCascade,
  deleteKotDishCategory,
  editDishMasterWithProductSync,
  findUnconfiguredMenuDishes,
  formatSortedPaperKot,
  getCooktopSlotUsage,
  getKotWaitTimerState,
  getPrinterRoutingForTicket,
  getTableSeatSlots,
  isParcelKotAllowed,
  markKotTicketReprinted,
  moveKotItemToWaitingList,
  overrideSchedulerSuggestion,
  pullKotItemToDisplay,
  renameKotDishCategory,
  resolveEmailLinkedSubAccountPrompt,
  resolveKitchenMasterDisplaySetup,
  restoreKotItemFromWaitingList,
  sendParcelCartToKitchen,
  sendSeatOrderToKitchen,
  skipSchedulerSuggestion,
  startKotBatch,
  syncCookCount,
  toggleDishSoldOutWithSync,
  transferSeatOrders,
  transferStoreRoomToKitchenStock,
  triggerShortcutStartByNumber,
  updateDishMasterDetails,
  upsertKotDishFromProduct,
  verifyTicketExpo,
  voidKotTicketOrItem,
} from './kotScheduler';
import { mapKeyboardEventToKotAction, pollGamepadActions } from './kotInputAdapter';
import {
  LocalKotTransportAdapter,
  ParkedPhase2HotelAdapter,
  createDefaultPhase2HotelFlags,
} from './kotTransportAdapter';
import { isProductBlockedFromBilling } from './purchaseBillLogic';
import { canAccessShopView, getVisibleShopNavIds, isKotSchedulerAllowed } from './shopGating';

/** Test-only fixture seeding dishes explicitly (production stores start with ZERO default dishes). */
function createSeededKotTestBucket(businessId: string): KotBusinessBucket {
  const base = createDefaultKotBucket(businessId);
  return {
    ...base,
    dishes: [
      { id: 'dish-plain-dosa', name: 'Plain Dosa', shortCode: 'DOSA', category: 'Main', rate: 60, taxRate: 5, cookTimeSec: 120, prepBufferSec: 20, station: 'Main', cooktopId: 'cooktop-tawa', batchUnitsPerSlot: 2 },
      { id: 'dish-ghee-roast', name: 'Ghee Roast', shortCode: 'GROAST', category: 'Main', rate: 90, taxRate: 5, cookTimeSec: 150, prepBufferSec: 20, station: 'Main', cooktopId: 'cooktop-tawa', batchUnitsPerSlot: 2 },
      { id: 'dish-chapathi', name: 'Chapathi Set', shortCode: 'CHAP', category: 'Side', rate: 70, taxRate: 5, cookTimeSec: 90, prepBufferSec: 15, station: 'Side', cooktopId: 'cooktop-side', batchUnitsPerSlot: 2 },
      { id: 'dish-parotta', name: 'Madurai Bun Parotta', shortCode: 'PARO', category: 'Side', rate: 50, taxRate: 5, cookTimeSec: 110, prepBufferSec: 20, station: 'Side', cooktopId: 'cooktop-side', batchUnitsPerSlot: 2 },
      { id: 'dish-chicken-65', name: 'Chicken 65 Starter', shortCode: 'C65', category: 'Starters', rate: 180, taxRate: 5, cookTimeSec: 180, prepBufferSec: 30, station: 'Starters', cooktopId: 'cooktop-starter', batchUnitsPerSlot: 3 },
      { id: 'dish-pepper-gravy', name: 'Pepper Chicken Gravy', shortCode: 'PGRV', category: 'Gravy', rate: 210, taxRate: 5, cookTimeSec: 140, prepBufferSec: 20, station: 'Main', cooktopId: 'cooktop-tawa', batchUnitsPerSlot: 2 },
      { id: 'dish-steamed-rice', name: 'Steamed Rice (Pre-Cooked)', shortCode: 'RICE', category: 'Pre-Cooked', rate: 50, taxRate: 5, cookTimeSec: 30, prepBufferSec: 15, station: 'Main', cooktopId: 'cooktop-tawa', batchUnitsPerSlot: 4 },
    ],
  };
}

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
    createSeededKotTestBucket('biz_with_gst'),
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
  let bucket = createSeededKotTestBucket('biz_rest');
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
  let bucket = createSeededKotTestBucket('biz_rest');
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
  let bucket = createSeededKotTestBucket('biz_rest');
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
  let bucket = createSeededKotTestBucket('biz_rest');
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

test('Unlimited local sub-account creation, role routing, and business isolation', () => {
  const platform = createInitialPlatformState();
  const restStore = platform.stores.find((s) => s.id === 'store-murugan-kitchen')!;
  const bizId = restStore.businessUnits[0].businessId;
  let bucket = createDefaultKotBucket(bizId);

  // Create 5 Table Servants (beyond typical 1-cashier limit) + 2 Kitchen Masters
  for (let i = 1; i <= 5; i++) {
    const res = createKotLocalStaffAccount(
      bucket,
      {
        name: `Servant ${i}`,
        pinOrPassword: `100${i}`,
        role: 'table_servant',
        servantBillingStyle: i % 2 === 0 ? 'numeric' : 'touch',
      },
      'Admin',
    );
    assert.equal(res.ok, true);
    bucket = res.bucket;
  }

  for (let j = 1; j <= 2; j++) {
    const res = createKotLocalStaffAccount(
      bucket,
      {
        name: `Master ${j}`,
        pinOrPassword: `200${j}`,
        role: 'kitchen_master',
        assignedDisplayIds: ['disp-main', 'disp-side'],
      },
      'Admin',
    );
    assert.equal(res.ok, true);
    bucket = res.bucket;
  }

  assert.equal(bucket.staffAccounts.length, 7);

  const authServant4 = authenticateKotLocalStaff({
    stores: platform.stores,
    identifier: 'Servant 4',
    pinOrPassword: '1004',
    bucketsByBusinessId: { [bizId]: bucket },
  });
  assert.equal(authServant4.ok, true);
  assert.equal(authServant4.account?.role, 'table_servant');
  assert.equal(authServant4.account?.servantBillingStyle, 'numeric');
  assert.equal(authServant4.businessId, bizId);

  const authMaster2 = authenticateKotLocalStaff({
    stores: platform.stores,
    identifier: 'master2',
    pinOrPassword: '2002',
    bucketsByBusinessId: { [bizId]: bucket },
  });
  assert.equal(authMaster2.ok, true);
  assert.equal(authMaster2.account?.role, 'kitchen_master');

  const wrongPin = authenticateKotLocalStaff({
    stores: platform.stores,
    identifier: 'Servant 4',
    pinOrPassword: '9999',
    bucketsByBusinessId: { [bizId]: bucket },
  });
  assert.equal(wrongPin.ok, false);
});

test('Per-table sub-seat slots (A-1..A-6), independent reorders while Open, and Close pushes ONLY that seat to Cashier Hold Line', () => {
  let bucket = createSeededKotTestBucket('biz-ks-restaurant');
  bucket = {
    ...bucket,
    tablePlates: [
      ...bucket.tablePlates,
      {
        tableNumber: 'A',
        tableLabel: 'Table A',
        seatCount: 6,
        plateColorName: 'Cobalt Blue',
        plateColorHex: '#2563EB',
      },
    ],
  };

  const tableA = bucket.tablePlates.find((t) => t.tableNumber === 'A')!;
  const seats = getTableSeatSlots(tableA);
  assert.equal(seats.length, 6);
  assert.deepEqual(
    seats.map((s) => s.seatLabel),
    ['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6'],
  );

  // Seat A-1 initial order
  const order1 = sendSeatOrderToKitchen(bucket, {
    tableNumber: 'A',
    seatNumber: 1,
    lines: [{ dishId: 'dish-plain-dosa', qty: 2 }],
    customerNotes: 'Crispy roast',
    actorName: 'Servant 1',
  });
  assert.equal(order1.ok, true);
  bucket = order1.bucket;
  assert.equal(order1.ticket?.seatLabel, 'A-1');
  assert.equal(order1.ticket?.plateColorName, 'Cobalt Blue');

  // Seat A-1 reorder while Open
  const reorder1 = sendSeatOrderToKitchen(bucket, {
    tableNumber: 'A',
    seatNumber: 1,
    lines: [{ dishId: 'dish-chapathi', qty: 1 }],
    actorName: 'Servant 1',
  });
  assert.equal(reorder1.ok, true);
  bucket = reorder1.bucket;

  // Seat A-2 opens independently on the same table A
  const order2 = sendSeatOrderToKitchen(bucket, {
    tableNumber: 'A',
    seatNumber: 2,
    lines: [{ dishId: 'dish-chicken-65', qty: 1 }],
    actorName: 'Servant 2',
  });
  assert.equal(order2.ok, true);
  bucket = order2.bucket;
  assert.equal(bucket.seatSessions.filter((s) => s.status === 'open').length, 2);

  // Close ONLY Seat A-1 -> sends complete accumulated order (2 Dosa + 1 Chapathi) to Cashier Hold Line
  const closedA1 = closeTableSeatToCashierHold(bucket, {
    tableNumber: 'A',
    seatNumber: 1,
    actorName: 'Servant 1',
  });
  assert.equal(closedA1.ok, true);
  assert.equal(closedA1.closedSeatLabel, 'A-1');
  assert.ok(closedA1.heldBill);
  assert.equal(closedA1.heldBill.businessId, 'biz-ks-restaurant');
  assert.match(closedA1.heldBill.label, /A-1/);
  assert.match(closedA1.heldBill.label, /Cobalt Blue/);
  assert.equal(closedA1.heldBill.items.length, 2);
  assert.equal(closedA1.heldBill.items[0].qty, 2);
  assert.equal(closedA1.heldBill.items[1].qty, 1);

  // Seat A-2 stays OPEN on the same table!
  const remainingOpen = closedA1.bucket.seatSessions.filter((s) => s.status === 'open');
  assert.equal(remainingOpen.length, 1);
  assert.equal(remainingOpen[0].seatLabel, 'A-2');
});

test('Kitchen Master Main + Mini 2nd Display swap and number shortcut (1, 2, 3 + Enter) start cooking', () => {
  let bucket = createSeededKotTestBucket('biz_rest');
  bucket = {
    ...bucket,
    settings: {
      ...bucket.settings,
      enableDisplayInterchange: true,
      primaryDisplayId: 'disp-main',
      secondaryDisplayId: 'disp-side',
    },
  };

  // Multi-display layout shows Main + compact 2nd Display
  const layoutInitial = resolveKitchenMasterDisplaySetup(
    bucket,
    ['disp-main', 'disp-side'],
    'disp-main',
    'disp-side',
  );
  assert.equal(layoutInitial.mode, 'dual_interchange');
  assert.equal(layoutInitial.mainDisplay.id, 'disp-main');
  assert.equal(layoutInitial.secondaryDisplay?.id, 'disp-side');

  // Clicking mini 2nd Display swaps them
  const layoutSwapped = resolveKitchenMasterDisplaySetup(
    bucket,
    ['disp-main', 'disp-side'],
    'disp-side',
    'disp-main',
  );
  assert.equal(layoutSwapped.mode, 'dual_interchange');
  assert.equal(layoutSwapped.mainDisplay.id, 'disp-side');
  assert.equal(layoutSwapped.secondaryDisplay?.id, 'disp-main');

  // Create tickets with 3 Main items -> visible number shortcuts 1, 2, 3
  bucket = createKotTicketFromOrder(bucket, {
    tableNumber: 'T1',
    createdBy: 'Servant 1',
    lines: [
      { dishId: 'dish-plain-dosa', qty: 1 },
      { dishId: 'dish-ghee-roast', qty: 1 },
      { dishId: 'dish-pepper-gravy', qty: 1 },
    ],
  });

  const queueBefore = buildNumberedKitchenQueue(bucket, 'disp-main');
  assert.deepEqual(
    queueBefore.map((q) => q.shortcutNumber),
    [1, 2, 3],
  );

  // Pressing "2" + "Enter" starts item #2 (Ghee Roast) immediately and locks 1 Tawa slot!
  const started2 = triggerShortcutStartByNumber(bucket, 'disp-main', 2, 'Master 1');
  assert.equal(started2.ok, true);
  assert.equal(started2.matchedItem?.item.dishId, 'dish-ghee-roast');

  const tawaUsage = getCooktopSlotUsage(started2.bucket, 'cooktop-tawa');
  assert.equal(tawaUsage.lockedSlots, 1);

  const queueAfter = buildNumberedKitchenQueue(started2.bucket, 'disp-main');
  const gheeItem = queueAfter.find((q) => q.item.dishId === 'dish-ghee-roast')!;
  assert.equal(gheeItem.item.status, 'in_progress');
  assert.equal(gheeItem.shortcutNumber, null);
});

test('Expired/suspended store blocks KOT local login, preferredBusinessId prevents cross-store collisions, and PINs are salted Web Crypto hashes', async () => {
  const platform = createInitialPlatformState(new Date('2026-12-20T00:00:00Z'));
  const activeRestStore = platform.stores.find((s) => s.id === 'store-murugan-kitchen')!;
  const expiredStore = {
    ...platform.stores.find((s) => s.id === 'store-madurai-expired')!,
    enabledAddons: ['kot_scheduler' as const],
  };

  const bizActive = activeRestStore.businessUnits[0].businessId;
  const bizExpired = expiredStore.businessUnits[0].businessId;

  const mem = new MemoryStorage();

  // Create identical Name + PIN across two different stores/businesses
  const activeAccRes = createKotLocalStaffAccount(
    createDefaultKotBucket(bizActive),
    { name: 'Raju', pinOrPassword: '4321', role: 'table_servant', servantBillingStyle: 'touch' },
    'Admin',
  );
  const expiredAccRes = createKotLocalStaffAccount(
    createDefaultKotBucket(bizExpired),
    { name: 'Raju', pinOrPassword: '4321', role: 'kitchen_master' },
    'Admin',
  );

  // Also test same PIN has distinct per-record salt & hash and Web Crypto digest matches
  assert.ok(activeAccRes.account!.pinSalt && activeAccRes.account!.pinHash);
  assert.notEqual(activeAccRes.account!.pinSalt, expiredAccRes.account!.pinSalt);
  assert.notEqual(activeAccRes.account!.pinHash, expiredAccRes.account!.pinHash);
  assert.equal(activeAccRes.account!.pinOrPassword, undefined);

  const webCryptoDigest = await hashStaffPinWebCrypto('4321', activeAccRes.account!.pinSalt);
  assert.equal(webCryptoDigest, activeAccRes.account!.pinHash);

  saveKotBucket(bizActive, activeAccRes.bucket, mem);
  saveKotBucket(bizExpired, expiredAccRes.bucket, mem);

  // Raw persisted JSON must contain zero plain-text PIN
  const rawStored = mem.getItem(`${KOT_BUCKET_KEY_PREFIX}:${bizActive}`) ?? '';
  assert.equal(rawStored.includes('4321'), false);

  // Expired store login is strictly blocked even with valid PIN & kot_scheduler enabled
  const blockedExpired = authenticateKotLocalStaff({
    stores: [activeRestStore, expiredStore],
    identifier: 'raju',
    pinOrPassword: '4321',
    preferredBusinessId: bizExpired,
    storage: mem,
    referenceDate: new Date('2026-12-20T00:00:00Z'),
  });
  assert.equal(blockedExpired.ok, false);
  assert.equal(blockedExpired.blockedReason, 'licence_expired');

  // Scoping by preferredBusinessId / shopEmail resolves exact business cleanly with no collision
  const scopedLogin = authenticateKotLocalStaff({
    stores: [expiredStore, activeRestStore],
    identifier: 'raju',
    pinOrPassword: '4321',
    preferredBusinessId: bizActive,
    shopEmail: activeRestStore.ownerEmail,
    storage: mem,
    referenceDate: new Date('2026-12-20T00:00:00Z'),
  });
  assert.equal(scopedLogin.ok, true);
  assert.equal(scopedLogin.businessId, bizActive);
  assert.equal(scopedLogin.account?.role, 'table_servant');
});

test('Menu cook-time validation/onboarding and configurable Deduct stock on KOT toggle (default OFF)', () => {
  let bucket = createDefaultKotBucket('biz_rest');
  assert.equal(bucket.settings.deductStockOnKot, false);

  const badDish = createValidatedDishMaster({ name: 'New Dish', category: 'Main', cookTimeSec: 0 });
  assert.equal(badDish.ok, false);
  const goodDish = createValidatedDishMaster({
    productId: 'prod-biryani',
    name: 'Mutton Biryani',
    shortCode: 'MBIR',
    category: 'Main',
    cookTimeSec: 300,
    rate: 280,
  });
  assert.equal(goodDish.ok, true);
  bucket = { ...bucket, dishes: [...bucket.dishes, goodDish.dish!] };

  const sampleItems: ManagedProduct[] = [
    {
      id: 'prod-biryani',
      businessId: 'biz_rest',
      plu: '201',
      shortcutCode: 'MBIR',
      sku: 'MBIR-1',
      barcode: '8901234',
      name: 'Mutton Biryani',
      shortName: 'Mutton Biryani',
      tamilName: 'மட்டன் பிரியாணி',
      categoryId: 'cat-main',
      price: 280,
      taxRate: 5,
      unit: 'plate',
      stock: 20,
      minStock: 5,
      purchasePrice: 140,
      brand: 'KS Kitchen',
      rackNumber: 'K1',
      marginType: 'percent',
      marginValue: 50,
      gstMode: 'exclusive',
      description: 'Signature Mutton Biryani',
      status: 'active',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
      sellable: true,
      trackStock: true,
      sellMode: 'direct',
    },
    {
      id: 'prod-unconfigured',
      businessId: 'biz_rest',
      plu: '202',
      shortcutCode: 'JCE',
      sku: 'JCE-1',
      barcode: '8901235',
      name: 'Fresh Lime Juice',
      shortName: 'Fresh Lime Juice',
      tamilName: 'எலுமிச்சை ஜூஸ்',
      categoryId: 'cat-side',
      price: 40,
      taxRate: 5,
      unit: 'glass',
      stock: 10,
      minStock: 2,
      purchasePrice: 10,
      brand: 'KS Kitchen',
      rackNumber: 'J1',
      marginType: 'percent',
      marginValue: 50,
      gstMode: 'exclusive',
      description: 'Fresh Lime Juice',
      status: 'active',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
      sellable: true,
      trackStock: true,
      sellMode: 'direct',
    },
  ];

  // Unconfigured item detected for Menu Onboarding prompt
  const unconfigured = findUnconfiguredMenuDishes(bucket, sampleItems);
  assert.equal(unconfigured.length, 1);
  assert.equal(unconfigured[0].id, 'prod-unconfigured');

  bucket = createKotTicketFromOrder(bucket, {
    tableNumber: 'T1',
    createdBy: 'Servant 1',
    lines: [{ dishId: goodDish.dish!.id, qty: 3 }],
  });
  const kotTicket = bucket.tickets[0];

  // When deductStockOnKot is OFF (default), KOT send leaves stock untouched at 20
  const offResult = deductStockForKotLines({
    bucket,
    ticket: kotTicket,
    items: sampleItems,
    movements: [],
    actorName: 'Servant 1',
  });
  assert.equal(offResult.deducted, false);
  assert.equal(offResult.items[0].stock, 20);

  // When Admin flips deductStockOnKot ON, KOT send immediately deducts 3 -> 17
  const onBucket: typeof bucket = {
    ...bucket,
    settings: { ...bucket.settings, deductStockOnKot: true },
  };
  const onResult = deductStockForKotLines({
    bucket: onBucket,
    ticket: kotTicket,
    items: sampleItems,
    movements: [],
    actorName: 'Servant 1',
  });
  assert.equal(onResult.deducted, true);
  assert.equal(onResult.items[0].stock, 17);
});

test('Advisory Scheduler Skip, Override & Later Waiting List + KOT Void + Hotel features + Wait Timer colors', () => {
  let bucket = createSeededKotTestBucket('biz_rest');
  bucket = {
    ...bucket,
    cooktops: bucket.cooktops.map((c) =>
      c.id === 'cooktop-tawa' ? { ...c, totalSlots: 1 } : c,
    ),
  };

  bucket = createKotTicketFromOrder(
    bucket,
    {
      tableNumber: 'T1',
      orderType: 'parcel',
      tokenNumber: 'P-99',
      createdBy: 'Servant 1',
      lines: [
        { dishId: 'dish-plain-dosa', qty: 1, modifiers: ['Less spicy'], note: 'Pack chutney separately' },
        { dishId: 'dish-ghee-roast', qty: 1 },
      ],
    },
    '2026-12-20T10:00:00.000Z',
  );

  const nowMs = Date.parse('2026-12-20T10:12:00.000Z');
  // Wait timer thresholds: 0-5m Green, 5-10m Amber, 10m+ Red
  assert.equal(getKotWaitTimerState('2026-12-20T10:09:00.000Z', nowMs).band, 'green'); // 3m
  assert.equal(getKotWaitTimerState('2026-12-20T10:05:30.000Z', nowMs).band, 'amber'); // 6.5m
  assert.equal(getKotWaitTimerState('2026-12-20T10:00:00.000Z', nowMs).band, 'red'); // 12m

  const ticket = bucket.tickets[0];
  const itemDosa = ticket.items[0];
  const itemGhee = ticket.items[1];

  // Category-wise kitchen printer routing + reprint count
  const routes = getPrinterRoutingForTicket(ticket, bucket);
  assert.equal(routes[0].printerName, 'Main Kitchen Printer');
  bucket = markKotTicketReprinted(bucket, ticket.id, 'Master 1');
  assert.equal(bucket.tickets[0].reprintCount, 1);

  // Move Ghee Roast to Later Waiting List -> disappears from scheduler suggestions until restored
  bucket = moveKotItemToWaitingList(bucket, itemGhee.id, 'Master 1');
  const sugsWithWaiting = buildSmartScheduleSuggestions(bucket, nowMs);
  assert.equal(sugsWithWaiting.some((s) => s.entries.some((e) => e.ticketItemId === itemGhee.id)), false);

  bucket = restoreKotItemFromWaitingList(bucket, itemGhee.id, 'Master 1');
  const sugsRestored = buildSmartScheduleSuggestions(bucket, nowMs);
  assert.equal(sugsRestored.some((s) => s.entries.some((e) => e.ticketItemId === itemGhee.id)), true);

  // Skip suggestion hides advisory cleanly; Override forces busy cooktop cleanly
  const dosaSug = sugsRestored.find((s) => s.entries.some((e) => e.ticketItemId === itemDosa.id))!;
  const gheeSug = sugsRestored.find((s) => s.entries.some((e) => e.ticketItemId === itemGhee.id))!;

  const skippedBucket = skipSchedulerSuggestion(bucket, dosaSug.id, 'Master 1');
  assert.equal(
    buildSmartScheduleSuggestions(skippedBucket, nowMs).some((s) => s.id === dosaSug.id),
    false,
  );

  // Lock 1/1 tawa slot with dosaSug, then force override with gheeSug
  const started = startKotBatch(bucket, dosaSug, 'Master 1');
  assert.equal(started.ok, true);
  const overridden = overrideSchedulerSuggestion(started.bucket, gheeSug, 'Master 1');
  assert.equal(overridden.ok, true);
  assert.equal(overridden.batch?.overridden, true);
  assert.ok(overridden.bucket.auditLogs.some((a) => a.action === 'scheduler_override'));
  bucket = overridden.bucket;

  // Void KOT requires reason & permitted role, releases slot, writes kot_voided audit log
  const cashierVoidBlocked = voidKotTicketOrItem(bucket, {
    ticketId: ticket.id,
    reason: 'Wrong click',
    actorRole: 'table_servant',
    actorName: 'Servant 1',
  });
  assert.equal(cashierVoidBlocked.ok, false);

  const voidOk = voidKotTicketOrItem(bucket, {
    ticketId: ticket.id,
    reason: 'Guest cancelled parcel',
    actorRole: 'kitchen_master',
    actorName: 'Master 1',
  });
  assert.equal(voidOk.ok, true);
  assert.equal(voidOk.bucket.tickets[0].voided, true);
  assert.ok(voidOk.bucket.auditLogs.some((a) => a.action === 'kot_voided'));
  assert.equal(getCooktopSlotUsage(voidOk.bucket, 'cooktop-tawa').lockedSlots, 0);

  // Seat Transfer + Split Bill (per_seat vs combined_table)
  let seatBucket = createSeededKotTestBucket('biz_rest');
  seatBucket = sendSeatOrderToKitchen(seatBucket, {
    tableNumber: 'T1',
    seatNumber: 1,
    lines: [{ dishId: 'dish-plain-dosa', qty: 1 }],
    actorName: 'Servant 1',
  }).bucket;
  seatBucket = sendSeatOrderToKitchen(seatBucket, {
    tableNumber: 'T1',
    seatNumber: 2,
    lines: [{ dishId: 'dish-chapathi', qty: 2 }],
    actorName: 'Servant 1',
  }).bucket;
  const xfer = transferSeatOrders(seatBucket, {
    fromTable: 'T1',
    fromSeat: 2,
    toTable: 'T2',
    toSeat: 1,
    actorName: 'Servant 1',
  });
  assert.equal(xfer.ok, true);
  const splitClose = closeTableAllSeatsToCashierHold(seatBucket, {
    tableNumber: 'T1',
    splitMode: 'per_seat',
    actorName: 'Servant 1',
  });
  assert.equal(splitClose.ok, true);
  assert.equal(splitClose.heldBills.length, 2);
});

test('Editable default categories: rename, add, reassign dish without altering GST/rate, delete', () => {
  let bucket = createSeededKotTestBucket('biz_gst');
  const dosaBefore = bucket.dishes.find((d) => d.id === 'dish-plain-dosa')!;
  assert.equal(dosaBefore.rate, 60);
  assert.equal(dosaBefore.taxRate, 5);

  // Add custom category
  const added = addKotDishCategory(bucket, 'Beverages', 'Shop Admin');
  assert.equal(added.ok, true);
  assert.ok(added.bucket.dishCategories.includes('Beverages'));
  bucket = added.bucket;

  // Rename default category 'Main' -> 'Tiffin Main' updates categories, dishes, and printer routing
  const renamed = renameKotDishCategory(bucket, {
    oldName: 'Main',
    newName: 'Tiffin Main',
    actorName: 'Shop Admin',
  });
  assert.equal(renamed.ok, true);
  assert.equal(renamed.bucket.dishCategories.includes('Main'), false);
  assert.equal(renamed.bucket.dishCategories.includes('Tiffin Main'), true);
  const dosaAfterRename = renamed.bucket.dishes.find((d) => d.id === 'dish-plain-dosa')!;
  assert.equal(dosaAfterRename.category, 'Tiffin Main');
  assert.equal(dosaAfterRename.rate, 60);
  assert.equal(dosaAfterRename.taxRate, 5);
  assert.equal(renamed.bucket.settings.stationPrinters?.['Tiffin Main'], 'Main Kitchen Printer');
  bucket = renamed.bucket;

  // Reassign existing item's category cleanly
  bucket = updateDishMasterDetails(bucket, 'dish-plain-dosa', { category: 'Beverages' });
  assert.equal(
    bucket.dishes.find((d) => d.id === 'dish-plain-dosa')?.category,
    'Beverages',
  );

  // Delete default 'Starters' and reassign its dishes to 'Beverages'
  const deleted = deleteKotDishCategory(bucket, {
    categoryName: 'Starters',
    reassignToCategory: 'Beverages',
    actorName: 'Shop Admin',
  });
  assert.equal(deleted.ok, true);
  assert.equal(deleted.bucket.dishCategories.includes('Starters'), false);
  assert.ok(
    deleted.bucket.dishes
      .filter((d) => d.id === 'dish-gobi-65' || d.id === 'dish-paneer-tikka')
      .every((d) => d.category === 'Beverages'),
  );
});

test('Email-linked local sub-account login gate, Store Keeper role, and expired licence block', () => {
  const storeMem = new MemoryStorage();
  const state = createInitialPlatformState();
  const targetStore = state.stores.find((s) => !s.isInternalCompanyStore)!;
  const bizId = targetStore.businessUnits[0].businessId;
  const storeWithKot = {
    ...targetStore,
    ownerEmail: 'kitchen@demo.com',
    enabledAddons: Array.from(
      new Set<AddonId>([...targetStore.enabledAddons, 'kot_scheduler']),
    ),
    licence: { ...targetStore.licence, mode: 'yearly' as const, endDate: '2099-12-31' },
  };

  let bucket = createDefaultKotBucket(bizId);
  bucket = createKotLocalStaffAccount(
    bucket,
    {
      name: 'Ravi Keeper',
      pinOrPassword: '4321',
      role: 'store_keeper',
      linkedShopEmail: 'Kitchen@Demo.com',
    },
    'Shop Admin',
  ).bucket;
  bucket = createKotLocalStaffAccount(
    bucket,
    {
      name: 'Mani Servant',
      pinOrPassword: '1111',
      role: 'table_servant',
      linkedShopEmail: 'other@demo.com',
    },
    'Shop Admin',
  ).bucket;
  saveKotBucket(bizId, bucket, storeMem);

  // Gate prompts only accounts matching the signed-in email
  const promptMatch = resolveEmailLinkedSubAccountPrompt({
    store: storeWithKot,
    shopEmail: 'kitchen@demo.com',
    bucket,
  });
  assert.equal(promptMatch.shouldPrompt, true);
  assert.equal(promptMatch.accounts.length, 1);
  assert.equal(promptMatch.accounts[0].role, 'store_keeper');

  // Authenticating Store Keeper with linked email succeeds
  const authOk = authenticateKotLocalStaff({
    stores: [storeWithKot],
    identifier: 'Ravi Keeper',
    pinOrPassword: '4321',
    shopEmail: 'kitchen@demo.com',
    preferredBusinessId: bizId,
    storage: storeMem,
  });
  assert.equal(authOk.ok, true);
  assert.equal(authOk.account?.role, 'store_keeper');

  // Mismatched linkedShopEmail rejects Store Keeper login even with right PIN
  const authWrongEmail = authenticateKotLocalStaff({
    stores: [storeWithKot],
    identifier: 'Ravi Keeper',
    pinOrPassword: '4321',
    shopEmail: 'someoneelse@demo.com',
    preferredBusinessId: bizId,
    storage: storeMem,
  });
  assert.equal(authWrongEmail.ok, false);

  // Expired licence blocks prompt gate
  const expiredStore = {
    ...storeWithKot,
    licence: { ...storeWithKot.licence, endDate: '2020-01-01' },
  };
  const promptExpired = resolveEmailLinkedSubAccountPrompt({
    store: expiredStore,
    shopEmail: 'kitchen@demo.com',
    bucket,
    referenceDate: '2026-12-21',
  });
  assert.equal(promptExpired.shouldPrompt, false);
  assert.equal(promptExpired.blockedByLicence, true);
});

test('Raw material toggle requires rawMaterialIds when ON and allows skipping when OFF', () => {
  const baseBucket = createDefaultKotBucket('biz_hotel');

  // Default OFF -> creating dish without raw materials succeeds
  const freeResult = createValidatedDishMaster(
    {
      name: 'Curd Rice',
      category: 'Main',
      cookTimeSec: 180,
      rate: 70,
    },
    {
      allowedCategories: baseBucket.dishCategories,
      requireRawMaterialForMenuItems: false,
    },
  );
  assert.equal(freeResult.ok, true);
  assert.equal(freeResult.dish?.name, 'Curd Rice');

  // Toggle ON -> creating dish without rawMaterialIds is blocked
  const bucketWithToggle = {
    ...baseBucket,
    settings: { ...baseBucket.settings, requireRawMaterialForMenuItems: true },
  };
  const blockedResult = createValidatedDishMaster(
    {
      name: 'Pongal',
      category: 'Main',
      cookTimeSec: 240,
      rate: 80,
    },
    {
      allowedCategories: bucketWithToggle.dishCategories,
      requireRawMaterialForMenuItems: bucketWithToggle.settings.requireRawMaterialForMenuItems,
    },
  );
  assert.equal(blockedResult.ok, false);
  assert.match(blockedResult.error ?? '', /raw material/i);

  // Providing rawMaterialIds succeeds
  const allowedResult = createValidatedDishMaster(
    {
      name: 'Pongal',
      category: 'Main',
      cookTimeSec: 240,
      rate: 80,
      rawMaterialIds: ['raw-rice-1', 'raw-dal-1'],
    },
    {
      allowedCategories: bucketWithToggle.dishCategories,
      requireRawMaterialForMenuItems: bucketWithToggle.settings.requireRawMaterialForMenuItems,
    },
  );
  assert.equal(allowedResult.ok, true);
  assert.deepEqual(allowedResult.dish?.rawMaterialIds, ['raw-rice-1', 'raw-dal-1']);
});

test('Store Keeper Store Room -> Kitchen Stock Room transfer updates balances & preserves business isolation', () => {
  const bizGst = createDefaultKotBucket('biz_with_gst');
  const bizNoGst = createDefaultKotBucket('biz_without_gst');

  const rawItemGst: ManagedProduct = {
    id: 'raw-oil-1',
    businessId: 'biz_with_gst',
    plu: '501',
    shortcutCode: 'OIL',
    sku: 'RAW-OIL-1',
    barcode: '890501',
    name: 'Sunflower Cooking Oil',
    shortName: 'Oil',
    tamilName: 'எண்ணெய்',
    categoryId: 'cat-raw',
    price: 150,
    taxRate: 5,
    unit: 'litre',
    stock: 25,
    minStock: 5,
    purchasePrice: 120,
    brand: 'Gold',
    rackNumber: 'SR-1',
    marginType: 'percent',
    marginValue: 10,
    gstMode: 'exclusive',
    description: 'Cooking oil',
    status: 'active',
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    sellable: false,
    trackStock: true,
    sellMode: 'direct',
  };

  // Unauthorized role (Table Servant) cannot transfer stock
  const servantBlocked = transferStoreRoomToKitchenStock({
    bucket: bizGst,
    items: [rawItemGst],
    movements: [],
    itemId: 'raw-oil-1',
    qty: 5,
    actorRole: 'table_servant',
    actorName: 'Servant 1',
  });
  assert.equal(servantBlocked.ok, false);

  // Store Keeper cannot pull another business unit's stock into without-GST kitchen
  const crossBizBlocked = transferStoreRoomToKitchenStock({
    bucket: bizNoGst,
    items: [rawItemGst],
    movements: [],
    itemId: 'raw-oil-1',
    qty: 5,
    actorRole: 'store_keeper',
    actorName: 'Ravi Keeper',
  });
  assert.equal(crossBizBlocked.ok, false);
  assert.equal(bizNoGst.kitchenStockBalances['raw-oil-1'], undefined);

  // Insufficient stock fails
  const lowStockFail = transferStoreRoomToKitchenStock({
    bucket: bizGst,
    items: [rawItemGst],
    movements: [],
    itemId: 'raw-oil-1',
    qty: 30,
    actorRole: 'store_keeper',
    actorName: 'Ravi Keeper',
  });
  assert.equal(lowStockFail.ok, false);

  // Valid Store Keeper transfer: 25 L Store Room -> 20 L Store Room + 5 L Kitchen Stock Room
  const okRes = transferStoreRoomToKitchenStock({
    bucket: bizGst,
    items: [rawItemGst],
    movements: [],
    itemId: 'raw-oil-1',
    qty: 5,
    actorRole: 'store_keeper',
    actorName: 'Ravi Keeper',
    note: 'Morning kitchen prep',
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.items[0].stock, 20);
  assert.equal(okRes.bucket.kitchenStockBalances['raw-oil-1'], 5);
  assert.equal(okRes.bucket.storeTransfers.length, 1);
  assert.equal(okRes.bucket.storeTransfers[0].fromRoom, 'Store Room');
  assert.equal(okRes.bucket.storeTransfers[0].toRoom, 'Kitchen Stock Room');
  assert.equal(okRes.movements.length, 1);
  assert.equal(okRes.movements[0].type, 'Stock Transfer');
  assert.equal(okRes.movements[0].changedQty, -5);
});

test('Stock-deduction idempotency: retrying KOT deduction never double-deducts', () => {
  let bucket = createSeededKotTestBucket('biz_idempotent');
  bucket = {
    ...bucket,
    settings: { ...bucket.settings, deductStockOnKot: true },
  };
  const dish = bucket.dishes.find((d) => d.id === 'dish-plain-dosa')!;
  const stockItems: ManagedProduct[] = [
    {
      id: dish.productId || 'prod-dosa',
      plu: '101',
      shortcutCode: dish.shortCode,
      sku: dish.shortCode,
      barcode: '890111',
      name: dish.name,
      shortName: dish.name,
      tamilName: dish.name,
      categoryId: 'cat-main',
      price: dish.rate ?? 60,
      taxRate: 5,
      unit: 'plate',
      stock: 20,
      minStock: 2,
      purchasePrice: 20,
      brand: 'KS',
      rackNumber: 'M1',
      marginType: 'percent',
      marginValue: 50,
      gstMode: 'exclusive',
      description: 'Plain Dosa',
      status: 'active',
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
      sellable: true,
      trackStock: true,
      sellMode: 'direct',
    },
  ];

  bucket = createKotTicketFromOrder(bucket, {
    tableNumber: 'T1',
    createdBy: 'Servant 1',
    stockDeductedOnKot: true,
    lines: [{ dishId: dish.id, qty: 3, modifiers: ['Allergy', 'Rush', 'Hold'] }],
  });
  const ticket = bucket.tickets[0];
  assert.deepEqual(ticket.items[0].modifiers, ['Allergy', 'Rush', 'Hold']);

  // First KOT stock deduction: 20 -> 17
  const first = deductStockForKotLines({
    bucket,
    ticket,
    items: stockItems,
    movements: [],
    actorName: 'Servant 1',
  });
  assert.equal(first.deducted, true);
  assert.equal(first.items[0].stock, 17);

  // Second / duplicate call for same KOT ticket: skipped idempotently, stays 17
  const second = deductStockForKotLines({
    bucket,
    ticket,
    items: first.items,
    movements: first.movements,
    actorName: 'Servant 1',
  });
  assert.equal(second.deducted, false);
  assert.equal(second.items[0].stock, 17);
  assert.equal(second.movements.length, first.movements.length);
});

test('Parcel -> Cashier -> Send to Kitchen is gated by KOT add-on and records Token & Paid/Pay-Later tags', () => {
  const state = createInitialPlatformState();
  const baseStore = state.stores.find((s) => !s.isInternalCompanyStore)!;

  // Store with kot_scheduler OFF -> blocked
  const storeOff = {
    ...baseStore,
    enabledAddons: baseStore.enabledAddons.filter((a) => a !== 'kot_scheduler'),
  };
  assert.equal(isParcelKotAllowed(storeOff), false);

  // Store with kot_scheduler ON & active licence -> allowed
  const storeOn = {
    ...baseStore,
    enabledAddons: Array.from(new Set<AddonId>([...baseStore.enabledAddons, 'kot_scheduler'])),
    licence: { ...baseStore.licence, mode: 'yearly' as const, endDate: '2099-12-31' },
  };
  assert.equal(isParcelKotAllowed(storeOn, '2026-12-21'), true);

  const bucket = createSeededKotTestBucket(storeOn.businessUnits[0].businessId);
  const parcelRes = sendParcelCartToKitchen(bucket, {
    lines: [
      {
        productId: 'dish-plain-dosa',
        plu: 'DOSA',
        shortcutCode: 'DOSA',
        sku: 'DOSA',
        barcode: '',
        name: 'Plain Dosa',
        shortName: 'Plain Dosa',
        categoryId: 'main',
        qty: 2,
        rate: 60,
        unit: 'plate',
        taxRate: 5,
        discountPercent: 0,
      },
    ],
    tokenOrBagNo: 'BAG-24',
    paymentStatus: 'pay_later',
    customerName: 'Arun',
    actorName: 'Cashier 1',
  });
  assert.equal(parcelRes.ok, true);
  assert.equal(parcelRes.ticket?.orderType, 'parcel');
  assert.equal(parcelRes.ticket?.tokenNumber, 'BAG-24');
  assert.equal(parcelRes.ticket?.paymentTag, 'pay_later');
  assert.ok(parcelRes.bucket.auditLogs.some((a) => a.action === 'kot_parcel_sent'));
});

test('No dummy/demo kitchen dishes auto-created on KOT enable; existing products convert cleanly without raw materials', () => {
  const mem = new MemoryStorage();
  const realBucket = loadKotBucket('biz_real_hotel_gst', mem);
  assert.equal(realBucket.dishes.length, 0, 'Real stores must start with ZERO demo kitchen dishes');

  const existingBottle: ManagedProduct = {
    id: 'prod-water',
    businessId: 'biz_real_hotel_gst',
    plu: '101',
    shortcutCode: 'WTR',
    sku: 'WTR-1L',
    barcode: '',
    name: 'Mineral Water 1L',
    shortName: 'Water 1L',
    tamilName: 'குடிநீர்',
    categoryId: 'beverages',
    price: 20,
    taxRate: 18,
    unit: 'Nos',
    stock: 100,
    minStock: 10,
    purchasePrice: 12,
    brand: 'Aquafina',
    rackNumber: 'B1',
    marginType: 'percent',
    marginValue: 20,
    gstMode: 'exclusive',
    description: 'Packaged bottle',
    status: 'active',
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
    notKotMenuItem: true,
  };

  const existingIdli: ManagedProduct = {
    ...existingBottle,
    id: 'prod-idli',
    plu: '102',
    shortcutCode: 'IDL',
    sku: 'IDL-2',
    name: 'Idli Set (2 Pcs)',
    shortName: 'Idli Set',
    tamilName: 'இட்லி',
    categoryId: 'main',
    price: 40,
    taxRate: 5,
    notKotMenuItem: false,
  };

  // Before marking, existing non-dismissed product appears in KOT onboarding list
  const pending = findUnconfiguredMenuDishes(realBucket, [existingBottle, existingIdli]);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].id, 'prod-idli');

  // Marking Idli as Menu Item with Category & Cook Time (zero raw materials) succeeds cleanly
  const markedIdli: ManagedProduct = {
    ...existingIdli,
    isMenuItem: true,
    kotCategory: 'Main',
    kotCookTimeSec: 90,
  };
  const synced = upsertKotDishFromProduct(realBucket, markedIdli);
  assert.equal(synced.ok, true);
  assert.equal(synced.bucket.dishes.length, 1);
  assert.equal(synced.bucket.dishes[0].productId, 'prod-idli');
  assert.equal(synced.bucket.dishes[0].category, 'Main');
  assert.equal(synced.bucket.dishes[0].cookTimeSec, 90);
  assert.equal(synced.bucket.dishes[0].taxRate, 5);
  assert.equal(findUnconfiguredMenuDishes(synced.bucket, [existingBottle, markedIdli]).length, 0);

  // Unchecking Is Menu Item removes it from KOT kitchen dishes cleanly
  const unmarked = upsertKotDishFromProduct(synced.bucket, {
    ...markedIdli,
    isMenuItem: false,
  });
  assert.equal(unmarked.ok, true);
  assert.equal(unmarked.bucket.dishes.length, 0);
});

test('Dishes Master: Edit syncs to product, Stop/Sold-Out blocks Servant & Cashier while keeping open KOTs/Hold intact, Delete cascades with historical-bill safeguard', () => {
  const prodDosa: ManagedProduct = {
    id: 'prod-masala-dosa',
    businessId: 'biz_hotel_gst',
    plu: '201',
    shortcutCode: 'MDOSA',
    sku: 'MD-1',
    barcode: '',
    name: 'Masala Dosa',
    shortName: 'Masala Dosa',
    tamilName: 'மசாலா தோசை',
    categoryId: 'main',
    price: 80,
    taxRate: 5,
    unit: 'Plate',
    stock: 20,
    minStock: 2,
    purchasePrice: 30,
    brand: 'Kitchen',
    rackNumber: 'K1',
    marginType: 'percent',
    marginValue: 50,
    gstMode: 'exclusive',
    description: 'Crispy dosa',
    status: 'active',
    createdAt: '2026-12-22',
    updatedAt: '2026-12-22',
    trackStock: false,
    sellable: true,
    sellMode: 'direct',
    isMenuItem: true,
    kotCategory: 'Main',
    kotCookTimeSec: 120,
  };

  const prodVada: ManagedProduct = {
    ...prodDosa,
    id: 'prod-vada',
    plu: '202',
    shortcutCode: 'VADA',
    sku: 'VD-1',
    name: 'Medu Vada',
    shortName: 'Medu Vada',
    tamilName: 'மெது வடை',
    price: 30,
    kotCategory: 'Starters',
    kotCookTimeSec: 90,
  };

  let bucket = createDefaultKotBucket('biz_hotel_gst');
  bucket = upsertKotDishFromProduct(bucket, prodDosa).bucket;
  bucket = upsertKotDishFromProduct(bucket, prodVada).bucket;
  let products = [prodDosa, prodVada];

  const dosaDishId = bucket.dishes.find((d) => d.productId === 'prod-masala-dosa')!.id;
  const vadaDishId = bucket.dishes.find((d) => d.productId === 'prod-vada')!.id;

  // 1. EDIT: Rename + change price + cook time + category -> syncs cleanly to product catalog
  const editRes = editDishMasterWithProductSync({
    bucket,
    products,
    dishId: dosaDishId,
    patch: {
      name: 'Ghee Masala Roast',
      shortCode: 'GMASALA',
      rate: 110,
      cookTimeSec: 160,
      category: 'Starters',
    },
    actorName: 'Admin',
  });
  assert.equal(editRes.ok, true);
  bucket = editRes.bucket;
  products = editRes.products;
  const updatedProd = products.find((p) => p.id === 'prod-masala-dosa')!;
  assert.equal(updatedProd.name, 'Ghee Masala Roast');
  assert.equal(updatedProd.shortcutCode, 'GMASALA');
  assert.equal(updatedProd.price, 110);
  assert.equal(updatedProd.kotCookTimeSec, 160);
  assert.equal(updatedProd.kotCategory, 'Starters');

  // Place an OPEN KOT order BEFORE toggling Stop / Sold Out
  const openOrderRes = sendSeatOrderToKitchen(bucket, {
    tableNumber: 'T1',
    seatNumber: 1,
    lines: [{ dishId: dosaDishId, qty: 2 }],
    actorName: 'Servant 1',
  });
  assert.equal(openOrderRes.ok, true);
  bucket = openOrderRes.bucket;

  // 2. STOP / SOLD OUT: blocks NEW Servant & Cashier selections, keeps open KOT & Hold-Line intact
  const stopRes = toggleDishSoldOutWithSync({
    bucket,
    products,
    dishId: dosaDishId,
    soldOut: true,
    actorName: 'Admin',
  });
  assert.equal(stopRes.ok, true);
  bucket = stopRes.bucket;
  products = stopRes.products;
  assert.equal(bucket.dishes.find((d) => d.id === dosaDishId)?.soldOut, true);
  assert.equal(products.find((p) => p.id === 'prod-masala-dosa')?.kotSoldOut, true);

  // Cashier Billing selection is blocked
  const cashierBlock = isProductBlockedFromBilling(products.find((p) => p.id === 'prod-masala-dosa')!);
  assert.equal(cashierBlock.blocked, true);
  assert.match(cashierBlock.reason ?? '', /Sold Out/i);

  // New Table Servant selection is blocked
  const servantBlocked = sendSeatOrderToKitchen(bucket, {
    tableNumber: 'T2',
    seatNumber: 1,
    lines: [{ dishId: dosaDishId, qty: 1 }],
    actorName: 'Servant 1',
  });
  assert.equal(servantBlocked.ok, false);
  assert.match(servantBlocked.error ?? '', /Sold Out/i);

  // Existing OPEN KOT ticket & seat close to Cashier Hold Line remain completely intact!
  assert.equal(bucket.tickets.length, 1);
  const closeOpenSeat = closeTableSeatToCashierHold(bucket, {
    tableNumber: 'T1',
    seatNumber: 1,
    actorName: 'Servant 1',
  });
  assert.equal(closeOpenSeat.ok, true);
  assert.equal(closeOpenSeat.heldBill?.items[0].qty, 2);

  // Resuming availability re-allows Cashier Billing & Table Servant
  const resumeRes = toggleDishSoldOutWithSync({
    bucket,
    products,
    dishId: dosaDishId,
    soldOut: false,
    actorName: 'Admin',
  });
  assert.equal(isProductBlockedFromBilling(resumeRes.products.find((p) => p.id === 'prod-masala-dosa')!).blocked, false);

  // 3. DELETE WITH CASCADE & HISTORICAL-BILL SAFEGUARD:
  const historicalBill: CompletedBill = {
    id: 'inv-hist-1',
    businessId: 'biz_hotel_gst',
    invoiceNumber: 'INV-1001',
    createdAt: '2026-12-21T12:00:00.000Z',
    customer: { id: 'c1', name: 'Walk-in', phone: '', type: 'Retail' },
    items: [
      {
        productId: 'prod-masala-dosa',
        plu: '201',
        shortcutCode: 'GMASALA',
        sku: 'MD-1',
        barcode: '',
        name: 'Ghee Masala Roast',
        shortName: 'Ghee Masala Roast',
        categoryId: 'main',
        qty: 1,
        rate: 110,
        unit: 'Plate',
        taxRate: 5,
        discountPercent: 0,
      },
    ],
    summary: {
      itemCount: 1,
      totalQty: 1,
      subtotal: 110,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: 110,
      taxTotal: 5.5,
      rawGrandTotal: 115.5,
      roundOff: 0,
      grandTotal: 115.5,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled: true,
    paymentMethod: 'Cash',
    amountTendered: 120,
    changeDue: 4.5,
    note: '',
    modeUsed: 'touch',
    status: 'Confirmed',
  };

  // Case A: Dish WITH historical bills -> removed from Dishes Master, catalog product archived (`inactive`) so old bills remain intact!
  const delWithHistory = deleteDishMasterWithCascade({
    bucket,
    products,
    invoices: [historicalBill],
    dishId: dosaDishId,
    actorName: 'Admin',
  });
  assert.equal(delWithHistory.ok, true);
  assert.equal(delWithHistory.catalogAction, 'archived_for_history');
  assert.equal(delWithHistory.bucket.dishes.some((d) => d.id === dosaDishId), false);
  const archivedProd = delWithHistory.products.find((p) => p.id === 'prod-masala-dosa')!;
  assert.ok(archivedProd, 'Historical product record must stay preserved as inactive');
  assert.equal(archivedProd.status, 'inactive');
  assert.equal(archivedProd.sellable, false);
  assert.equal(archivedProd.isMenuItem, false);
  // Open KOT ticket created earlier remains intact!
  assert.equal(delWithHistory.bucket.tickets.length, 1);

  // Case B: Dish WITHOUT any historical bills -> removed from BOTH Dishes Master AND product catalog!
  const delClean = deleteDishMasterWithCascade({
    bucket: delWithHistory.bucket,
    products: delWithHistory.products,
    invoices: [historicalBill],
    dishId: vadaDishId,
    actorName: 'Admin',
  });
  assert.equal(delClean.ok, true);
  assert.equal(delClean.catalogAction, 'deleted');
  assert.equal(delClean.bucket.dishes.some((d) => d.id === vadaDishId), false);
  assert.equal(delClean.products.some((p) => p.id === 'prod-vada'), false);
});

test('Dishes Master cascade delete safeguards open KOT tickets without historical bills, and Phase 2 hotel + transport adapters stay parked cleanly', () => {
  const prodPaneer: ManagedProduct = {
    id: 'prod-paneer',
    businessId: 'biz_hotel_gst',
    plu: '205',
    shortcutCode: 'PNR',
    sku: 'PNR-1',
    barcode: '',
    name: 'Paneer Tikka',
    shortName: 'Paneer Tikka',
    tamilName: 'பனீர் டிக்கா',
    categoryId: 'starters',
    price: 180,
    taxRate: 5,
    unit: 'Plate',
    stock: 15,
    minStock: 2,
    purchasePrice: 90,
    brand: 'Kitchen',
    rackNumber: 'K2',
    marginType: 'percent',
    marginValue: 50,
    gstMode: 'exclusive',
    description: 'Starters',
    status: 'active',
    createdAt: '2026-12-29',
    updatedAt: '2026-12-29',
    trackStock: false,
    sellable: true,
    sellMode: 'direct',
    isMenuItem: true,
    kotCategory: 'Starters',
    kotCookTimeSec: 180,
  };

  let bucket = createDefaultKotBucket('biz_hotel_gst');
  bucket = upsertKotDishFromProduct(bucket, prodPaneer).bucket;
  const dishId = bucket.dishes[0].id;
  bucket = sendSeatOrderToKitchen(bucket, {
    tableNumber: 'T2',
    seatNumber: 1,
    lines: [{ dishId, qty: 1 }],
    actorName: 'Servant 1',
  }).bucket;

  // Deleting with ZERO historical invoices but an OPEN KOT ticket archives instead of hard-deleting
  const res = deleteDishMasterWithCascade({
    bucket,
    products: [prodPaneer],
    invoices: [],
    dishId,
    actorName: 'Admin',
  });
  assert.equal(res.ok, true);
  assert.equal(res.catalogAction, 'archived_for_history');
  assert.equal(res.products[0].status, 'inactive');
  assert.equal(res.bucket.tickets.length, 1);

  // Parked transport + Phase 2 hotel adapters default cleanly to local/disabled
  const transport = new LocalKotTransportAdapter();
  assert.equal(transport.mode, 'local_only');
  const flags = createDefaultPhase2HotelFlags();
  assert.deepEqual(flags, {
    folioPosting: false,
    courseFiring: false,
    reservationsWaitlist: false,
    happyHourPaxPricing: false,
    multiOutletApprovals: false,
    tipPools: false,
  });
  const hotelAdapter = new ParkedPhase2HotelAdapter(flags);
  assert.equal(hotelAdapter.postFolioCharge().parked, true);
  assert.equal(hotelAdapter.fireCourse().parked, true);
});
