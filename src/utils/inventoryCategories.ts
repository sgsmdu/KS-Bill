import { CATEGORIES } from '../data/catalog';
import { BusinessPresetType } from '../types/adminSettings';
import { Category } from '../types/billing';
import { ManagedProduct } from '../types/inventory';

const ACCENT_PALETTE: { accentBg: string; accentText: string }[] = [
  { accentBg: 'bg-blue-50', accentText: 'text-blue-700' },
  { accentBg: 'bg-emerald-50', accentText: 'text-emerald-800' },
  { accentBg: 'bg-amber-50', accentText: 'text-amber-800' },
  { accentBg: 'bg-rose-50', accentText: 'text-rose-800' },
  { accentBg: 'bg-indigo-50', accentText: 'text-indigo-700' },
  { accentBg: 'bg-teal-50', accentText: 'text-teal-800' },
  { accentBg: 'bg-orange-50', accentText: 'text-orange-800' },
  { accentBg: 'bg-violet-50', accentText: 'text-violet-800' },
];

export const DEFAULT_IT_CATEGORY_IDS = new Set<string>([
  'laptop',
  'cctv',
  'accessories',
  'printer',
  'service',
  'networking',
  'storage',
  'components',
  'monitors',
  'audio',
  'power',
  'cables',
]);

const ALL_CATEGORY: Category = {
  id: 'all',
  code: 'C00',
  shortCode: 'ALL',
  name: 'All',
  accentBg: 'bg-slate-100',
  accentText: 'text-slate-700',
};

const RESTAURANT_DEFAULT_CATEGORIES: Category[] = [
  ALL_CATEGORY,
  { id: 'starters', code: 'C01', shortCode: 'STR', name: 'Starters', accentBg: 'bg-orange-50', accentText: 'text-orange-800' },
  { id: 'main', code: 'C02', shortCode: 'MAN', name: 'Main Course', accentBg: 'bg-blue-50', accentText: 'text-blue-700' },
  { id: 'side', code: 'C03', shortCode: 'SID', name: 'Sides', accentBg: 'bg-amber-50', accentText: 'text-amber-800' },
  { id: 'beverages', code: 'C04', shortCode: 'BEV', name: 'Beverages', accentBg: 'bg-teal-50', accentText: 'text-teal-800' },
  { id: 'desserts', code: 'C05', shortCode: 'DES', name: 'Desserts', accentBg: 'bg-rose-50', accentText: 'text-rose-800' },
  { id: 'other', code: 'C06', shortCode: 'OTH', name: 'Other', accentBg: 'bg-stone-100', accentText: 'text-stone-700' },
];

const RETAIL_DEFAULT_CATEGORIES: Category[] = [
  ALL_CATEGORY,
  { id: 'general', code: 'C01', shortCode: 'GEN', name: 'General', accentBg: 'bg-blue-50', accentText: 'text-blue-700' },
  { id: 'groceries', code: 'C02', shortCode: 'GRC', name: 'Groceries', accentBg: 'bg-emerald-50', accentText: 'text-emerald-800' },
  { id: 'beverages', code: 'C03', shortCode: 'BEV', name: 'Beverages', accentBg: 'bg-teal-50', accentText: 'text-teal-800' },
  { id: 'packaged', code: 'C04', shortCode: 'PKG', name: 'Packaged Goods', accentBg: 'bg-amber-50', accentText: 'text-amber-800' },
  { id: 'other', code: 'C05', shortCode: 'OTH', name: 'Other', accentBg: 'bg-stone-100', accentText: 'text-stone-700' },
];

function reindexCategoryCodes(categories: Category[]): Category[] {
  const allItem = categories.find((c) => c.id === 'all') ?? ALL_CATEGORY;
  const rest = categories.filter((c) => c.id !== 'all');
  return [
    { ...allItem, code: 'C00', shortCode: 'ALL', hidden: false },
    ...rest.map((c, idx) => ({
      ...c,
      code: `C${String(idx + 1).padStart(2, '0')}`,
    })),
  ];
}

/**
 * Seeds initial categories strictly based on business preset.
 * Electronics defaults (CCTV, Laptop, Printer, Networking...) NEVER leak into hotel/restaurant or retail/new stores.
 */
export function createInitialCategoriesForPreset(
  presetType?: BusinessPresetType,
): Category[] {
  if (presetType === 'computer_shop') {
    return CATEGORIES.map((c) => ({ ...c }));
  }
  if (presetType === 'restaurant') {
    return RESTAURANT_DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  }
  return RETAIL_DEFAULT_CATEGORIES.map((c) => ({ ...c }));
}

export function getVisibleCategories(categories: Category[]): Category[] {
  return categories.filter((c) => c.id === 'all' || !c.hidden);
}

export function getAssignableCategories(categories: Category[]): Category[] {
  return categories.filter((c) => c.id !== 'all' && !c.hidden);
}

export function getDefaultCategoryId(categories: Category[]): string {
  const assignable = getAssignableCategories(categories);
  const other = assignable.find((c) => c.id === 'other');
  if (other) return other.id;
  return assignable[0]?.id ?? 'other';
}

export function countProductsInCategory(
  products: ManagedProduct[],
  categoryId: string,
): number {
  return products.filter((p) => p.categoryId === categoryId).length;
}

export function normalizeCategorySlug(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'cat'
  );
}

export function addBusinessCategory(
  categories: Category[],
  name: string,
): { ok: boolean; error?: string; category?: Category; categories: Category[] } {
  const cleanName = name.trim();
  if (!cleanName) {
    return { ok: false, error: 'Category name is required.', categories };
  }
  if (
    categories.some((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase())
  ) {
    return { ok: false, error: `Category "${cleanName}" already exists.`, categories };
  }

  const existingIds = new Set(categories.map((c) => c.id));
  const baseSlug = normalizeCategorySlug(cleanName);
  let id = baseSlug;
  let suffix = 2;
  while (existingIds.has(id) || id === 'all') {
    id = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const num = categories.filter((c) => c.id !== 'all').length + 1;
  const accent = ACCENT_PALETTE[num % ACCENT_PALETTE.length];
  const category: Category = {
    id,
    code: `C${String(num).padStart(2, '0')}`,
    shortCode:
      cleanName
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'CAT',
    name: cleanName,
    accentBg: accent.accentBg,
    accentText: accent.accentText,
    hidden: false,
  };

  return {
    ok: true,
    category,
    categories: reindexCategoryCodes([...categories, category]),
  };
}

export function renameBusinessCategory(
  categories: Category[],
  categoryId: string,
  newName: string,
): { ok: boolean; error?: string; categories: Category[] } {
  const cleanName = newName.trim();
  if (!cleanName) {
    return { ok: false, error: 'Category name cannot be empty.', categories };
  }
  if (categoryId === 'all') {
    return { ok: false, error: 'Cannot rename "All".', categories };
  }
  if (
    categories.some(
      (c) =>
        c.id !== categoryId &&
        c.name.trim().toLowerCase() === cleanName.toLowerCase(),
    )
  ) {
    return { ok: false, error: `Category "${cleanName}" already exists.`, categories };
  }

  return {
    ok: true,
    categories: categories.map((c) =>
      c.id === categoryId
        ? {
            ...c,
            name: cleanName,
            shortCode:
              cleanName
                .replace(/[^A-Za-z0-9]/g, '')
                .slice(0, 3)
                .toUpperCase() || c.shortCode,
          }
        : c,
    ),
  };
}

export function reorderBusinessCategory(
  categories: Category[],
  categoryId: string,
  direction: 'up' | 'down',
): { ok: boolean; categories: Category[] } {
  if (categoryId === 'all') return { ok: false, categories };
  const allItem = categories.find((c) => c.id === 'all') ?? ALL_CATEGORY;
  const assignable = categories.filter((c) => c.id !== 'all');
  const idx = assignable.findIndex((c) => c.id === categoryId);
  if (idx < 0) return { ok: false, categories };

  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= assignable.length) {
    return { ok: false, categories };
  }

  const next = [...assignable];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return {
    ok: true,
    categories: reindexCategoryCodes([allItem, ...next]),
  };
}

export function toggleHideBusinessCategory(
  categories: Category[],
  categoryId: string,
  hidden: boolean,
): { ok: boolean; error?: string; categories: Category[] } {
  if (categoryId === 'all') {
    return { ok: false, error: 'Cannot hide the "All" category.', categories };
  }
  const visibleAfter = categories.filter(
    (c) => c.id !== 'all' && (c.id === categoryId ? !hidden : !c.hidden),
  );
  if (hidden && visibleAfter.length === 0) {
    return {
      ok: false,
      error: 'At least one active category must remain visible.',
      categories,
    };
  }
  return {
    ok: true,
    categories: categories.map((c) =>
      c.id === categoryId ? { ...c, hidden } : c,
    ),
  };
}

export function deleteBusinessCategory(
  categories: Category[],
  categoryId: string,
  products: ManagedProduct[],
  reassignOrOptions?:
    | string
    | { reassignToId?: string; requireExplicitIfReferenced?: boolean },
): {
  ok: boolean;
  error?: string;
  categories: Category[];
  products: ManagedProduct[];
} {
  if (categoryId === 'all') {
    return { ok: false, error: 'Cannot delete the "All" category.', categories, products };
  }

  const opts =
    typeof reassignOrOptions === 'string'
      ? { reassignToId: reassignOrOptions, requireExplicitIfReferenced: false }
      : (reassignOrOptions ?? {});

  const remaining = categories.filter((c) => c.id !== categoryId);
  const assignableRemaining = remaining.filter((c) => c.id !== 'all' && !c.hidden);
  if (assignableRemaining.length === 0) {
    return {
      ok: false,
      error: 'At least one active category must remain.',
      categories,
      products,
    };
  }

  const refCount = countProductsInCategory(products, categoryId);
  if (refCount > 0 && opts.requireExplicitIfReferenced && !opts.reassignToId) {
    return {
      ok: false,
      error: `${refCount} item(s) belong to this category. Choose a reassignment category or Hide/Archive it instead.`,
      categories,
      products,
    };
  }

  const fallbackId =
    opts.reassignToId &&
    opts.reassignToId !== categoryId &&
    assignableRemaining.some((c) => c.id === opts.reassignToId)
      ? opts.reassignToId
      : assignableRemaining.find((c) => c.id === 'other')?.id ??
        assignableRemaining[0].id;

  const updatedProducts = products.map((p) =>
    p.categoryId === categoryId ? { ...p, categoryId: fallbackId } : p,
  );

  return {
    ok: true,
    categories: reindexCategoryCodes(remaining),
    products: updatedProducts,
  };
}

export function hasDefaultItCategories(categories: Category[]): boolean {
  const itCount = categories.filter((c) => DEFAULT_IT_CATEGORY_IDS.has(c.id)).length;
  return itCount >= 3;
}

/**
 * Removes/resets seeded IT defaults (Laptop, CCTV, Printer, Networking, etc.)
 * on non-IT/hotel/retail stores while safely reassigning any affected products.
 */
export function resetDefaultItCategories(
  categories: Category[],
  products: ManagedProduct[],
  presetType?: BusinessPresetType,
): {
  categories: Category[];
  products: ManagedProduct[];
  removedCount: number;
  reassignedCount: number;
} {
  const customKept = categories.filter(
    (c) => c.id !== 'all' && !DEFAULT_IT_CATEGORY_IDS.has(c.id),
  );
  const presetDefaults = createInitialCategoriesForPreset(
    presetType === 'computer_shop' ? 'retail' : presetType,
  );

  const mergedById = new Map<string, Category>();
  for (const c of presetDefaults) {
    mergedById.set(c.id, c);
  }
  for (const c of customKept) {
    if (!mergedById.has(c.id)) {
      mergedById.set(c.id, c);
    }
  }

  const nextCategories = reindexCategoryCodes(Array.from(mergedById.values()));
  const validIds = new Set(nextCategories.map((c) => c.id));
  const fallbackId = getDefaultCategoryId(nextCategories);

  let reassignedCount = 0;
  const nextProducts = products.map((p) => {
    if (!validIds.has(p.categoryId) || DEFAULT_IT_CATEGORY_IDS.has(p.categoryId)) {
      reassignedCount += 1;
      return { ...p, categoryId: fallbackId };
    }
    return p;
  });

  const removedCount = categories.filter(
    (c) => DEFAULT_IT_CATEGORY_IDS.has(c.id),
  ).length;

  return {
    categories: nextCategories,
    products: nextProducts,
    removedCount,
    reassignedCount,
  };
}
