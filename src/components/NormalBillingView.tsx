import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Search, Trash2, CornerDownLeft } from 'lucide-react';
import { CartItem, Product } from '../types/billing';
import {
  calculateLineMetrics,
  filterProducts,
  formatCompactPrice,
  formatCurrency,
} from '../utils/billing';

interface NormalBillingViewProps {
  products: Product[];
  cart: CartItem[];
  taxEnabled: boolean;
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
  onAddProduct,
  onUpdateQty,
  onUpdateRate,
  onUpdateDiscount,
  onRemoveItem,
  searchInputRef,
}) => {
  const [query, setQuery] = useState('');
  const [quickQty, setQuickQty] = useState('1');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const suggestions = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return products.slice(0, 8);
    return filterProducts(products, 'all', trimmed).slice(0, 8);
  }, [products, query]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const commitProduct = (product: Product) => {
    const qty = Math.max(1, parseInt(quickQty, 10) || 1);
    onAddProduct(product, qty);
    setQuery('');
    setQuickQty('1');
    setDropdownOpen(false);
    searchInputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightedIndex((prev) =>
        suggestions.length > 0 ? (prev + 1) % suggestions.length : 0,
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightedIndex((prev) =>
        suggestions.length > 0 ? (prev - 1 + suggestions.length) % suggestions.length : 0,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (suggestions[highlightedIndex]) {
        commitProduct(suggestions[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  const quickPickProducts = useMemo(() => products.slice(0, 6), [products]);

  return (
    <div className="flex flex-col gap-3">
      {/* Fast Keyboard Entry Bar */}
      <div
        ref={containerRef}
        className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4"
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
          <div className="relative flex-1">
            <label
              htmlFor="normal-item-search"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Add Item by Name, SKU, PLU, or Barcode
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                id="normal-item-search"
                type="text"
                value={query}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Type product name, PLU (101), or barcode (8901001) and press Enter..."
                autoComplete="off"
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
              />
            </div>

            {/* Instant Keyboard Dropdown */}
            {dropdownOpen && (
              <div
                role="listbox"
                aria-label="Matching products"
                className="absolute left-0 right-0 top-full mt-1.5 z-20 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-72 overflow-y-auto ks-scroll-y"
              >
                {suggestions.length === 0 ? (
                  <div className="px-4 py-5 text-center text-xs text-slate-500">
                    No catalog item matches &ldquo;{query}&rdquo;.
                  </div>
                ) : (
                  suggestions.map((product, index) => {
                    const isHighlighted = index === highlightedIndex;
                    return (
                      <button
                        key={product.id}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseEnter={() => setHighlightedIndex(index)}
                        onClick={() => commitProduct(product)}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left border-b border-slate-100 last:border-b-0 transition-colors cursor-pointer ${
                          isHighlighted ? 'bg-blue-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {product.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1.5 mt-0.5">
                            <span>PLU #{product.plu}</span>
                            <span aria-hidden="true">·</span>
                            <span>{product.sku}</span>
                            <span aria-hidden="true">·</span>
                            <span>GST {product.taxRate}%</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
                            {formatCompactPrice(product.price)}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Stock {product.stock}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="flex items-end gap-2">
            <div className="w-20">
              <label
                htmlFor="normal-quick-qty"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Qty
              </label>
              <input
                id="normal-quick-qty"
                type="number"
                min={1}
                max={999}
                value={quickQty}
                onChange={(e) => setQuickQty(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && suggestions[highlightedIndex]) {
                    e.preventDefault();
                    commitProduct(suggestions[highlightedIndex]);
                  }
                }}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-sm text-center text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                if (suggestions[highlightedIndex]) {
                  commitProduct(suggestions[highlightedIndex]);
                }
              }}
              disabled={suggestions.length === 0}
              className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Line</span>
            </button>
          </div>
        </div>

        {/* Fast-moving item quick buttons */}
        <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center flex-wrap gap-1.5">
          <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap mr-0.5">
            Quick Add:
          </span>
          {quickPickProducts.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onAddProduct(p, 1)}
              className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-[11px] font-medium text-slate-700 hover:text-blue-800 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <span className="font-mono text-[10px] text-slate-400 mr-1">#{p.plu}</span>
              {p.shortName}
            </button>
          ))}
        </div>
      </div>

      {/* Invoice Line Items Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <h2 className="text-xs font-bold text-slate-800 tracking-tight">
            Invoice Line Items
          </h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {cart.length} {cart.length === 1 ? 'line' : 'lines'}
          </span>
        </div>

        {cart.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              Ready for fast invoice entry
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Start typing a product name, PLU, or barcode above, or tap any quick-add item below to begin billing.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {products.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onAddProduct(p, 1)}
                  className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/50 text-xs font-medium text-slate-800 transition-colors cursor-pointer"
                >
                  + {p.shortName}{' '}
                  <span className="font-mono tabular-nums text-blue-700 ml-1">
                    {formatCompactPrice(p.price)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/40 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-2 w-10">#</th>
                  <th className="py-2.5 px-2 min-w-[200px]">Item Description</th>
                  <th className="py-2.5 px-2 text-center w-32">Qty</th>
                  <th className="py-2.5 px-2 text-right w-28">Rate (₹)</th>
                  <th className="py-2.5 px-2 text-right w-20">Disc %</th>
                  <th className="py-2.5 px-2 text-right w-16">GST</th>
                  <th className="py-2.5 px-2 text-right w-32">Amount</th>
                  <th className="py-2.5 pl-2 pr-4 text-right w-10">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {cart.map((item, idx) => {
                  const metrics = calculateLineMetrics(item, taxEnabled);
                  return (
                    <tr
                      key={`${item.productId}-${item.rate}`}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-2.5 pl-4 pr-2 font-mono tabular-nums text-xs text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-semibold text-slate-900 text-xs sm:text-sm leading-snug">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          #{item.plu} · {item.sku} · {item.unit}
                        </div>
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.productId, item.qty - 1, item.rate)}
                            aria-label={`Decrease quantity for ${item.shortName}`}
                            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-l-lg cursor-pointer"
                          >
                            <Minus className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={9999}
                            value={item.qty}
                            aria-label={`Quantity for ${item.shortName}`}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              if (Number.isFinite(v) && v >= 1) {
                                onUpdateQty(item.productId, v, item.rate);
                              }
                            }}
                            className="w-11 h-7 text-center font-mono tabular-nums text-xs font-semibold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.productId, item.qty + 1, item.rate)}
                            aria-label={`Increase quantity for ${item.shortName}`}
                            className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-r-lg cursor-pointer"
                          >
                            <Plus className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right">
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
                      <td className="py-2.5 px-2 text-right">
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
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs text-slate-500">
                        {taxEnabled ? `${item.taxRate}%` : '0%'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs sm:text-sm font-bold text-slate-900">
                        {formatCurrency(metrics.lineTotal)}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.productId, item.rate)}
                          aria-label={`Remove ${item.shortName}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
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

        {/* Quiet keyboard shortcut hint bar */}
        <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/50 text-[11px] text-slate-500 hidden sm:flex items-center justify-between">
          <span>
            Shortcuts: <strong className="font-mono text-slate-700">F2</strong> Search Item ·{' '}
            <strong className="font-mono text-slate-700">F4</strong> Customer ·{' '}
            <strong className="font-mono text-slate-700">F8</strong> Hold Bill ·{' '}
            <strong className="font-mono text-slate-700">F9</strong> Pay &amp; Checkout
          </span>
          <span>Inline Qty, Rate &amp; Discount editable</span>
        </div>
      </div>
    </div>
  );
};
