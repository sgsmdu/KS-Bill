import { OutOfStockBehavior } from '../types/adminSettings';
import { CartItem, Product } from '../types/billing';

export type NormalMatchTier = 'exact' | 'prefix' | 'contains' | 'fuzzy';

export interface RankedProductMatch {
  product: Product;
  tier: NormalMatchTier;
  score: number;
  matchedField: 'plu' | 'barcode' | 'shortcut' | 'name' | 'tamilName' | 'alias';
}

export interface ParsedNormalSearchQuery {
  raw: string;
  qtyPrefix: number | null;
  rawQtyText: string | null;
  searchTerm: string;
}

const WEIGHT_VOLUME_UNITS = new Set([
  'kg',
  'kgs',
  'kilogram',
  'kilograms',
  'g',
  'gm',
  'gms',
  'gram',
  'grams',
  'l',
  'ltr',
  'ltrs',
  'liter',
  'liters',
  'litre',
  'litres',
  'ml',
  'milliliter',
  'millilitre',
  'mtr',
  'm',
  'meter',
  'metre',
]);

/**
 * Decimals are allowed ONLY for weight / volume / length units (kg, g, l, ml, etc.).
 * Countable units (Nos, Pcs, Box, Set, Pack) strictly use integer quantities.
 */
export function isDecimalUnit(unit?: string): boolean {
  if (!unit) return false;
  return WEIGHT_VOLUME_UNITS.has(unit.trim().toLowerCase());
}

/**
 * Parses quantity-prefix search syntax such as "3*dell", "2.5*rice", or "10*101".
 */
export function parseNormalSearchInput(rawInput: string): ParsedNormalSearchQuery {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { raw: rawInput, qtyPrefix: null, rawQtyText: null, searchTerm: '' };
  }

  const prefixMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*\*\s*(.*)$/);
  if (prefixMatch) {
    const qtyNum = parseFloat(prefixMatch[1]);
    const rest = (prefixMatch[2] || '').trim();
    if (Number.isFinite(qtyNum) && qtyNum > 0) {
      return {
        raw: rawInput,
        qtyPrefix: qtyNum,
        rawQtyText: prefixMatch[1],
        searchTerm: rest,
      };
    }
  }

  return {
    raw: rawInput,
    qtyPrefix: null,
    rawQtyText: null,
    searchTerm: trimmed,
  };
}

function normalize(val: string): string {
  return val.trim().toLowerCase();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function fuzzyWordMatch(query: string, candidateText: string): number | null {
  if (query.length < 3) return null;
  const words = candidateText
    .toLowerCase()
    .split(/[\s\-_/.,()]+/)
    .filter((w) => w.length >= 3);
  const maxAllowed = query.length >= 7 ? 2 : 1;
  let bestDist: number | null = null;
  for (const w of words) {
    if (Math.abs(w.length - query.length) > maxAllowed) continue;
    const dist = levenshteinDistance(query, w);
    if (dist <= maxAllowed && (bestDist === null || dist < bestDist)) {
      bestDist = dist;
    }
  }
  return bestDist;
}

const TIER_BASE_SCORE: Record<NormalMatchTier, number> = {
  exact: 400,
  prefix: 300,
  contains: 200,
  fuzzy: 100,
};

/**
 * Instant local search across:
 * - shortcut number (plu)
 * - barcode
 * - shortcut name (shortcutCode / shortName)
 * - English name (name)
 * - Tamil name (tamilName)
 * - aliases
 * Strictly ranks: exact > prefix > contains > fuzzy, capped at maxResults (default 8).
 * Returns [] when search term is empty (focus alone must show NOTHING).
 */
export function rankNormalBillingProducts(
  products: Product[],
  rawSearchTerm: string,
  maxResults = 8,
): RankedProductMatch[] {
  const q = normalize(rawSearchTerm);
  if (!q) return [];

  const qTokens = q.split(/\s+/).filter(Boolean);
  const matches: RankedProductMatch[] = [];

  for (const product of products) {
    const fields: {
      field: RankedProductMatch['matchedField'];
      values: string[];
      fieldBonus: number;
    }[] = [
      { field: 'plu', values: [product.plu], fieldBonus: 25 },
      { field: 'barcode', values: [product.barcode], fieldBonus: 24 },
      { field: 'shortcut', values: [product.shortcutCode, product.shortName], fieldBonus: 20 },
      { field: 'name', values: [product.name], fieldBonus: 15 },
      { field: 'tamilName', values: [product.tamilName], fieldBonus: 14 },
      { field: 'alias', values: product.aliases || [], fieldBonus: 12 },
    ];

    let bestTier: NormalMatchTier | null = null;
    let bestScore = -1;
    let bestField: RankedProductMatch['matchedField'] = 'name';

    for (const group of fields) {
      for (const rawVal of group.values) {
        const val = normalize(rawVal || '');
        if (!val) continue;

        let tier: NormalMatchTier | null = null;
        let bonus = 0;

        if (val === q) {
          tier = 'exact';
          bonus = 30;
        } else if (val.startsWith(q)) {
          tier = 'prefix';
          bonus = 20 - Math.min(10, val.length - q.length) * 0.2;
        } else if (val.includes(q)) {
          tier = 'contains';
          bonus = 10;
        } else if (qTokens.length > 1 && qTokens.every((t) => val.includes(t))) {
          tier = 'contains';
          bonus = 8;
        } else {
          const dist = fuzzyWordMatch(q, val);
          if (dist !== null) {
            tier = 'fuzzy';
            bonus = 10 - dist * 4;
          }
        }

        if (tier) {
          const score = TIER_BASE_SCORE[tier] + group.fieldBonus + bonus;
          if (score > bestScore) {
            bestScore = score;
            bestTier = tier;
            bestField = group.field;
          }
        }
      }
    }

    if (bestTier) {
      matches.push({
        product,
        tier: bestTier,
        score: bestScore,
        matchedField: bestField,
      });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.product.name.localeCompare(b.product.name);
  });

  return matches.slice(0, maxResults);
}

/**
 * Checks whether the typed search term is an exact match on barcode or shortcut number (PLU).
 * Used when the optional business setting `normalBillingInstantExactAdd` is enabled.
 */
export function findExactBarcodeOrShortcutMatch(
  products: Product[],
  searchTerm: string,
): Product | null {
  const q = normalize(searchTerm);
  if (!q) return null;
  const hit = products.find(
    (p) => (p.barcode && normalize(p.barcode) === q) || (p.plu && normalize(p.plu) === q),
  );
  return hit ?? null;
}

/**
 * Validates and normalizes entered quantity respecting unit rules (integer vs decimal weight/volume).
 */
export function parseAndValidateNormalQty(
  rawQty: string,
  unit?: string,
): { valid: boolean; value: number; error?: string } {
  const trimmed = rawQty.trim();
  if (!trimmed) {
    return { valid: true, value: 1 };
  }
  const allowDecimals = isDecimalUnit(unit);
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { valid: false, value: 0, error: 'Enter a valid quantity greater than 0.' };
  }
  if (!allowDecimals && !Number.isInteger(parsed)) {
    return {
      valid: false,
      value: 0,
      error: `Decimals are only allowed for weight/volume units (kg, g, l, ml), not "${unit || 'Nos'}".`,
    };
  }
  const rounded = allowDecimals ? Math.round(parsed * 1000) / 1000 : Math.round(parsed);
  return { valid: true, value: rounded };
}

/**
 * Evaluates business out-of-stock setting ('warn' | 'allow' | 'block').
 * Service items or items with trackStock === false are always allowed.
 */
export function evaluateOutOfStockPolicy(params: {
  product: Product;
  resultingCartQty: number;
  behavior: OutOfStockBehavior;
}): { allowed: boolean; warning?: string; blockReason?: string } {
  const { product, resultingCartQty, behavior } = params;
  if (product.trackStock === false || product.sellMode === 'service') {
    return { allowed: true };
  }
  if (resultingCartQty <= product.stock) {
    return { allowed: true };
  }

  if (behavior === 'allow') {
    return { allowed: true };
  }

  if (behavior === 'warn') {
    return {
      allowed: true,
      warning: `Out of stock warning: ${product.shortName} has ${product.stock} ${product.unit} in stock (billing ${resultingCartQty}).`,
    };
  }

  return {
    allowed: false,
    blockReason: `Out of stock blocked: ${product.shortName} only has ${product.stock} ${product.unit} available.`,
  };
}

export function getProductCartQty(cart: CartItem[], productId: string): number {
  return cart
    .filter((c) => c.productId === productId)
    .reduce((sum, item) => sum + item.qty, 0);
}

/**
 * Computes resulting cart quantity and preview text when item is already in cart.
 */
export function computeCartQtyPreview(
  existingCartQty: number,
  enteredQty: number,
  qtyMode: 'add' | 'set',
): { resultingQty: number; previewText: string | null } {
  if (existingCartQty <= 0) {
    return { resultingQty: enteredQty, previewText: null };
  }
  if (qtyMode === 'set') {
    return {
      resultingQty: enteredQty,
      previewText: `In cart ${existingCartQty} → will be ${enteredQty} (exact)`,
    };
  }
  const sum = Math.round((existingCartQty + enteredQty) * 1000) / 1000;
  return {
    resultingQty: sum,
    previewText: `In cart ${existingCartQty} → will be ${sum}`,
  };
}

/**
 * Pure keyboard workflow state & reducer for Normal Billing search -> qty -> add loop.
 * Enables comprehensive deterministic unit testing of keyboard-only usage.
 */
export interface NormalBillingFlowState {
  query: string;
  highlightedIndex: number;
  selectedProduct: Product | null;
  qtyInput: string;
  qtyMode: 'add' | 'set';
  activeFocus: 'search' | 'qty';
  feedback: { type: 'info' | 'warning' | 'error'; message: string } | null;
}

export function createInitialNormalFlowState(): NormalBillingFlowState {
  return {
    query: '',
    highlightedIndex: 0,
    selectedProduct: null,
    qtyInput: '1',
    qtyMode: 'add',
    activeFocus: 'search',
    feedback: null,
  };
}

export interface NormalFlowCommitEffect {
  kind: 'add' | 'set';
  product: Product;
  qty: number;
}

export function reduceNormalSearchKey(params: {
  state: NormalBillingFlowState;
  key: 'ArrowDown' | 'ArrowUp' | 'Enter' | 'Escape';
  products: Product[];
  cart: CartItem[];
  instantExactAdd: boolean;
  outOfStockBehavior: OutOfStockBehavior;
}): { state: NormalBillingFlowState; commit?: NormalFlowCommitEffect } {
  const { state, key, products, cart, instantExactAdd, outOfStockBehavior } = params;
  const parsed = parseNormalSearchInput(state.query);
  const results = rankNormalBillingProducts(products, parsed.searchTerm, 8);

  if (key === 'Escape') {
    return {
      state: {
        ...state,
        query: '',
        highlightedIndex: 0,
        selectedProduct: null,
        qtyInput: '1',
        qtyMode: 'add',
        activeFocus: 'search',
        feedback: null,
      },
    };
  }

  if (key === 'ArrowDown') {
    if (results.length === 0) return { state };
    return {
      state: {
        ...state,
        highlightedIndex: (state.highlightedIndex + 1) % results.length,
      },
    };
  }

  if (key === 'ArrowUp') {
    if (results.length === 0) return { state };
    return {
      state: {
        ...state,
        highlightedIndex: (state.highlightedIndex - 1 + results.length) % results.length,
      },
    };
  }

  // Enter in Search box
  if (!parsed.searchTerm || results.length === 0) {
    return { state };
  }

  // Optional setting: exact barcode or shortcut-number match + Enter adds instantly
  if (instantExactAdd) {
    const exactHit = findExactBarcodeOrShortcutMatch(products, parsed.searchTerm);
    if (exactHit) {
      const qtyToAdd = parsed.qtyPrefix ?? 1;
      const qtyCheck = parseAndValidateNormalQty(String(qtyToAdd), exactHit.unit);
      if (!qtyCheck.valid) {
        return {
          state: {
            ...state,
            feedback: { type: 'error', message: qtyCheck.error || 'Invalid quantity.' },
          },
        };
      }
      const existing = getProductCartQty(cart, exactHit.id);
      const resulting = Math.round((existing + qtyCheck.value) * 1000) / 1000;
      const stockCheck = evaluateOutOfStockPolicy({
        product: exactHit,
        resultingCartQty: resulting,
        behavior: outOfStockBehavior,
      });
      if (!stockCheck.allowed) {
        return {
          state: {
            ...state,
            feedback: { type: 'error', message: stockCheck.blockReason || 'Out of stock.' },
          },
        };
      }
      return {
        state: {
          ...createInitialNormalFlowState(),
          feedback: stockCheck.warning
            ? { type: 'warning', message: stockCheck.warning }
            : null,
        },
        commit: { kind: 'add', product: exactHit, qty: qtyCheck.value },
      };
    }
  }

  const chosen = results[Math.min(state.highlightedIndex, results.length - 1)]?.product;
  if (!chosen) return { state };

  const initialQtyStr = parsed.rawQtyText ?? '1';
  return {
    state: {
      ...state,
      selectedProduct: chosen,
      qtyInput: initialQtyStr,
      qtyMode: 'add',
      activeFocus: 'qty',
      feedback: null,
    },
  };
}

export function reduceNormalQtyKey(params: {
  state: NormalBillingFlowState;
  key: 'Enter' | 'Escape';
  cart: CartItem[];
  outOfStockBehavior: OutOfStockBehavior;
}): { state: NormalBillingFlowState; commit?: NormalFlowCommitEffect } {
  const { state, key, cart, outOfStockBehavior } = params;

  if (key === 'Escape') {
    return {
      state: {
        ...state,
        selectedProduct: null,
        qtyInput: '1',
        qtyMode: 'add',
        activeFocus: 'search',
        feedback: null,
      },
    };
  }

  // Enter in Qty box -> validate & commit
  const product = state.selectedProduct;
  if (!product) {
    return { state: { ...state, activeFocus: 'search' } };
  }

  const parsedQty = parseAndValidateNormalQty(state.qtyInput, product.unit);
  if (!parsedQty.valid) {
    return {
      state: {
        ...state,
        feedback: { type: 'error', message: parsedQty.error || 'Invalid quantity.' },
      },
    };
  }

  const existing = getProductCartQty(cart, product.id);
  const { resultingQty } = computeCartQtyPreview(existing, parsedQty.value, state.qtyMode);
  const stockCheck = evaluateOutOfStockPolicy({
    product,
    resultingCartQty: resultingQty,
    behavior: outOfStockBehavior,
  });

  if (!stockCheck.allowed) {
    return {
      state: {
        ...state,
        feedback: { type: 'error', message: stockCheck.blockReason || 'Out of stock.' },
      },
    };
  }

  return {
    state: {
      ...createInitialNormalFlowState(),
      feedback: stockCheck.warning
        ? { type: 'warning', message: stockCheck.warning }
        : null,
    },
    commit: {
      kind: state.qtyMode,
      product,
      qty: parsedQty.value,
    },
  };
}
