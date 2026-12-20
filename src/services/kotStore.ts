import { KotBusinessBucket } from '../types/kot';
import { StorageLike } from './platformStore';

export const KOT_BUCKET_KEY_PREFIX = 'ks_billing_kot_v1';
export const KOT_STAFF_SESSION_STORAGE_KEY = 'ks_billing_kot_staff_session_v1';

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
      { tableNumber: 'T1', tableLabel: 'Table 1', seatCount: 4, plateColorName: 'Blue', plateColorHex: '#2563EB' },
      { tableNumber: 'T2', tableLabel: 'Table 2', seatCount: 4, plateColorName: 'Red', plateColorHex: '#DC2626' },
      { tableNumber: 'T3', tableLabel: 'Table 3', seatCount: 4, plateColorName: 'Green', plateColorHex: '#16A34A' },
      { tableNumber: 'T4', tableLabel: 'Table 4', seatCount: 4, plateColorName: 'Yellow', plateColorHex: '#CA8A04' },
    ],
    staffAccounts: [],
    seatSessions: [],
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
      settings: { ...defaults.settings, ...(parsed.settings ?? {}) },
      dishes: Array.isArray(parsed.dishes) && parsed.dishes.length > 0 ? parsed.dishes : defaults.dishes,
      cooktops: Array.isArray(parsed.cooktops) && parsed.cooktops.length > 0 ? parsed.cooktops : defaults.cooktops,
      cooks: Array.isArray(parsed.cooks) && parsed.cooks.length > 0 ? parsed.cooks : defaults.cooks,
      displays: Array.isArray(parsed.displays) && parsed.displays.length > 0 ? parsed.displays : defaults.displays,
      tablePlates: Array.isArray(parsed.tablePlates) ? parsed.tablePlates : defaults.tablePlates,
      staffAccounts: Array.isArray(parsed.staffAccounts)
        ? parsed.staffAccounts.filter((a) => a.businessId === businessId)
        : [],
      seatSessions: Array.isArray(parsed.seatSessions) ? parsed.seatSessions : [],
      tickets: Array.isArray(parsed.tickets)
        ? parsed.tickets.filter((t) => t.businessId === businessId)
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
      staffAccounts: (bucket.staffAccounts ?? []).map((a) => ({ ...a, businessId })),
      seatSessions: bucket.seatSessions ?? [],
      tickets: bucket.tickets.map((t) => ({ ...t, businessId })),
      activeBatches: bucket.activeBatches.map((b) => ({ ...b, businessId })),
    };
    store?.setItem(`${KOT_BUCKET_KEY_PREFIX}:${businessId}`, JSON.stringify(scoped));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
