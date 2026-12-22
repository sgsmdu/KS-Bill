import { BusinessPresetType } from '../types/adminSettings';
import { Category } from '../types/billing';
import { createInitialCategoriesForPreset } from '../utils/inventoryCategories';
import { StorageLike } from './platformStore';

export const BUSINESS_CATEGORIES_KEY_PREFIX = 'ks_billing_categories_v1';

function getStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window !== 'undefined') {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }
  return null;
}

export function getBusinessCategoriesStorageKey(businessId: string): string {
  return `${BUSINESS_CATEGORIES_KEY_PREFIX}:${businessId}`;
}

export function loadBusinessCategories(
  businessId: string,
  presetType?: BusinessPresetType,
  storage?: StorageLike,
): Category[] {
  const defaults = createInitialCategoriesForPreset(presetType);
  const store = getStorage(storage);
  if (!store) return defaults;
  try {
    const raw = store.getItem(getBusinessCategoriesStorageKey(businessId));
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return defaults;
    const valid = parsed.filter(
      (c): c is Category =>
        Boolean(c && typeof c === 'object' && 'id' in c && 'name' in c),
    );
    if (valid.length === 0) return defaults;
    const hasAll = valid.some((c) => c.id === 'all');
    if (hasAll) return valid;
    return [defaults[0], ...valid];
  } catch {
    return defaults;
  }
}

export function saveBusinessCategories(
  businessId: string,
  categories: Category[],
  storage?: StorageLike,
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(getBusinessCategoriesStorageKey(businessId), JSON.stringify(categories));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
