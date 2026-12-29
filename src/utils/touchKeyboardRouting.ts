import { Category, Product, QuantityInputMode } from '../types/billing';
import { KotDishMaster } from '../types/kot';
import { getVisibleCategories } from './inventoryCategories';

export interface TouchKeyboardInput {
  key: string;
  code: string;
  location: number;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  activeElementId?: string | null;
  activeElementTag?: string | null;
  modalOpen?: boolean;
}

export type TouchKeyboardCommand =
  | { action: 'none' }
  | { action: 'numpad_digit'; digit: string }
  | { action: 'numpad_mode'; mode: QuantityInputMode }
  | { action: 'numpad_confirm' }
  | { action: 'search_char'; char: string }
  | { action: 'search_backspace' }
  | { action: 'main_enter' }
  | { action: 'escape' };

const NUMPAD_CODE_DIGIT: Record<string, string> = {
  Numpad0: '0',
  Numpad1: '1',
  Numpad2: '2',
  Numpad3: '3',
  Numpad4: '4',
  Numpad5: '5',
  Numpad6: '6',
  Numpad7: '7',
  Numpad8: '8',
  Numpad9: '9',
};

/**
 * Distinguishes main keyboard keys (`location === 0`, including top-row `Digit0`-`Digit9` and letters)
 * from dedicated side numeric keypad keys (`location === 3` / `Numpad*`) in Touch Billing mode.
 */
export function classifyTouchKeyboardEvent(input: TouchKeyboardInput): TouchKeyboardCommand {
  if (input.modalOpen) return { action: 'none' };
  if (input.ctrlKey || input.altKey || input.metaKey) return { action: 'none' };

  const code = input.code || '';
  const key = input.key || '';
  const loc = Number.isFinite(input.location) ? input.location : 0;
  const activeId = input.activeElementId || '';
  const activeTag = (input.activeElementTag || '').toUpperCase();

  // Do not hijack category search input except Escape / Numpad keys
  const isNumpad = loc === 3 || code.startsWith('Numpad');

  if (isNumpad) {
    if (NUMPAD_CODE_DIGIT[code] !== undefined) {
      return { action: 'numpad_digit', digit: NUMPAD_CODE_DIGIT[code] };
    }
    if (/^[0-9]$/.test(key) && loc === 3) {
      return { action: 'numpad_digit', digit: key };
    }
    if (code === 'NumpadAdd' || key === '+') {
      return { action: 'numpad_mode', mode: 'PLUS' };
    }
    if (code === 'NumpadSubtract' || key === '-') {
      return { action: 'numpad_mode', mode: 'MINUS' };
    }
    if (code === 'NumpadEnter' || key === 'Enter') {
      return { action: 'numpad_confirm' };
    }
    return { action: 'none' };
  }

  // Main keyboard controls (location === 0)
  if (activeId === 'touch-category-search') {
    if (key === 'Escape') return { action: 'escape' };
    return { action: 'none' };
  }

  if (key === 'Escape') {
    return { action: 'escape' };
  }

  if (key === 'Enter' || code === 'Enter') {
    return { action: 'main_enter' };
  }

  if (key === 'Backspace') {
    // Let native <input> handle cursor/backspace when already focused inside search input
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
      return { action: 'none' };
    }
    return { action: 'search_backspace' };
  }

  // Top-row digits (Digit0-Digit9, location === 0) and main letters -> route to Item Search
  const isTopRowDigit = /^Digit[0-9]$/.test(code) && loc === 0;
  const isPrintableMainChar =
    loc === 0 &&
    key.length === 1 &&
    key !== '+' &&
    key !== '-' &&
    !/[\r\n\t]/.test(key);

  if (isTopRowDigit || isPrintableMainChar) {
    // If focus is already inside #touch-product-search, let native input type normally
    if (activeId === 'touch-product-search') {
      return { action: 'none' };
    }
    return { action: 'search_char', char: key };
  }

  return { action: 'none' };
}

/**
 * Resolves synced Row 2 Food Type Categories for Table Servant from store billing categories.
 */
export function resolveServantFoodTypeCategories(billingCategories: Category[]): Category[] {
  return getVisibleCategories(billingCategories);
}

/**
 * Filters Table Servant menu dishes using both Row 1 (Cooking Category)
 * and Row 2 (Food Type Category synced with store billing categories), plus search query.
 */
export function filterServantDishesTwoRow(params: {
  dishes: KotDishMaster[];
  catalogProducts: Product[];
  billingCategories: Category[];
  selectedCookingCategory: string;
  selectedFoodCategoryId: string;
  searchQuery?: string;
}): {
  dish: KotDishMaster;
  linkedProduct?: Product;
  foodCategory?: Category;
}[] {
  const {
    dishes,
    catalogProducts,
    billingCategories,
    selectedCookingCategory,
    selectedFoodCategoryId,
    searchQuery = '',
  } = params;

  const productById = new Map<string, Product>();
  const productByCode = new Map<string, Product>();
  const productByName = new Map<string, Product>();
  for (const p of catalogProducts) {
    productById.set(p.id, p);
    if (p.shortcutCode) productByCode.set(p.shortcutCode.trim().toLowerCase(), p);
    if (p.name) productByName.set(p.name.trim().toLowerCase(), p);
  }

  const categoryById = new Map<string, Category>();
  for (const c of billingCategories) {
    categoryById.set(c.id, c);
  }

  const q = searchQuery.trim().toLowerCase();
  const cookingNorm = selectedCookingCategory.trim().toLowerCase();
  const foodCatNameNorm =
    selectedFoodCategoryId !== 'all'
      ? (categoryById.get(selectedFoodCategoryId)?.name ?? '').trim().toLowerCase()
      : '';

  const results: {
    dish: KotDishMaster;
    linkedProduct?: Product;
    foodCategory?: Category;
  }[] = [];

  for (const dish of dishes) {
    if (cookingNorm && cookingNorm !== 'all') {
      if (dish.category.trim().toLowerCase() !== cookingNorm) continue;
    }

    const linkedProduct =
      (dish.productId ? productById.get(dish.productId) : undefined) ??
      productByCode.get(dish.shortCode.trim().toLowerCase()) ??
      productByName.get(dish.name.trim().toLowerCase());

    const foodCategory = linkedProduct ? categoryById.get(linkedProduct.categoryId) : undefined;

    if (selectedFoodCategoryId && selectedFoodCategoryId !== 'all') {
      const idMatch = linkedProduct?.categoryId === selectedFoodCategoryId;
      const nameFallbackMatch =
        Boolean(foodCatNameNorm) &&
        dish.category.trim().toLowerCase() === foodCatNameNorm;
      if (!idMatch && !nameFallbackMatch) continue;
    }

    if (q) {
      const hay = [
        dish.name,
        dish.shortCode,
        dish.category,
        linkedProduct?.tamilName ?? '',
        linkedProduct?.shortcutCode ?? '',
        linkedProduct?.barcode ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) continue;
    }

    results.push({ dish, linkedProduct, foodCategory });
  }

  return results;
}
