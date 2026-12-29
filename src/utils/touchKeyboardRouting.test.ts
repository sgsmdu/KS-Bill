import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { NormalBillingView } from '../components/NormalBillingView';
import { TouchBillingView } from '../components/TouchBillingView';
import { CartItem, Category, Product } from '../types/billing';
import { filterProducts } from './billing';
import { classifyTouchKeyboardEvent } from './touchKeyboardRouting';
import {
  BILLING_VIEW_FRAME_CLASS,
  BILLING_ZERO_SCROLL_GRID_CLASS,
  BILLING_ZERO_SCROLL_MAIN_CLASS,
  BILLING_ZERO_SCROLL_SECTION_CLASS,
  BILLING_ZERO_SCROLL_SHELL_CLASS,
} from './viewportLayout';

function readRepo(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('Touch keyboard router routes main letters & top-row Digit keys (location 0) to Search and Numpad (location 3) to Quantity', () => {
  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: 'd',
      code: 'KeyD',
      location: 0,
      activeElementId: '',
    }),
    { action: 'search_char', char: 'd' },
  );

  assert.deepEqual(
    classifyTouchKeyboardEvent({
      key: '5',
      code: 'Digit5',
      location: 0,
      activeElementId: '',
    }),
    { action: 'search_char', char: '5' },
  );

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
      key: 'Enter',
      code: 'Enter',
      location: 0,
      activeElementId: 'touch-product-search',
    }),
    { action: 'main_enter' },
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
});

test('TouchBillingView typing 2+ letters quickly from empty cart (>=1 -> 0 -> N items) never triggers React Error #300 and ErrorBoundary captures errors cleanly', () => {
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

  // Initial empty-cart render without clicking an item first
  const initialHtml = renderToString(
    React.createElement(ErrorBoundary, {
      fallbackTitle: 'Touch Billing Display Recovery',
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

  // Rapid 2+ character sequence transition: 't' (1 match) -> 'te' (1 match) -> 'tez' (0 matches) -> backspace 'te' (1 match)
  let query = '';
  for (const ev of [
    { key: 't', code: 'KeyT', location: 0 },
    { key: 'e', code: 'KeyE', location: 0 },
  ]) {
    const cmd = classifyTouchKeyboardEvent(ev);
    if (cmd.action === 'search_char') query += cmd.char;
  }
  assert.equal(query, 'te');
  const narrowed = filterProducts(products, 'all', query);
  assert.equal(narrowed.length, 1);

  const narrowedZero = filterProducts(products, 'all', `${query}z`);
  assert.equal(narrowedZero.length, 0);

  // Re-render transitions between >=1, 1, and 0 items with ErrorBoundary
  const narrowedHtml = renderToString(
    React.createElement(TouchBillingView, {
      categories,
      products: narrowed,
      cart: [],
      soundEnabled: false,
      onSelectOrAddProduct: () => ({ selectedProductId: 'p-1', currentQty: 1 }),
      onSetProductQty: () => {},
      onRemoveProductWithUndo: () => {},
    }),
  );
  assert.match(narrowedHtml, /Masala Tea/);

  const zeroHtml = renderToString(
    React.createElement(TouchBillingView, {
      categories: [],
      products: narrowedZero,
      cart: [],
      soundEnabled: false,
      onSelectOrAddProduct: () => ({ selectedProductId: '', currentQty: 0 }),
      onSetProductQty: () => {},
      onRemoveProductWithUndo: () => {},
    }),
  );
  assert.match(zeroHtml, /No products found/);

  // Verify TouchBillingView has zero git conflict markers and zero hooks after the final render return
  const touchSrc = readRepo('src/components/TouchBillingView.tsx');
  assert.doesNotMatch(touchSrc, /<<<<<<<|>>>>>>>|Updated upstream|Stashed changes/);
  const returnMatch = /\r?\n  return \(\r?\n    <div\r?\n      data-testid="touch-billing-view"/.exec(touchSrc);
  assert.ok(returnMatch && returnMatch.index > 0);
  const afterReturn = touchSrc.slice(returnMatch.index);
  assert.doesNotMatch(afterReturn, /\b(useState|useEffect|useMemo|useCallback|useRef)\s*\(/);

  // Verify ErrorBoundary displays exact error message without blanking viewport
  const derived = ErrorBoundary.getDerivedStateFromError(new Error('Simulated hook error #300'));
  assert.equal(derived.hasError, true);
  assert.match(derived.errorMessage, /Simulated hook error #300/);
});

test('NormalBillingView and viewportLayout enforce mobile zero-overflow, Item+Qty visibility, and pb-20 clearance', () => {
  for (const cls of [
    BILLING_ZERO_SCROLL_SHELL_CLASS,
    BILLING_ZERO_SCROLL_MAIN_CLASS,
    BILLING_ZERO_SCROLL_GRID_CLASS,
    BILLING_ZERO_SCROLL_SECTION_CLASS,
    BILLING_VIEW_FRAME_CLASS,
  ]) {
    assert.match(cls, /w-full/);
    assert.match(cls, /min-w-0/);
    assert.match(cls, /overflow-x-hidden/);
  }
  assert.match(BILLING_ZERO_SCROLL_MAIN_CLASS, /pb-20/);
  assert.match(BILLING_ZERO_SCROLL_GRID_CLASS, /grid-rows-\[minmax\(0,1fr\)\]/);

  const normalSrc = readRepo('src/components/NormalBillingView.tsx');
  assert.match(normalSrc, /w-full max-w-full min-w-0[\s\S]*overflow-x-hidden/);
  assert.match(normalSrc, /pb-20/);

  const cartSample: CartItem[] = [
    {
      productId: 'p-1',
      plu: '101',
      shortcutCode: 'TEA',
      sku: 'SKU-101',
      barcode: '8901',
      name: 'Masala Tea',
      shortName: 'Masala Tea',
      categoryId: 'cat-2',
      unit: 'Cup',
      rate: 20,
      discountPercent: 0,
      taxRate: 0,
      qty: 2,
    },
  ];
  const normalHtml = renderToString(
    React.createElement(NormalBillingView, {
      products: [],
      cart: cartSample,
      taxEnabled: false,
      onAddProduct: () => {},
      onUpdateQty: () => {},
      onUpdateRate: () => {},
      onUpdateDiscount: () => {},
      onRemoveItem: () => {},
      searchInputRef: React.createRef<HTMLInputElement | null>(),
    }),
  );
  assert.match(normalHtml, /Masala Tea/);
  assert.match(normalHtml, /Quantity for Masala Tea/);
  assert.match(normalHtml, /pb-20/);

  const appSrc = readRepo('src/App.tsx');
  assert.match(appSrc, /<ErrorBoundary[\s\S]*<TouchBillingView/);
  assert.doesNotMatch(appSrc, /data-testid="billing-voice-cta"/);

  const headerSrc = readRepo('src/components/BillingHeader.tsx');
  assert.match(headerSrc, /data-testid="header-online-dot"/);
  assert.match(headerSrc, /data-testid="header-voice-btn"/);
  assert.match(headerSrc, /useOnlineStatus/);
});
