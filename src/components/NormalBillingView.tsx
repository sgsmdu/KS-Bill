import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CornerDownLeft,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { OutOfStockBehavior } from '../types/adminSettings';
import { CartItem, Product } from '../types/billing';
import {
  calculateLineMetrics,
  formatCompactPrice,
  formatCurrency,
} from '../utils/billing';
import {
  NormalBillingFlowState,
  NormalFlowCommitEffect,
  computeCartQtyPreview,
  createInitialNormalFlowState,
  evaluateOutOfStockPolicy,
  getProductCartQty,
  isDecimalUnit,
  parseAndValidateNormalQty,
  parseNormalSearchInput,
  rankNormalBillingProducts,
  reduceNormalQtyKey,
  reduceNormalSearchKey,
} from '../utils/normalBillingSearch';
import { playWarningTone } from '../utils/soundCues';

interface NormalBillingViewProps {
  products: Product[];
  cart: CartItem[];
  taxEnabled: boolean;
  soundEnabled?: boolean;
  outOfStockBehavior?: OutOfStockBehavior;
  instantExactAdd?: boolean;
  searchShortcutHint?: string;
  onAddProduct: (product: Product, qty?: number) => void;
  onUpdateQty: (productId: string, qty: number, rate?: number) => void;
  onUpdateRate: (productId: string, rate: number) => void;
  onUpdateDiscount: (productId: string, discountPercent: number) => void;
  onRemoveItem: (productId: string, rate?: number) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
}

export const NormalBillingView: React.FC<NormalBillingViewProps> = ({
  products,
  cart,
  taxEnabled,
  soundEnabled = true,
  outOfStockBehavior = 'block',
  instantExactAdd = false,
  searchShortcutHint = 'Alt+S',
  onAddProduct,
  onUpdateQty,
  onUpdateRate,
  onUpdateDiscount,
  onRemoveItem,
  searchInputRef,
}) => {
  const [flow, setFlow] = useState<NormalBillingFlowState>(createInitialNormalFlowState);
  const containerRef = useRef<HTMLDivElement>(null);
  const qtyInputRef = useRef<HTMLInputElement>(null);

  const parsedQuery = useMemo(() => parseNormalSearchInput(flow.query), [flow.query]);

  // Results appear ONLY after typing (never on empty focus)
  const rankedMatches = useMemo(() => {
    if (!parsedQuery.searchTerm) return [];
    return rankNormalBillingProducts(products, parsedQuery.searchTerm, 8);
  }, [products, parsedQuery.searchTerm]);

  const showResultsList =
    parsedQuery.searchTerm.length > 0 && flow.activeFocus === 'search' && !flow.selectedProduct;

  const quickPickProducts = useMemo(() => products.slice(0, 6), [products]);

  const focusQtyInputAndSelect = () => {
    requestAnimationFrame(() => {
      const el = qtyInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const focusSearchInputSync = () => {
    const el = searchInputRef.current;
    if (el) {
      el.focus();
    }
  };

  useEffect(() => {
    if (flow.activeFocus === 'qty' && flow.selectedProduct) {
      focusQtyInputAndSelect();
    }
  }, [flow.activeFocus, flow.selectedProduct]);

  const applyCommitEffect = (commit?: NormalFlowCommitEffect) => {
    if (!commit) return;
    if (commit.kind === 'set') {
      const inCart = cart.find((c) => c.productId === commit.product.id);
      if (inCart) {
        onUpdateQty(commit.product.id, commit.qty, inCart.rate);
      } else {
        onAddProduct(commit.product, commit.qty);
      }
    } else {
      onAddProduct(commit.product, commit.qty);
    }
  };

  const handleSelectRowForQty = (product: Product) => {
    const initialQtyStr = parsedQuery.rawQtyText ?? '1';
    setFlow((prev) => ({
      ...prev,
      selectedProduct: product,
      qtyInput: initialQtyStr,
      qtyMode: 'add',
      activeFocus: 'qty',
      feedback: null,
    }));
    // Focus synchronously inside click handler to keep mobile virtual keyboard open
    setTimeout(() => {
      qtyInputRef.current?.focus();
      qtyInputRef.current?.select();
    }, 0);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      e.key !== 'ArrowDown' &&
      e.key !== 'ArrowUp' &&
      e.key !== 'Enter' &&
      e.key !== 'Escape'
    ) {
      return;
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (rankedMatches.length === 0) return;
      e.preventDefault();
    } else if (e.key === 'Enter') {
      if (!parsedQuery.searchTerm) return;
      e.preventDefault();
    } else if (e.key === 'Escape') {
      if (!flow.query && !flow.selectedProduct) return;
      e.preventDefault();
    }

    const res = reduceNormalSearchKey({
      state: flow,
      key: e.key,
      products,
      cart,
      instantExactAdd,
      outOfStockBehavior,
    });

    setFlow(res.state);
    if (res.state.feedback?.type === 'error') {
      playWarningTone(soundEnabled);
    }
    if (res.commit) {
      applyCommitEffect(res.commit);
      focusSearchInputSync();
    } else if (res.state.activeFocus === 'qty') {
      qtyInputRef.current?.focus();
      qtyInputRef.current?.select();
    }
  };

  const handleCommitFromQty = () => {
    const res = reduceNormalQtyKey({
      state: flow,
      key: 'Enter',
      cart,
      outOfStockBehavior,
    });
    setFlow(res.state);
    if (res.state.feedback?.type === 'error') {
      playWarningTone(soundEnabled);
    }
    if (res.commit) {
      applyCommitEffect(res.commit);
      // Synchronous focus back to search box keeps mobile virtual keyboard open
      focusSearchInputSync();
    }
  };

  const handleQtyKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCommitFromQty();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      const res = reduceNormalQtyKey({
        state: flow,
        key: 'Escape',
        cart,
        outOfStockBehavior,
      });
      setFlow(res.state);
      focusSearchInputSync();
    }
  };

  const handleQuickAddChip = (product: Product) => {
    const existing = getProductCartQty(cart, product.id);
    const stockCheck = evaluateOutOfStockPolicy({
      product,
      resultingCartQty: existing + 1,
      behavior: outOfStockBehavior,
    });
    if (!stockCheck.allowed) {
      playWarningTone(soundEnabled);
      setFlow((prev) => ({
        ...prev,
        feedback: { type: 'error', message: stockCheck.blockReason || 'Out of stock.' },
      }));
      return;
    }
    onAddProduct(product, 1);
    setFlow((prev) => ({
      ...prev,
      feedback: stockCheck.warning
        ? { type: 'warning', message: stockCheck.warning }
        : null,
    }));
  };

  const selectedExistingCartQty = flow.selectedProduct
    ? getProductCartQty(cart, flow.selectedProduct.id)
    : 0;
  const selectedAllowsDecimal = isDecimalUnit(flow.selectedProduct?.unit);
  const parsedDraftQty = flow.selectedProduct
    ? parseAndValidateNormalQty(flow.qtyInput, flow.selectedProduct.unit)
    : null;
  const cartQtyPreview =
    flow.selectedProduct && selectedExistingCartQty > 0 && parsedDraftQty?.valid
      ? computeCartQtyPreview(selectedExistingCartQty, parsedDraftQty.value, flow.qtyMode)
      : null;

  return (
    <div
      data-testid="normal-billing-view"
      className="w-full max-w-full min-w-0 h-full min-h-0 flex flex-col gap-1.5 sm:gap-2 overflow-hidden overflow-x-hidden"
    >
      {/* Fast Keyboard-First Entry Bar */}
      <div
        ref={containerRef}
        className="w-full max-w-full min-w-0 shrink-0 bg-white border border-slate-200 rounded-xl p-2 sm:p-3 space-y-1.5 sm:space-y-2"
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="normal-item-search"
                className="block text-xs font-semibold text-slate-700"
              >
                Search Item / பொருள் தேடல்
                {parsedQuery.qtyPrefix !== null && (
                  <span
                    data-testid="normal-qty-prefix-badge"
                    className="ml-2 inline-flex items-center rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-blue-800"
                  >
                    Qty × {parsedQuery.rawQtyText}
                  </span>
                )}
              </label>
              <span className="hidden sm:inline text-[10.5px] text-slate-400 font-mono">
                Type &ldquo;3*dell&rdquo; for qty prefix · {searchShortcutHint} / &ldquo;/&rdquo;
              </span>
            </div>
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                id="normal-item-search"
                data-testid="normal-item-search"
                type="text"
                value={flow.query}
                onFocus={() => {
                  // Clicking/focusing search box shows NOTHING until user types
                  setFlow((prev) => ({
                    ...prev,
                    activeFocus: 'search',
                  }));
                }}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setFlow((prev) => ({
                    ...prev,
                    query: nextVal,
                    highlightedIndex: 0,
                    selectedProduct: null,
                    activeFocus: 'search',
                    feedback: null,
                  }));
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder='Type shortcut #, name (English/தமிழ்), barcode, or "3*dell"...'
                autoComplete="off"
                className="w-full h-10 pl-9 pr-8 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
              {flow.query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setFlow((prev) => ({
                      ...prev,
                      query: '',
                      highlightedIndex: 0,
                      selectedProduct: null,
                      activeFocus: 'search',
                      feedback: null,
                    }));
                    focusSearchInputSync();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Instant Ranked Dropdown — ONLY rendered when user has typed non-empty search text */}
            {showResultsList && (
              <div
                role="listbox"
                aria-label="Matching products"
                data-testid="normal-search-results"
                className="absolute left-0 right-0 top-full mt-1.5 z-20 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-80 overflow-y-auto ks-scroll-y"
              >
                {rankedMatches.length === 0 ? (
                  <div className="px-4 py-4 text-center text-xs text-slate-500">
                    No item matches &ldquo;{parsedQuery.searchTerm}&rdquo;.
                  </div>
                ) : (
                  rankedMatches.map((entry, index) => {
                    const { product } = entry;
                    const isHighlighted = index === flow.highlightedIndex;
                    const inCartQty = getProductCartQty(cart, product.id);
                    const isLowOrOut = product.trackStock !== false && product.stock <= 0;

                    return (
                      <button
                        key={product.id}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        data-testid={`normal-search-row-${index}`}
                        onMouseEnter={() =>
                          setFlow((prev) => ({ ...prev, highlightedIndex: index }))
                        }
                        onMouseDown={(e) => {
                          // Prevent input blur flicker on mobile/desktop before moving focus to Qty
                          e.preventDefault();
                        }}
                        onClick={() => handleSelectRowForQty(product)}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left border-b border-slate-100 last:border-b-0 transition-colors cursor-pointer ${
                          isHighlighted ? 'bg-blue-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                              #{product.plu}
                            </span>
                            {product.shortcutCode && (
                              <span className="font-mono text-[10.5px] font-semibold text-blue-700">
                                {product.shortcutCode}
                              </span>
                            )}
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {product.name}
                            </span>
                            {inCartQty > 0 && (
                              <span
                                data-testid={`normal-in-cart-badge-${product.id}`}
                                className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-emerald-800"
                              >
                                In cart: {inCartQty}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                            {product.tamilName && <span>{product.tamilName}</span>}
                            {product.tamilName && <span aria-hidden="true">·</span>}
                            <span className="font-mono">{product.unit}</span>
                            {product.barcode && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{product.barcode}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
                            {formatCompactPrice(product.price)}
                          </div>
                          <div
                            className={`text-[11px] font-mono ${
                              isLowOrOut ? 'text-red-600 font-semibold' : 'text-slate-500'
                            }`}
                          >
                            {product.trackStock === false
                              ? 'Service'
                              : `Stock ${product.stock}`}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Qty Input + Add Line Button */}
          <div className="flex items-end gap-2">
            <div className="w-24 sm:w-28">
              <label
                htmlFor="normal-quick-qty"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Qty {flow.selectedProduct ? `(${flow.selectedProduct.unit})` : ''}
              </label>
              <input
                ref={qtyInputRef}
                id="normal-quick-qty"
                data-testid="normal-qty-input"
                type="text"
                inputMode={selectedAllowsDecimal ? 'decimal' : 'numeric'}
                value={flow.qtyInput}
                onFocus={(e) => {
                  setFlow((prev) => ({ ...prev, activeFocus: 'qty' }));
                  e.target.select();
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  // Restrict characters cleanly while typing
                  const allowedPattern = selectedAllowsDecimal ? /^[0-9]*\.?[0-9]*$/ : /^[0-9]*$/;
                  if (allowedPattern.test(raw)) {
                    setFlow((prev) => ({ ...prev, qtyInput: raw, feedback: null }));
                  }
                }}
                onKeyDown={handleQtyKeyDown}
                placeholder="1"
                autoComplete="off"
                className={`w-full h-10 px-2.5 rounded-lg border bg-white font-mono tabular-nums text-sm text-center text-slate-900 focus:outline-none ${
                  flow.selectedProduct
                    ? 'border-blue-600 ring-2 ring-blue-600/15 font-bold'
                    : 'border-slate-300'
                }`}
              />
            </div>

            <button
              type="button"
              data-testid="normal-add-line-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (flow.selectedProduct) {
                  handleCommitFromQty();
                } else if (rankedMatches[flow.highlightedIndex]) {
                  handleSelectRowForQty(rankedMatches[flow.highlightedIndex].product);
                }
              }}
              disabled={!flow.selectedProduct && rankedMatches.length === 0}
              className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{flow.selectedProduct ? 'Confirm (Enter)' : 'Select'}</span>
            </button>
          </div>
        </div>

        {/* Selected Product Banner + In-Cart Delta Preview + Set Exact Qty Toggle */}
        {flow.selectedProduct && (
          <div
            data-testid="normal-selected-product-bar"
            className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="min-w-0">
              <span className="font-mono font-bold text-blue-800 mr-1.5">
                #{flow.selectedProduct.plu}
              </span>
              <span className="font-bold text-slate-900">{flow.selectedProduct.name}</span>
              <span className="font-mono text-slate-600 ml-2">
                {formatCompactPrice(flow.selectedProduct.price)} / {flow.selectedProduct.unit}
              </span>
              {cartQtyPreview?.previewText && (
                <span
                  data-testid="normal-cart-qty-preview"
                  className="ml-2 inline-flex items-center rounded bg-emerald-100 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-900"
                >
                  {cartQtyPreview.previewText}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selectedExistingCartQty > 0 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="normal-set-exact-qty-toggle"
                    checked={flow.qtyMode === 'set'}
                    onChange={(e) => {
                      setFlow((prev) => ({
                        ...prev,
                        qtyMode: e.target.checked ? 'set' : 'add',
                      }));
                      qtyInputRef.current?.focus();
                      qtyInputRef.current?.select();
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                  />
                  <span>Set exact quantity</span>
                </label>
              )}
              <button
                type="button"
                onClick={() => {
                  setFlow((prev) => ({
                    ...prev,
                    selectedProduct: null,
                    qtyInput: '1',
                    qtyMode: 'add',
                    activeFocus: 'search',
                  }));
                  focusSearchInputSync();
                }}
                className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Esc: Back
              </button>
            </div>
          </div>
        )}

        {/* Inline Out-of-Stock / Validation Feedback */}
        {flow.feedback && (
          <div
            role="alert"
            data-testid="normal-flow-feedback"
            className={`rounded-lg border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
              flow.feedback.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex items-center gap-2">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  flow.feedback.type === 'error' ? 'text-red-600' : 'text-amber-600'
                }`}
                aria-hidden="true"
              />
              <span>{flow.feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFlow((prev) => ({ ...prev, feedback: null }))}
              aria-label="Dismiss message"
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Fast-moving item Quick Add chips (never auto-opens dropdown) */}
        <div className="pt-2 border-t border-slate-100 flex items-center flex-wrap gap-1.5">
          <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap mr-0.5">
            Quick Add:
          </span>
          {quickPickProducts.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleQuickAddChip(p)}
              className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-[11px] font-medium text-slate-700 hover:text-blue-800 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <span className="font-mono text-[10px] text-slate-400 mr-1">#{p.plu}</span>
              {p.shortName}
            </button>
          ))}
        </div>
      </div>

      {/* Invoice Line Items Table */}
      <div className="w-full max-w-full min-w-0 flex-1 min-h-0 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        <div className="shrink-0 px-3 sm:px-3.5 py-2 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <h2 className="text-xs font-bold text-slate-800 tracking-tight">
            Invoice Line Items
          </h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {cart.length} {cart.length === 1 ? 'line' : 'lines'}
          </span>
        </div>

        {cart.length === 0 ? (
          <div className="px-4 py-6 pb-20 lg:pb-6 text-center flex-1 flex flex-col items-center justify-center">
            <p className="text-sm font-semibold text-slate-800">
              Ready for fast keyboard billing
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Type shortcut #, name, or barcode above, then press Enter.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 w-full max-w-full overflow-y-auto overflow-x-hidden lg:overflow-x-auto ks-scroll-y pb-20 lg:pb-0">
            <table className="w-full max-w-full table-fixed sm:table-auto text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/40 text-[11px] font-semibold text-slate-500">
                  <th className="hidden sm:table-cell py-2.5 pl-4 pr-2 w-10">#</th>
                  <th className="py-2 sm:py-2.5 px-2.5 sm:px-2 min-w-0 sm:min-w-[200px]">Item Description</th>
                  <th className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center w-24 sm:w-32">Qty</th>
                  <th className="hidden md:table-cell py-2.5 px-2 text-right w-28">Rate (₹)</th>
                  <th className="hidden md:table-cell py-2.5 px-2 text-right w-20">Disc %</th>
                  <th className="hidden md:table-cell py-2.5 px-2 text-right w-16">GST</th>
                  <th className="py-2 sm:py-2.5 px-2 text-right w-20 sm:w-32">Amount</th>
                  <th className="py-2 sm:py-2.5 pl-1 pr-2 sm:pl-2 sm:pr-4 text-right w-8 sm:w-10">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {cart.map((item, idx) => {
                  const metrics = calculateLineMetrics(item, taxEnabled);
                  const decimalItem = isDecimalUnit(item.unit);
                  return (
                    <tr
                      key={`${item.productId}-${item.rate}`}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="hidden sm:table-cell py-2.5 pl-4 pr-2 font-mono tabular-nums text-xs text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2 sm:py-2.5 px-2.5 sm:px-2 min-w-0">
                        <div className="font-semibold text-slate-900 text-xs sm:text-sm leading-snug truncate">
                          {item.name}
                        </div>
                        <div className="text-[10.5px] sm:text-[11px] text-slate-500 font-mono truncate">
                          #{item.plu} · <span className="md:hidden">{formatCurrency(item.rate)} · </span>{item.unit}
                        </div>
                      </td>
                      <td className="py-2 sm:py-2.5 px-1 sm:px-2 text-center">
                        <div className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.productId, item.qty - 1, item.rate)}
                            aria-label={`Decrease quantity for ${item.shortName}`}
                            className="w-6 h-7 sm:w-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-l-lg cursor-pointer"
                          >
                            <Minus className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <input
                            type="number"
                            min={decimalItem ? 0.1 : 1}
                            step={decimalItem ? '0.1' : '1'}
                            max={9999}
                            value={item.qty}
                            aria-label={`Quantity for ${item.shortName}`}
                            onChange={(e) => {
                              const v = decimalItem
                                ? parseFloat(e.target.value)
                                : parseInt(e.target.value, 10);
                              if (Number.isFinite(v) && v > 0) {
                                onUpdateQty(item.productId, v, item.rate);
                              }
                            }}
                            className="w-9 sm:w-12 h-7 text-center font-mono tabular-nums text-xs font-semibold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.productId, item.qty + 1, item.rate)}
                            aria-label={`Increase quantity for ${item.shortName}`}
                            className="w-6 h-7 sm:w-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-r-lg cursor-pointer"
                          >
                            <Plus className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                      <td className="hidden md:table-cell py-2.5 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step="1"
                          value={item.rate}
                          aria-label={`Unit rate for ${item.shortName}`}
                          onChange={(e) =>
                            onUpdateRate(item.productId, parseFloat(e.target.value))
                          }
                          className="w-24 h-7 px-2 text-right rounded-md border border-slate-200 bg-white font-mono tabular-nums text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="hidden md:table-cell py-2.5 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="1"
                          value={item.discountPercent}
                          aria-label={`Discount percentage for ${item.shortName}`}
                          onChange={(e) =>
                            onUpdateDiscount(item.productId, parseFloat(e.target.value))
                          }
                          className="w-16 h-7 px-1.5 text-right rounded-md border border-slate-200 bg-white font-mono tabular-nums text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="hidden md:table-cell py-2.5 px-2 text-right font-mono tabular-nums text-xs text-slate-500">
                        {taxEnabled ? `${item.taxRate}%` : '0%'}
                      </td>
                      <td className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-right font-mono tabular-nums text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrency(metrics.lineTotal)}
                      </td>
                      <td className="py-2 sm:py-2.5 pl-1 pr-2 sm:pl-2 sm:pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.productId, item.rate)}
                          aria-label={`Remove ${item.shortName}`}
                          className="p-1 sm:p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Quiet desktop-only keyboard hint bar */}
        <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/50 text-[11px] text-slate-500 hidden lg:flex items-center justify-between">
          <span>
            Keyboard flow: <strong className="font-mono text-slate-700">↑/↓</strong> Navigate ·{' '}
            <strong className="font-mono text-slate-700">Enter</strong> Select → Qty → Add ·{' '}
            <strong className="font-mono text-slate-700">Esc</strong> Back / Clear
          </span>
          <span>Inline Qty, Rate &amp; Discount editable</span>
        </div>
      </div>
    </div>
  );
};
