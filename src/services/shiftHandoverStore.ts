import { StorageLike } from './platformStore';
import { ShiftHandoverBucket } from '../utils/shiftHandover';

export const SHIFT_HANDOVER_KEY_PREFIX = 'ks_billing_shift_handover_v1';

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getShiftHandoverStorageKey(businessId: string): string {
  return `${SHIFT_HANDOVER_KEY_PREFIX}:${businessId}`;
}

export function createDefaultShiftHandoverBucket(
  businessId: string,
  nowIso: string = new Date().toISOString(),
): ShiftHandoverBucket {
  return {
    businessId,
    openingCash: 0,
    shiftStartIso: nowIso,
    history: [],
  };
}

export function loadShiftHandoverState(
  businessId: string,
  storage?: StorageLike,
): ShiftHandoverBucket {
  const store = storage ?? getDefaultStorage();
  if (!store) return createDefaultShiftHandoverBucket(businessId);
  try {
    const raw = store.getItem(getShiftHandoverStorageKey(businessId));
    if (!raw) return createDefaultShiftHandoverBucket(businessId);
    const parsed = JSON.parse(raw) as Partial<ShiftHandoverBucket>;
    return {
      businessId,
      openingCash:
        typeof parsed.openingCash === 'number' && Number.isFinite(parsed.openingCash)
          ? Math.max(0, parsed.openingCash)
          : 0,
      shiftStartIso:
        typeof parsed.shiftStartIso === 'string' && parsed.shiftStartIso
          ? parsed.shiftStartIso
          : new Date().toISOString(),
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return createDefaultShiftHandoverBucket(businessId);
  }
}

export function saveShiftHandoverState(
  businessId: string,
  bucket: ShiftHandoverBucket,
  storage?: StorageLike,
): void {
  const store = storage ?? getDefaultStorage();
  if (!store) return;
  store.setItem(
    getShiftHandoverStorageKey(businessId),
    JSON.stringify({ ...bucket, businessId }),
  );
}
