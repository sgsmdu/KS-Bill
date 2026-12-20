import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CornerDownLeft,
  Delete,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { CartItem, Product, QuantityInputMode } from '../types/billing';
import {
  calculateLineMetrics,
  formatCompactPrice,
  formatCurrency,
} from '../utils/billing';
import {
  computeMachineFinalQuantity,
  findProductByShortcut,
  INITIAL_MACHINE_STATE,
  machineBackspace,
  MachineCartEffect,
  machineClear,
  machineInputDigit,
  machinePressEnter,
  machineSelectProduct,
  machineSetQtyOp,
  MachineState,
} from '../utils/machineBilling';
import { playTapCue, playWarningTone } from '../utils/soundCues';

interface MachineBillingViewProps {
  products: Product[];
  cart: CartItem[];
  taxEnabled: boolean;
  soundEnabled?: boolean;
  onAddProduct: (product: Product, qty?: number, rateOverride?: number) => void;
  onUpdateQty: (productId: string, qty: number, rate?: number) => void;
  onRemoveItem: (productId: string, rate?: number) => void;
}

export const MachineBillingView: React.FC<MachineBillingViewProps> = ({
  products,
  cart,
  taxEnabled,
  soundEnabled = true,
  onAddProduct,
  onUpdateQty,
  onRemoveItem,
}) => {
  const [state, setState] = useState<MachineState>(INITIAL_MACHINE_STATE);

  // Refs keep ultra-fast consecutive keystrokes (e.g. 101 -> Enter -> Enter) race-free
  const stateRef = useRef<MachineState>(state);
  const cartRef = useRef<CartItem[]>(cart);
  cartRef.current = cart;

  const commitState = useCallback((next: MachineState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const applyCartEffect = useCallback(
    (effect: MachineCartEffect) => {
      if (effect.type === 'ADD') {
        onAddProduct(effect.product, effect.qty);
      } else if (effect.type === 'SET_QTY') {
        onUpdateQty(effect.product.id, effect.qty);
      } else if (effect.type === 'REMOVE') {
        onRemoveItem(effect.product.id);
      }
    },
    [onAddProduct, onRemoveItem, onUpdateQty],
  );

  const handleDigit = useCallback(
    (digit: string) => {
      playTapCue(soundEnabled);
      commitState(machineInputDigit(stateRef.current, digit));
    },
    [commitState, soundEnabled],
  );

  const handleBackspace = useCallback(() => {
    playTapCue(soundEnabled);
    commitState(machineBackspace(stateRef.current));
  }, [commitState, soundEnabled]);

  const handleClear = useCallback(() => {
    playTapCue(soundEnabled);
    commitState(machineClear());
  }, [commitState, soundEnabled]);

  const handleSetQtyOp = useCallback(
    (op: QuantityInputMode) => {
      playTapCue(soundEnabled);
      commitState(machineSetQtyOp(stateRef.current, op));
    },
    [commitState, soundEnabled],
  );

  const handleEnter = useCallback(() => {
    const result = machinePressEnter(stateRef.current, products, cartRef.current);
    commitState(result.state);
    if (result.state.error) {
      playWarningTone(soundEnabled);
    } else {
      playTapCue(soundEnabled);
    }
    applyCartEffect(result.effect);
  }, [applyCartEffect, commitState, products, soundEnabled]);

  const handleQuickSelectProduct = useCallback(
    (product: Product) => {
      playTapCue(soundEnabled);
      commitState(machineSelectProduct(product));
    },
    [commitState, soundEnabled],
  );

  // Full physical keyboard support (0-9, Enter, Backspace, Escape, +, -)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Never intercept browser shortcuts or global F-key POS shortcuts
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^F\d{1,2}$/.test(e.key)) return;

      // Never intercept when a modal/drawer dialog is open
      if (document.querySelector('[role="dialog"]')) return;

      // Never intercept when typing into another form field (e.g. Cart discount/note)
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
        return;
      }

      if (e.key === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        handleEnter();
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
        return;
      }

      if (e.key === '+' || e.code === 'NumpadAdd') {
        e.preventDefault();
        handleSetQtyOp('PLUS');
        return;
      }

      if (e.key === '-' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        handleSetQtyOp('MINUS');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleClear, handleDigit, handleEnter, handleSetQtyOp]);

  // Derived display values for Stage 1 & Stage 2
  const selectedExistingItem = useMemo(() => {
    if (!state.selectedProduct) return null;
    return cart.find((item) => item.productId === state.selectedProduct!.id) ?? null;
  }, [cart, state.selectedProduct]);

  const existingQty = selectedExistingItem ? selectedExistingItem.qty : 0;

  const qtyPreview = useMemo(() => {
    return computeMachineFinalQuantity(existingQty, state.qtyOp, state.qtyInput);
  }, [existingQty, state.qtyOp, state.qtyInput]);

  const liveCodeMatch = useMemo(() => {
    if (state.stage !== 'PRODUCT_CODE' || !state.codeInput.trim()) return null;
    return findProductByShortcut(products, state.codeInput);
  }, [products, state.codeInput, state.stage]);

  const isQtyStage = state.stage === 'QUANTITY';

  const opBadgeStyles: Record<QuantityInputMode, string> = {
    DIRECT: 'bg-blue-600 text-white',
    PLUS: 'bg-emerald-600 text-white',
    MINUS: 'bg-amber-600 text-white',
  };

  const quantityExpression = (() => {
    if (!isQtyStage) return state.codeInput || '---';
    const typedLabel = state.qtyInput === '' ? '1' : state.qtyInput;
    if (state.qtyOp === 'DIRECT') {
      return typedLabel;
    }
    if (state.qtyOp === 'PLUS') {
      return `${existingQty} + ${typedLabel} = ${qtyPreview.finalQty}`;
    }
    return `${existingQty} − ${typedLabel} = ${qtyPreview.finalQty}`;
  })();

  const enterButtonLabel = (() => {
    if (!isQtyStage) return 'ENTER · SELECT PRODUCT';
    if (qtyPreview.finalQty <= 0) {
      return existingQty > 0 ? 'ENTER · REMOVE ITEM' : 'ENTER · SKIP (QTY 0)';
    }
    return `ENTER · CONFIRM QTY (${qtyPreview.finalQty})`;
  })();

  return (
    <div
      data-testid="machine-billing-view"
      className="h-full min-h-0 overflow-hidden grid grid-cols-1 xl:grid-cols-12 xl:grid-rows-[auto_1fr] gap-2 sm:gap-3 items-stretch"
    >
      {/* Machine Readout Display (Left Row 1 on desktop, Top on mobile) */}
      <div className="xl:col-span-6 xl:col-start-1 xl:row-start-1 bg-slate-900 text-white rounded-xl p-2.5 sm:p-3.5 border border-slate-800 space-y-2 shrink-0">
          {/* Input Mode Indicator Row */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span
                data-testid="machine-stage-indicator"
                className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold tracking-wider uppercase ${
                  isQtyStage ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white'
                }`}
              >
                {isQtyStage ? 'QUANTITY' : 'PRODUCT CODE'}
              </span>

              {isQtyStage && (
                <span
                  data-testid="machine-op-indicator"
                  className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold tracking-wider uppercase ${opBadgeStyles[state.qtyOp]}`}
                >
                  {state.qtyOp}
                </span>
              )}
            </div>

            <span className="font-mono text-[11px] text-slate-400">
              0–9 · Enter · + / − · Esc
            </span>
          </div>

          {/* Primary Numeric Value Box */}
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3.5 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {isQtyStage
                  ? state.qtyInput === ''
                    ? 'Quantity Input (Default 1 — Press ENTER)'
                    : `Quantity Input (${state.qtyOp} Mode)`
                  : 'Enter Product Shortcut Number'}
              </span>
              <div
                data-testid="machine-input-display"
                className="font-mono tabular-nums text-2xl sm:text-3xl font-extrabold tracking-tight text-white mt-0.5 truncate"
              >
                {isQtyStage ? quantityExpression : state.codeInput ? `#${state.codeInput}` : '---'}
              </div>
            </div>

            {isQtyStage && (
              <div className="text-right shrink-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Final Qty
                </span>
                <span
                  data-testid="machine-final-qty-preview"
                  className={`font-mono tabular-nums text-2xl sm:text-3xl font-extrabold ${
                    qtyPreview.finalQty <= 0 ? 'text-red-400' : 'text-emerald-400'
                  }`}
                >
                  {qtyPreview.finalQty}
                </span>
              </div>
            )}
          </div>

          {/* Selected Product Info / Error / Status Bar */}
          <div className="min-h-[60px] rounded-lg bg-slate-800/70 border border-slate-700/80 px-3 py-2.5 flex items-center justify-between gap-3">
            {isQtyStage && state.selectedProduct ? (
              <div
                data-testid="machine-selected-product"
                className="flex items-center justify-between gap-2 w-full min-w-0"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded bg-blue-600/30 border border-blue-500/40 font-mono text-[11px] font-bold text-blue-200">
                      #{state.selectedProduct.plu} · {state.selectedProduct.shortcutCode}
                    </span>
                    <span
                      data-testid="machine-existing-qty"
                      className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-bold ${
                        existingQty > 0
                          ? 'bg-amber-500/20 border border-amber-400/40 text-amber-200'
                          : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {existingQty > 0 ? `In Cart: ${existingQty} Qty` : 'New Item'}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-white truncate mt-1">
                    {state.selectedProduct.name}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="block text-[10px] text-slate-400">Price</span>
                  <span className="font-mono tabular-nums text-base font-extrabold text-emerald-400">
                    {formatCompactPrice(state.selectedProduct.price)}
                  </span>
                </div>
              </div>
            ) : state.error ? (
              <div
                role="alert"
                data-testid="machine-error"
                className="w-full flex items-center justify-between gap-2 text-red-300"
              >
                <span className="text-sm font-bold">{state.error}</span>
                <span className="text-[11px] text-red-200/80">Use Backspace or Clear</span>
              </div>
            ) : liveCodeMatch ? (
              <div className="w-full flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-blue-300">
                    Match Ready · Press ENTER
                  </span>
                  <div className="text-sm font-semibold text-white truncate">
                    #{liveCodeMatch.plu} · {liveCodeMatch.shortName}
                  </div>
                </div>
                <span className="font-mono tabular-nums text-sm font-bold text-emerald-400 shrink-0">
                  {formatCompactPrice(liveCodeMatch.price)}
                </span>
              </div>
            ) : state.lastActionMessage ? (
              <div
                data-testid="machine-feedback"
                className="w-full flex items-center justify-between gap-2 text-emerald-300"
              >
                <span className="text-xs sm:text-sm font-semibold">{state.lastActionMessage}</span>
                <span className="text-[11px] text-slate-400 shrink-0">Next code ready</span>
              </div>
            ) : (
              <div className="text-[11px] text-slate-300">
                Enter shortcut <strong className="font-mono text-white">#</strong> →{' '}
                <strong className="text-white">ENTER</strong> → Qty
              </div>
            )}
          </div>
        </div>

      {/* Cart Display / Electronic Register Tape (Left Row 2 on desktop, below Keypad on mobile) */}
      <div className="order-3 xl:order-none xl:col-span-6 xl:col-start-1 xl:row-start-2 min-h-0 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between shrink-0">
            <h2 className="text-xs font-bold text-slate-800">Machine Register Cart</h2>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              {cart.length} {cart.length === 1 ? 'item' : 'items'}
            </span>
          </div>

          {cart.length === 0 ? (
            <div className="p-4 sm:p-6 text-center text-xs text-slate-500 flex-1 flex items-center justify-center">
              Enter a product code and press ENTER twice to add Qty 1.
            </div>
          ) : (
            <div
              data-testid="machine-cart-list"
              className="flex-1 min-h-0 divide-y divide-slate-100 overflow-y-auto ks-scroll-y text-xs"
            >
              {cart.map((item) => {
                const metrics = calculateLineMetrics(item, taxEnabled);
                const isSelected =
                  isQtyStage && state.selectedProduct?.id === item.productId;
                const matchedProduct = products.find((p) => p.id === item.productId);

                return (
                  <div
                    key={`${item.productId}-${item.rate}`}
                    data-testid={`machine-cart-row-${item.plu}`}
                    data-selected={isSelected ? 'true' : 'false'}
                    onClick={() => {
                      if (matchedProduct) handleQuickSelectProduct(matchedProduct);
                    }}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 ring-2 ring-inset ring-blue-500'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-700 shrink-0">
                          #{item.plu} · {item.shortcutCode}
                        </span>
                        <span className="font-semibold text-slate-900 truncate">
                          {item.shortName}
                        </span>
                        {isSelected && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-700 text-white text-[9px] font-bold uppercase tracking-wide shrink-0">
                            Editing
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
                        <strong className="text-slate-800">{item.qty} Qty</strong> ×{' '}
                        {formatCompactPrice(item.rate)}
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="font-mono tabular-nums font-bold text-slate-900 text-right min-w-[78px]">
                        {formatCurrency(metrics.lineTotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.productId, item.rate)}
                        aria-label={`Remove ${item.shortName}`}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
      </div>

      {/* Dedicated Machine Mode Numeric Keypad + PLU Speed Reference (Right on desktop, right below Readout on mobile) */}
      <div className="order-2 xl:order-none xl:col-span-6 xl:col-start-7 xl:row-start-1 xl:row-span-2 min-h-0 flex flex-col gap-2 overflow-y-auto ks-scroll-y">
        <div
          data-testid="machine-keypad"
          aria-label="Machine mode keypad"
          className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-3.5 space-y-2 shrink-0"
        >
          {/* Operation Selector Row: DIRECT / PLUS (+) / MINUS (-) */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              data-testid="machine-op-direct"
              disabled={!isQtyStage}
              aria-pressed={isQtyStage && state.qtyOp === 'DIRECT'}
              onClick={() => handleSetQtyOp('DIRECT')}
              className={`h-10 sm:h-11 rounded-lg border text-xs font-bold tracking-wide cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isQtyStage && state.qtyOp === 'DIRECT'
                  ? 'bg-blue-700 border-blue-700 text-white shadow-xs'
                  : 'bg-blue-50/70 border-blue-200 text-blue-800 hover:bg-blue-100'
              }`}
            >
              DIRECT
            </button>

            <button
              type="button"
              data-testid="machine-op-plus"
              disabled={!isQtyStage}
              aria-pressed={isQtyStage && state.qtyOp === 'PLUS'}
              onClick={() => handleSetQtyOp('PLUS')}
              className={`h-10 sm:h-11 rounded-lg border text-xs font-bold tracking-wide flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isQtyStage && state.qtyOp === 'PLUS'
                  ? 'bg-emerald-700 border-emerald-700 text-white shadow-xs'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>PLUS (+)</span>
            </button>

            <button
              type="button"
              data-testid="machine-op-minus"
              disabled={!isQtyStage}
              aria-pressed={isQtyStage && state.qtyOp === 'MINUS'}
              onClick={() => handleSetQtyOp('MINUS')}
              className={`h-10 sm:h-11 rounded-lg border text-xs font-bold tracking-wide flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isQtyStage && state.qtyOp === 'MINUS'
                  ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                  : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
              }`}
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>MINUS (−)</span>
            </button>
          </div>

          {/* Dedicated 3x4 Numeric Keypad: 7 8 9 / 4 5 6 / 1 2 3 / - 0 + */}
          <div className="grid grid-cols-3 gap-2">
            {['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((digit) => (
              <button
                key={digit}
                type="button"
                data-testid={`machine-key-${digit}`}
                onClick={() => handleDigit(digit)}
                className="h-12 sm:h-14 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.97] font-mono tabular-nums text-xl font-bold text-slate-900 transition-transform cursor-pointer select-none"
              >
                {digit}
              </button>
            ))}

            <button
              type="button"
              data-testid="machine-key-minus"
              disabled={!isQtyStage}
              aria-label="Minus operator"
              onClick={() => handleSetQtyOp('MINUS')}
              className={`h-12 sm:h-14 rounded-xl border font-mono text-2xl font-bold flex items-center justify-center transition-colors cursor-pointer select-none disabled:opacity-45 disabled:cursor-not-allowed ${
                isQtyStage && state.qtyOp === 'MINUS'
                  ? 'bg-amber-600 border-amber-600 text-white'
                  : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
              }`}
            >
              −
            </button>

            <button
              type="button"
              data-testid="machine-key-0"
              onClick={() => handleDigit('0')}
              className="h-12 sm:h-14 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.97] font-mono tabular-nums text-xl font-bold text-slate-900 transition-transform cursor-pointer select-none"
            >
              0
            </button>

            <button
              type="button"
              data-testid="machine-key-plus"
              disabled={!isQtyStage}
              aria-label="Plus operator"
              onClick={() => handleSetQtyOp('PLUS')}
              className={`h-12 sm:h-14 rounded-xl border font-mono text-2xl font-bold flex items-center justify-center transition-colors cursor-pointer select-none disabled:opacity-45 disabled:cursor-not-allowed ${
                isQtyStage && state.qtyOp === 'PLUS'
                  ? 'bg-emerald-700 border-emerald-700 text-white'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
              }`}
            >
              +
            </button>
          </div>

          {/* Utility Row: Backspace & Clear */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="machine-backspace-btn"
              onClick={handleBackspace}
              className="h-11 sm:h-12 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 active:scale-[0.98] text-slate-800 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-transform cursor-pointer select-none"
            >
              <Delete className="w-4 h-4" aria-hidden="true" />
              <span>Backspace</span>
            </button>

            <button
              type="button"
              data-testid="machine-clear-btn"
              onClick={handleClear}
              className="h-11 sm:h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 active:scale-[0.98] text-slate-700 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-transform cursor-pointer select-none"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          {/* Large Prominent ENTER Button */}
          <button
            type="button"
            data-testid="machine-enter-btn"
            onClick={handleEnter}
            className={`w-full h-14 sm:h-16 rounded-xl active:scale-[0.99] text-white text-sm sm:text-base font-extrabold tracking-wide flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer select-none ${
              isQtyStage && qtyPreview.finalQty <= 0 && existingQty > 0
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            <CornerDownLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{enterButtonLabel}</span>
          </button>
        </div>

        {/* PLU Speed Reference Strip */}
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-800">Product Shortcut Reference</span>
            <span className="text-[11px] text-slate-500">Tap to jump to Quantity</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {products.slice(0, 9).map((p) => {
              const inCart = cart.find((c) => c.productId === p.id);
              const isSelected = isQtyStage && state.selectedProduct?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleQuickSelectProduct(p)}
                  className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50 border-blue-500 ring-1 ring-blue-500/40'
                      : 'border-slate-200 bg-slate-50/70 hover:bg-blue-50 hover:border-blue-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[11px] font-bold text-blue-700">#{p.plu}</span>
                    {inCart ? (
                      <span className="font-mono text-[10px] font-bold text-emerald-700">
                        Qty: {inCart.qty}
                      </span>
                    ) : (
                      <span className="font-mono tabular-nums text-[10px] font-semibold text-slate-500">
                        {formatCompactPrice(p.price)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-medium text-slate-900 truncate mt-0.5">
                    {p.shortName}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
