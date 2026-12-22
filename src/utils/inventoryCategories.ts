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

/**
 * Seeds initial categories strictly based on business preset.
 * Electronics defaults (CCTV, Laptop, Accessories, Monitors...) NEVER leak into hotel/restaurant or retail stores.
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

export function getAssignableCategories(categories: Category[]): Category[] {
  return categories.filter((c) => c.id !== 'all');
}

export function getDefaultCategoryId(categories: Category[]): string {
  const assignable = getAssignableCategories(categories);
  const other = assignable.find((c) => c.id === 'other');
  if (other) return other.id;
  return assignable[0]?.id ?? 'other';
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

  const num = categories.length;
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
  };

  return {
    ok: true,
    category,
    categories: [...categories, category],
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

export function deleteBusinessCategory(
  categories: Category[],
  categoryId: string,
  products: ManagedProduct[],
  reassignToId?: string,
): {
  ok: boolean;
  error?: string;
  categories: Category[];
  products: ManagedProduct[];
} {
  if (categoryId === 'all') {
    return { ok: false, error: 'Cannot delete the "All" category.', categories, products };
  }
  const remaining = categories.filter((c) => c.id !== categoryId);
  const assignableRemaining = remaining.filter((c) => c.id !== 'all');
  if (assignableRemaining.length === 0) {
    return {
      ok: false,
      error: 'At least one assignable category must remain.',
      categories,
      products,
    };
  }
  const fallbackId =
    (reassignToId &&
    reassignToId !== categoryId &&
    assignableRemaining.some((c) => c.id === reassignToId)
      ? reassignToId
      : assignableRemaining.find((c) => c.id === 'other')?.id ??
        assignableRemaining[0].id);

  const updatedProducts = products.map((p) =>
    p.categoryId === categoryId ? { ...p, categoryId: fallbackId } : p,
  );

  return {
    ok: true,
    categories: remaining,
    products: updatedProducts,
  };
}
