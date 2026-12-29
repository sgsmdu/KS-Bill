import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
<<<<<<< HEAD
import React from 'react';
import { renderToString } from 'react-dom/server';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { TouchBillingView } from '../components/TouchBillingView';
import { Category, Product } from '../types/billing';
import { KotDishMaster } from '../types/kot';
import { filterProducts } from './billing';
=======
import { Category, Product } from '../types/billing';
import { KotDishMaster } from '../types/kot';
>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524
import {
  classifyTouchKeyboardEvent,
  filterServantDishesTwoRow,
  resolveServantFoodTypeCategories,
} from './touchKeyboardRouting';
import { BILLING_ZERO_SCROLL_GRID_CLASS } from './viewportLayout';

function readRepo(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('Touch keyboard router sends main letters & top-row Digit keys (location 0) to Search', () => {
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: 'd',
      code: 'KeyD',
      location: 0,
      activeElementId: '',
    }),
    { action: 'search_char', char: 'd' },
  );

  // Top-row number keys (location === 0) go to Item Search, NOT Quantity keypad
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: '5',
      code: 'Digit5',
      location: 0,
      activeElementId: '',
    }),
    { action: 'search_char', char: '5' },
  );

  // Main keyboard Enter confirms cleanly (never dead)
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: 'Enter',
      code: 'Enter',
      location: 0,
      activeElementId: 'touch-product-search',
    }),
    { action: 'main_enter' },
  );
});

test('Touch keyboard router sends Numpad keys (location 3) to Quantity even when search is focused', () => {
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: '3',
      code: 'Numpad3',
      location: 3,
      activeElementId: 'touch-product-search',
    }),
    { action: 'numpad_digit', digit: '3' },
  );

  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: '0',
      code: 'Numpad0',
      location: 3,
      activeElementId: 'touch-product-search',
    }),
    { action: 'numpad_digit', digit: '0' },
  );

  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: '+',
      code: 'NumpadAdd',
      location: 3,
    }),
    { action: 'numpad_mode', mode: 'PLUS' },
  );

  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: 'Enter',
      code: 'NumpadEnter',
      location: 3,
      activeElementId: 'touch-product-search',
    }),
    { action: 'numpad_confirm' },
  );

  // Modal open disables background routing
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: '3',
      code: 'Numpad3',
      location: 3,
      modalOpen: true,
    }),
    { action: 'none' },
  );
});

<<<<<<< HEAD
test('TouchBillingView renders cleanly from initial empty cart across search + numpad state without hooks order mismatch (#300)', () => {
  const categories: Category[] = [
    { id: 'all', name: 'All', code: 'C00', shortCode: 'ALL', accentBg: 'bg-slate-100', accentText: 'text-slate-700' },
    { id: 'cat-1', name: 'Snacks', code: 'C01', shortCode: 'SNK', accentBg: 'bg-amber-50', accentText: 'text-amber-800' },
    { id: 'cat-2', name: 'Drinks', code: 'C02', shortCode: 'DRK', accentBg: 'bg-blue-50', accentText: 'text-blue-700' },
  ];
  const products: Product[] = [
    {
      id: 'p-1',
      plu: '101',
      sku: 'SKU-101',
      shortcutCode: 'TEA',
      barcode: '8901',
      name: 'Masala Tea',
      shortName: 'Masala Tea',
      tamilName: 'மசாலா டீ',
      categoryId: 'cat-2',
      price: 20,
      taxRate: 0,
      unit: 'Cup',
      stock: 50,
    },
    {
      id: 'p-2',
      plu: '102',
      sku: 'SKU-102',
      shortcutCode: 'SAM',
      barcode: '8902',
      name: 'Samosa',
      shortName: 'Samosa',
      tamilName: '',
      categoryId: 'cat-1',
      price: 15,
      taxRate: 0,
      unit: 'Nos',
      stock: 30,
    },
  ];

  // 1. Initial render (empty cart, no item clicked yet)
  const initialHtml = renderToString(
    React.createElement(ErrorBoundary, {
      fallbackTitle: 'Touch Billing Error',
      children: React.createElement(TouchBillingView, {
        categories,
        products,
        cart: [],
        soundEnabled: false,
        onSelectOrAddProduct: () => ({ selectedProductId: 'p-1', currentQty: 1 }),
        onSetProductQty: () => {},
        onRemoveProductWithUndo: () => {},
      }),
    }),
  );
  assert.match(initialHtml, /touch-billing-view/);
  assert.match(initialHtml, /Masala Tea/);

  // 2. Simulate typing search keys & numpad keys from initial empty cart state
  let search = '';
  for (const ev of [
    { key: '1', code: 'Digit1', location: 0 },
    { key: '0', code: 'Digit0', location: 0 },
  ]) {
    const cmd = classifyTouchKeyboardEvent(ev);
    if (cmd.action === 'search_char') search += cmd.char;
  }
  assert.equal(search, '10');
  const narrowed = filterProducts(products, 'all', search);
  assert.equal(narrowed.length, 2);

  // Pressing Numpad3 before selecting an item routes cleanly without crashing
  const numpadBeforeSelect = classifyTouchKeyboardEvent({
    key: '3',
    code: 'Numpad3',
    location: 3,
    activeElementId: 'touch-product-search',
  });
  assert.deepEqual(numpadBeforeSelect, { action: 'numpad_digit', digit: '3' });

  // Render when narrowed down to 0 items vs 1 item in cart (would throw React #300 if any hook lived inside .map!)
  const emptyFilteredHtml = renderToString(
    React.createElement(TouchBillingView, {
      categories: [],
      products: [],
      cart: [],
      soundEnabled: false,
      onSelectOrAddProduct: () => ({ selectedProductId: '', currentQty: 0 }),
      onSetProductQty: () => {},
      onRemoveProductWithUndo: () => {},
    }),
  );
  assert.match(emptyFilteredHtml, /No products found/);

  // 3. Static structural guard: no React hooks anywhere after the first component return in TouchBillingView
  const touchSrc = readRepo('src/components/TouchBillingView.tsx');
  const returnMatch = /\r?\n  return \(\r?\n    <div\r?\n      data-testid="touch-billing-view"/.exec(touchSrc);
  assert.ok(returnMatch && returnMatch.index > 0);
  const afterReturn = touchSrc.slice(returnMatch.index);
  assert.doesNotMatch(afterReturn, /\b(useState|useEffect|useMemo|useCallback|useRef)\s*\(/);

  // 4. ErrorBoundary catches rendering errors cleanly and offers recovery UI
  const derived = ErrorBoundary.getDerivedStateFromError(new Error('Simulated Touch UI failure'));
  assert.equal(derived.hasError, true);
  assert.match(derived.errorMessage, /Simulated Touch UI failure/);
});

=======
>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524
test('Table Servant 2-row filters sync Row 2 Food Type with store categories and combine with Row 1 Cooking Category', () => {
  const storeCategories: Category[] = [
    { id: 'all', name: 'All', code: 'C00', shortCode: 'ALL', accentBg: 'bg-slate-100', accentText: 'text-slate-700' },
    { id: 'cat-veg', name: 'South Veg', code: 'C01', shortCode: 'VEG', accentBg: 'bg-emerald-50', accentText: 'text-emerald-800' },
    { id: 'cat-nv', name: 'Non-Veg', code: 'C02', shortCode: 'NVG', accentBg: 'bg-rose-50', accentText: 'text-rose-800' },
    { id: 'cat-old', name: 'Archived Old', code: 'C03', shortCode: 'OLD', accentBg: 'bg-slate-100', accentText: 'text-slate-700', hidden: true },
  ];

  const syncedFoodRows = resolveServantFoodTypeCategories(storeCategories);
  assert.deepEqual(
    syncedFoodRows.map((c) => c.id),
    ['all', 'cat-veg', 'cat-nv'],
  );

  const products: Product[] = [
    {
      id: 'p1',
      plu: '101',
      sku: 'SKU-101',
      shortcutCode: 'MD',
      barcode: '890101',
      name: 'Masala Dosa',
      shortName: 'Masala Dosa',
      tamilName: 'மசால் தோசை',
      categoryId: 'cat-veg',
      price: 90,
      taxRate: 5,
      unit: 'Plate',
      stock: 50,
    },
    {
      id: 'p2',
      plu: '102',
      sku: 'SKU-102',
      shortcutCode: 'CB',
      barcode: '890102',
      name: 'Chicken Biryani',
      shortName: 'Chicken Biryani',
      tamilName: '',
      categoryId: 'cat-nv',
      price: 220,
      taxRate: 5,
      unit: 'Plate',
      stock: 30,
    },
    {
      id: 'p3',
      plu: '103',
      sku: 'SKU-103',
      shortcutCode: 'VR',
      barcode: '890103',
      name: 'Veg Kurma',
      shortName: 'Veg Kurma',
      tamilName: '',
      categoryId: 'cat-veg',
      price: 110,
      taxRate: 5,
      unit: 'Bowl',
      stock: 40,
    },
  ];

  const dishes: KotDishMaster[] = [
    {
      id: 'd1',
      productId: 'p1',
      name: 'Masala Dosa',
      shortCode: 'MD',
      category: 'Main',
      rate: 90,
      cookTimeSec: 120,
      prepBufferSec: 15,
      station: 'Main',
      cooktopId: 'cooktop-tawa',
      batchUnitsPerSlot: 2,
    },
    {
      id: 'd2',
      productId: 'p2',
      name: 'Chicken Biryani',
      shortCode: 'CB',
      category: 'Main',
      rate: 220,
      cookTimeSec: 180,
      prepBufferSec: 20,
      station: 'Main',
      cooktopId: 'cooktop-tawa',
      batchUnitsPerSlot: 2,
    },
    {
      id: 'd3',
      productId: 'p3',
      name: 'Veg Kurma',
      shortCode: 'VR',
      category: 'Gravy',
      rate: 110,
      cookTimeSec: 150,
      prepBufferSec: 15,
      station: 'Main',
      cooktopId: 'cooktop-tawa',
      batchUnitsPerSlot: 2,
    },
  ];

<<<<<<< HEAD
=======
  // Row 1 = Main + Row 2 = South Veg -> ONLY Masala Dosa
>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524
  const filteredBoth = filterServantDishesTwoRow({
    dishes,
    catalogProducts: products,
    billingCategories: storeCategories,
    selectedCookingCategory: 'Main',
    selectedFoodCategoryId: 'cat-veg',
  });
  assert.deepEqual(
    filteredBoth.map((r) => r.dish.shortCode),
    ['MD'],
  );

<<<<<<< HEAD
=======
  // Row 1 = All + Row 2 = South Veg -> Masala Dosa & Veg Kurma
>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524
  const filteredFoodOnly = filterServantDishesTwoRow({
    dishes,
    catalogProducts: products,
    billingCategories: storeCategories,
    selectedCookingCategory: 'All',
    selectedFoodCategoryId: 'cat-veg',
  });
  assert.deepEqual(
    filteredFoodOnly.map((r) => r.dish.shortCode),
    ['MD', 'VR'],
  );
});

test('UI layout & header cleanup: Normal mobile 100dvh grid, logo status dot, single Voice button, compact Touch tiles, Servant Touch grid', () => {
  assert.match(BILLING_ZERO_SCROLL_GRID_CLASS, /grid-rows-\[minmax\(0,1fr\)\]/);

  const touchSrc = readRepo('src/components/TouchBillingView.tsx');
  assert.match(touchSrc, /h-11 sm:h-14/);
  assert.doesNotMatch(touchSrc, /aspect-\[4\/3\]/);

  const headerSrc = readRepo('src/components/BillingHeader.tsx');
  assert.match(headerSrc, /data-testid="header-online-dot"/);
  assert.match(headerSrc, /data-testid="header-voice-btn"/);

  const appSrc = readRepo('src/App.tsx');
  assert.doesNotMatch(appSrc, /data-testid="billing-voice-cta"/);
<<<<<<< HEAD
  assert.match(appSrc, /<ErrorBoundary[\s\S]*<TouchBillingView/);
=======
>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524

  const servantSrc = readRepo('src/components/kot/TableServantView.tsx');
  assert.match(servantSrc, /data-testid="servant-cooking-category-row"/);
  assert.match(servantSrc, /data-testid="servant-food-category-row"/);
  assert.match(servantSrc, /TouchQuantityKeypad/);
});
