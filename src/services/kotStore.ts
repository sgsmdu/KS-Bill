import { KotBusinessBucket, KotLocalStaffAccount } from '../types/kot';
import { createSaltedPinHashRecord } from '../utils/kotCrypto';
import { StorageLike } from './platformStore';

export const KOT_BUCKET_KEY_PREFIX = 'ks_billing_kot_v1';
export const KOT_STAFF_SESSION_STORAGE_KEY = 'ks_billing_kot_staff_session_v1';

export const DEFAULT_KOT_DISH_CATEGORIES: string[] = [
  'Starters',
  'Main',
  'Side',
  'Gravy',
  'Pre-Cooked',
];

function migrateStaffAccountSecrets(raw: KotLocalStaffAccount): KotLocalStaffAccount {
  // Never keep plain-text PIN/password in persisted records
  if (raw.pinSalt && raw.pinHash) {
    const cleaned = { ...raw };
    delete cleaned.pinOrPassword;
    return cleaned;
  }
  const secret = (raw.pinOrPassword || '0000').trim();
  const { pinSalt, pinHash } = createSaltedPinHashRecord(secret);
  const cleaned: KotLocalStaffAccount = {
    ...raw,
    pinSalt,
    pinHash,
  };
  delete cleaned.pinOrPassword;
  return cleaned;
}

export function createDefaultKotBucket(businessId: string): KotBusinessBucket {
  return {
    businessId,
    kotSeq: 0,
    settings: {
      maxWaitThresholdSec: 600, // 10 min max-wait guard
      numberOfCooks: 3,
      autoBalanceCooks: true,
      enableDisplayInterchange: true,
      primaryDisplayId: 'disp-main',
      secondaryDisplayId: 'disp-side',
      deductStockOnKot: false, // Default OFF: stock deducts at final bill save unless enabled
      requireRawMaterialForMenuItems: false, // Toggleable ON/OFF by Shop Admin
      defaultKitchenPrinter: 'Main Kitchen Printer',
      stationPrinters: {
        Starters: 'Tandoor Printer',
        Main: 'Main Kitchen Printer',
        Side: 'Juice & Side Printer',
        Gravy: 'Main Kitchen Printer',
        'Pre-Cooked': 'Main Kitchen Printer',
      },
    },
    cooktops: [
      {
        id: 'cooktop-tawa',
        name: 'Big Dosa Tawa',
        station: 'Main',
        totalSlots: 2,
        defaultUnitsPerSlot: 2,
      },
      {
        id: 'cooktop-side',
        name: 'Parotta & Chapathi Griddle',
        station: 'Side',
        totalSlots: 2,
        defaultUnitsPerSlot: 2,
      },
      {
        id: 'cooktop-starter',
        name: 'Starter Fry & Wok',
        station: 'Starters',
        totalSlots: 2,
        defaultUnitsPerSlot: 3,
      },
    ],
    cooks: [
      { id: 'cook-1', name: 'Cook 1 (Anand)', assignedDisplayIds: ['disp-main', 'disp-side'], active: true },
      { id: 'cook-2', name: 'Cook 2 (Karthik)', assignedDisplayIds: ['disp-side', 'disp-starters'], active: true },
      { id: 'cook-3', name: 'Cook 3 (Ravi)', assignedDisplayIds: ['disp-main', 'disp-starters'], active: true },
    ],
    displays: [
      {
        id: 'disp-main',
        name: 'Main Display',
        station: 'Main',
        allowedCategories: ['Main', 'Gravy', 'Pre-Cooked'],
        allowedDishIds: [],
      },
      {
        id: 'disp-side',
        name: 'Side Display',
        station: 'Side',
        allowedCategories: ['Side', 'Pre-Cooked'],
        allowedDishIds: [],
      },
      {
        id: 'disp-starters',
        name: 'Starters Display',
        station: 'Starters',
        allowedCategories: ['Starters'],
        allowedDishIds: [],
      },
    ],
    dishes: [
      {
        id: 'dish-plain-dosa',
        name: 'Plain Dosa',
        shortCode: 'DOSA',
        category: 'Main',
        rate: 60,
        taxRate: 5,
        cookTimeSec: 120,
        prepBufferSec: 20,
        station: 'Main',
        cooktopId: 'cooktop-tawa',
        batchUnitsPerSlot: 2,
      },
      {
        id: 'dish-ghee-roast',
        name: 'Ghee Roast',
        shortCode: 'GROAST',
        category: 'Main',
        rate: 90,
        taxRate: 5,
        cookTimeSec: 150,
        prepBufferSec: 20,
        station: 'Main',
        cooktopId: 'cooktop-tawa',
        batchUnitsPerSlot: 2,
      },
      {
        id: 'dish-chapathi',
        name: 'Chapathi Set',
        shortCode: 'CHAP',
        category: 'Side',
        rate: 70,
        taxRate: 5,
        cookTimeSec: 90,
        prepBufferSec: 15,
        station: 'Side',
        cooktopId: 'cooktop-side',
        batchUnitsPerSlot: 2,
      },
      {
        id: 'dish-parotta',
        name: 'Madurai Bun Parotta',
        shortCode: 'PARO',
        category: 'Side',
        rate: 50,
        taxRate: 5,
        cookTimeSec: 110,
        prepBufferSec: 20,
        station: 'Side',
        cooktopId: 'cooktop-side',
        batchUnitsPerSlot: 2,
      },
      {
        id: 'dish-chicken-65',
        name: 'Chicken 65 Starter',
        shortCode: 'C65',
        category: 'Starters',
        rate: 180,
        taxRate: 5,
        cookTimeSec: 180,
        prepBufferSec: 30,
        station: 'Starters',
        cooktopId: 'cooktop-starter',
        batchUnitsPerSlot: 3,
      },
      {
        id: 'dish-pepper-gravy',
        name: 'Pepper Chicken Gravy',
        shortCode: 'PGRV',
        category: 'Gravy',
        rate: 210,
        taxRate: 5,
        cookTimeSec: 140,
        prepBufferSec: 20,
        station: 'Main',
        cooktopId: 'cooktop-tawa',
        batchUnitsPerSlot: 2,
      },
      {
        id: 'dish-steamed-rice',
        name: 'Steamed Rice (Pre-Cooked)',
        shortCode: 'RICE',
        category: 'Pre-Cooked',
        rate: 50,
        taxRate: 5,
        cookTimeSec: 30,
        prepBufferSec: 15,
        station: 'Main',
        cooktopId: 'cooktop-tawa',
        batchUnitsPerSlot: 4,
      },
    ],
    tablePlates: [
      { tableNumber: 'T1', tableLabel: 'Table 1', seatCount: 4, plateColorName: 'Blue', plateColorHex: '#2563EB', tokenNumber: 'TOK-01' },
      { tableNumber: 'T2', tableLabel: 'Table 2', seatCount: 4, plateColorName: 'Red', plateColorHex: '#DC2626', tokenNumber: 'TOK-02' },
      { tableNumber: 'T3', tableLabel: 'Table 3', seatCount: 4, plateColorName: 'Green', plateColorHex: '#16A34A', tokenNumber: 'TOK-03' },
      { tableNumber: 'T4', tableLabel: 'Table 4', seatCount: 4, plateColorName: 'Yellow', plateColorHex: '#CA8A04', tokenNumber: 'TOK-04' },
    ],
    staffAccounts: [],
    seatSessions: [],
    dishCategories: [...DEFAULT_KOT_DISH_CATEGORIES],
    kitchenStockBalances: {},
    storeTransfers: [],
    skippedSuggestionIds: [],
    waitingListItemIds: [],
    tickets: [],
    activeBatches: [],
    auditLogs: [],
  };
}

export function loadKotBucket(
  businessId: string,
  storage?: StorageLike,
): KotBusinessBucket {
  const defaults = createDefaultKotBucket(businessId);
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(`${KOT_BUCKET_KEY_PREFIX}:${businessId}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<KotBusinessBucket>;
    if (!parsed || typeof parsed !== 'object' || parsed.businessId !== businessId) {
      return defaults;
    }
    return {
      ...defaults,
      ...parsed,
      businessId,
      settings: {
        ...defaults.settings,
        ...(parsed.settings ?? {}),
        deductStockOnKot: Boolean(parsed.settings?.deductStockOnKot ?? false),
        requireRawMaterialForMenuItems: Boolean(
          parsed.settings?.requireRawMaterialForMenuItems ?? false,
        ),
        stationPrinters: {
          ...defaults.settings.stationPrinters,
          ...(parsed.settings?.stationPrinters ?? {}),
        },
      },
      dishCategories:
        Array.isArray(parsed.dishCategories) && parsed.dishCategories.length > 0
          ? parsed.dishCategories
          : defaults.dishCategories,
      dishes: Array.isArray(parsed.dishes) && parsed.dishes.length > 0 ? parsed.dishes : defaults.dishes,
      cooktops: Array.isArray(parsed.cooktops) && parsed.cooktops.length > 0 ? parsed.cooktops : defaults.cooktops,
      cooks: Array.isArray(parsed.cooks) && parsed.cooks.length > 0 ? parsed.cooks : defaults.cooks,
      displays: Array.isArray(parsed.displays) && parsed.displays.length > 0 ? parsed.displays : defaults.displays,
      tablePlates: Array.isArray(parsed.tablePlates) ? parsed.tablePlates : defaults.tablePlates,
      staffAccounts: Array.isArray(parsed.staffAccounts)
        ? parsed.staffAccounts
            .filter((a) => a.businessId === businessId)
            .map(migrateStaffAccountSecrets)
        : [],
      seatSessions: Array.isArray(parsed.seatSessions) ? parsed.seatSessions : [],
      kitchenStockBalances:
        parsed.kitchenStockBalances && typeof parsed.kitchenStockBalances === 'object'
          ? parsed.kitchenStockBalances
          : {},
      storeTransfers: Array.isArray(parsed.storeTransfers)
        ? parsed.storeTransfers.filter((tr) => tr.businessId === businessId)
        : [],
      skippedSuggestionIds: Array.isArray(parsed.skippedSuggestionIds)
        ? parsed.skippedSuggestionIds
        : [],
      waitingListItemIds: Array.isArray(parsed.waitingListItemIds)
        ? parsed.waitingListItemIds
        : [],
      tickets: Array.isArray(parsed.tickets)
        ? parsed.tickets.filter((t) => t.businessId === businessId).map((t) => ({
            ...t,
            orderType: t.orderType ?? 'dine_in',
          }))
        : [],
      activeBatches: Array.isArray(parsed.activeBatches)
        ? parsed.activeBatches.filter((b) => b.businessId === businessId)
        : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch {
    return defaults;
  }
}

export function saveKotBucket(
  businessId: string,
  bucket: KotBusinessBucket,
  storage?: StorageLike,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const scoped: KotBusinessBucket = {
      ...bucket,
      businessId,
      staffAccounts: (bucket.staffAccounts ?? [])
        .map((a) => ({ ...a, businessId }))
        .map(migrateStaffAccountSecrets),
      seatSessions: bucket.seatSessions ?? [],
      dishCategories:
        bucket.dishCategories && bucket.dishCategories.length > 0
          ? bucket.dishCategories
          : [...DEFAULT_KOT_DISH_CATEGORIES],
      kitchenStockBalances: bucket.kitchenStockBalances ?? {},
      storeTransfers: (bucket.storeTransfers ?? []).map((tr) => ({ ...tr, businessId })),
      skippedSuggestionIds: bucket.skippedSuggestionIds ?? [],
      waitingListItemIds: bucket.waitingListItemIds ?? [],
      tickets: bucket.tickets.map((t) => ({ ...t, businessId })),
      activeBatches: bucket.activeBatches.map((b) => ({ ...b, businessId })),
    };
    store?.setItem(`${KOT_BUCKET_KEY_PREFIX}:${businessId}`, JSON.stringify(scoped));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
