import React, { useMemo, useState } from 'react';
import { Delete, CornerDownLeft, RotateCcw, Plus, Minus, Trash2 } from 'lucide-react';
import { CartItem, Product } from '../types/billing';
import {
  calculateLineMetrics,
  formatCompactPrice,
  formatCurrency,
  resolveMachineEntry,
} from '../utils/billing';

interface MachineBillingViewProps {
  products: Product[];
  cart: CartItem[];
  taxEnabled: boolean;
  onAddProduct: (product: Product, qty?: number, rateOverride?: number) => void;
  onUpdateQty: (productId: string, qty: number, rate?: number) => void;
  onRemoveItem: (productId: string, rate?: number) => void;
}

type ActiveField = 'code' | 'qty' | 'rate';

export const MachineBillingView: React.FC<MachineBillingViewProps> = ({
  products,
  cart,
  taxEnabled,
  onAddProduct,
  onUpdateQty,
  onRemoveItem,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [qtyInput, setQtyInput] = useState('1');
  const [rateInput, setRateInput] = useState('');
  const [activeField, setActiveField] = useState<ActiveField>('code');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const previewProduct = useMemo(() => {
    const trimmed = codeInput.trim().toLowerCase();
    if (!trimmed) return null;
    return (
      products.find(
        (p) =>
          p.plu.toLowerCase() === trimmed ||
          p.barcode.toLowerCase() === trimmed ||
          p.sku.toLowerCase() === trimmed,
      ) ?? null
    );
  }, [codeInput, products]);

  const appendDigit = (digit: string) => {
    setFeedback(null);
    if (activeField === 'code') {
      if (digit === '.') return;
      setCodeInput((prev) => (prev + digit).slice(0, 12));
    } else if (activeField === 'qty') {
      if (digit === '.') return;
      setQtyInput((prev) => {
        const next = prev === '1' && digit !== '00' ? digit : prev + digit;
        return next.slice(0, 4);
      });
    } else {
      setRateInput((prev) => {
        if (digit === '.' && prev.includes('.')) return prev;
        return (prev + digit).slice(0, 9);
      });
    }
  };

  const handleBackspace = () => {
    setFeedback(null);
    if (activeField === 'code') {
      setCodeInput((prev) => prev.slice(0, -1));
    } else if (activeField === 'qty') {
      setQtyInput((prev) => (prev.length <= 1 ? '1' : prev.slice(0, -1)));
    } else {
      setRateInput((prev) => prev.slice(0, -1));
    }
  };

  const handleClearEntry = () => {
    setCodeInput('');
    setQtyInput('1');
    setRateInput('');
    setActiveField('code');
    setFeedback(null);
  };

  const handleSubmitEntry = () => {
    const result = resolveMachineEntry(codeInput, qtyInput, rateInput, products);
    if (!result.valid || !result.product) {
      setFeedback({ type: 'err', text: result.error ?? 'Invalid entry.' });
      return;
    }

    onAddProduct(result.product, result.qty, result.rate);
    setFeedback({
      type: 'ok',
      text: `Added ${result.qty} × ${result.product.shortName} @ ${formatCompactPrice(result.rate)}`,
    });
    setCodeInput('');
    setQtyInput('1');
    setRateInput('');
    setActiveField('code');
  };

  const handleOpenItemShortcut = () => {
    setCodeInput('000');
    setQtyInput('1');
    setRateInput('');
    setActiveField('rate');
    setFeedback({ type: 'ok', text: 'Open Item mode (Code 000) — enter custom price & press ADD.' });
  };

  const handlePluPreset = (product: Product) => {
    setCodeInput(product.plu);
    setRateInput(String(product.price));
    setActiveField('qty');
    setFeedback(null);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
      {/* Left: Register Display + Electronic Tape */}
      <div className="xl:col-span-6 flex flex-col gap-3">
        {/* High-contrast Digital Register Readout */}
        <div className="bg-slate-900 text-white rounded-xl p-4 border border-slate-800">
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-3">
            <span className="font-semibold text-slate-300">Cash Register Entry Display</span>
            <span className="font-mono">PLU 101–135 · 000 Open</span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setActiveField('code')}
              className={`rounded-lg p-2.5 text-left border transition-colors cursor-pointer ${
                activeField === 'code'
                  ? 'bg-slate-800 border-blue-500 ring-1 ring-blue-500/40'
                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <span className="block text-[10px] font-medium text-slate-400">
                PLU / Code
              </span>
              <span className="block font-mono tabular-nums text-lg sm:text-xl font-bold text-white mt-0.5 truncate">
                {codeInput || '---'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveField('qty')}
              className={`rounded-lg p-2.5 text-left border transition-colors cursor-pointer ${
                activeField === 'qty'
                  ? 'bg-slate-800 border-blue-500 ring-1 ring-blue-500/40'
                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <span className="block text-[10px] font-medium text-slate-400">
                Quantity
              </span>
              <span className="block font-mono tabular-nums text-lg sm:text-xl font-bold text-white mt-0.5 truncate">
                {qtyInput || '1'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveField('rate')}
              className={`rounded-lg p-2.5 text-left border transition-colors cursor-pointer ${
                activeField === 'rate'
                  ? 'bg-slate-800 border-blue-500 ring-1 ring-blue-500/40'
                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <span className="block text-[10px] font-medium text-slate-400">
                Rate (₹)
              </span>
              <span className="block font-mono tabular-nums text-lg sm:text-xl font-bold text-emerald-400 mt-0.5 truncate">
                {rateInput
                  ? rateInput
                  : previewProduct
                    ? String(previewProduct.price)
                    : 'Auto'}
              </span>
            </button>
          </div>

          {/* Live Item Preview / Status Bar */}
          <div className="mt-3 pt-2.5 border-t border-slate-800 min-h-[28px] flex items-center justify-between gap-2 text-xs">
            {previewProduct ? (
              <>
                <span className="text-slate-200 font-medium truncate">
                  #{previewProduct.plu} · {previewProduct.name}
                </span>
                <span className="font-mono tabular-nums text-emerald-400 font-semibold shrink-0">
                  {formatCompactPrice(previewProduct.price)}
                </span>
              </>
            ) : feedback ? (
              <span
                className={
                  feedback.type === 'err' ? 'text-red-400 font-medium' : 'text-emerald-400 font-medium'
                }
              >
                {feedback.text}
              </span>
            ) : (
              <span className="text-slate-400">
                Key in PLU code (e.g. 102) or tap a quick PLU key below, then press ADD.
              </span>
            )}
          </div>
        </div>

        {/* Electronic Paper Tape */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex-1 flex flex-col">
          <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <h2 className="text-xs font-bold text-slate-800">Electronic Register Tape</h2>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              {cart.length} entries
            </span>
          </div>

          {cart.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Register tape is empty. Enter a PLU code on the keypad to ring up your first item.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[300px] overflow-y-auto ks-scroll-y font-mono text-xs">
              {cart.map((item, idx) => {
                const metrics = calculateLineMetrics(item, taxEnabled);
                return (
                  <div
                    key={`${item.productId}-${item.rate}`}
                    className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate font-sans text-xs">
                        {String(idx + 1).padStart(2, '0')}. {item.shortName}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        #{item.plu} · {item.qty} × {formatCompactPrice(item.rate)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.productId, item.qty - 1, item.rate)}
                        aria-label={`Decrease ${item.shortName}`}
                        className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <Minus className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.productId, item.qty + 1, item.rate)}
                        aria-label={`Increase ${item.shortName}`}
                        className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <span className="tabular-nums font-bold text-slate-900 w-20 text-right">
                        {formatCurrency(metrics.lineTotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.productId, item.rate)}
                        aria-label={`Void ${item.shortName}`}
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
      </div>

      {/* Right: Tactile Numeric Keypad + PLU Quick Keys */}
      <div className="xl:col-span-6 flex flex-col gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4">
          {/* Direct Keyboard Input fallback for rapid typing */}
          <div className="grid grid-cols-3 gap-2 mb-3">
            <div>
              <label htmlFor="machine-code-input" className="block text-[11px] font-medium text-slate-500 mb-1">
                Code / PLU
              </label>
              <input
                id="machine-code-input"
                type="text"
                value={codeInput}
                onFocus={() => setActiveField('code')}
                onChange={(e) => setCodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSubmitEntry();
                }}
                placeholder="101"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 font-mono text-sm text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="machine-qty-input" className="block text-[11px] font-medium text-slate-500 mb-1">
                Qty
              </label>
              <input
                id="machine-qty-input"
                type="text"
                value={qtyInput}
                onFocus={() => setActiveField('qty')}
                onChange={(e) => setQtyInput(e.target.value.replace(/[^\d]/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSubmitEntry();
                }}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 font-mono text-sm text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="machine-rate-input" className="block text-[11px] font-medium text-slate-500 mb-1">
                Rate Override
              </label>
              <input
                id="machine-rate-input"
                type="text"
                value={rateInput}
                onFocus={() => setActiveField('rate')}
                onChange={(e) => setRateInput(e.target.value.replace(/[^\d.]/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSubmitEntry();
                }}
                placeholder="Auto"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 font-mono text-sm text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {/* 4-column tactile POS keypad */}
          <div className="grid grid-cols-4 gap-2">
            {['7', '8', '9'].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => appendDigit(k)}
                className="h-12 sm:h-14 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.98] font-mono text-lg font-bold text-slate-900 transition-transform cursor-pointer"
              >
                {k}
              </button>
            ))}
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace"
              className="h-12 sm:h-14 rounded-lg border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
            >
              <Delete className="w-5 h-5" aria-hidden="true" />
            </button>

            {['4', '5', '6'].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => appendDigit(k)}
                className="h-12 sm:h-14 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.98] font-mono text-lg font-bold text-slate-900 transition-transform cursor-pointer"
              >
                {k}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClearEntry}
              className="h-12 sm:h-14 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CLR</span>
            </button>

            {['1', '2', '3'].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => appendDigit(k)}
                className="h-12 sm:h-14 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.98] font-mono text-lg font-bold text-slate-900 transition-transform cursor-pointer"
              >
                {k}
              </button>
            ))}
            <button
              type="button"
              onClick={handleOpenItemShortcut}
              className="h-12 sm:h-14 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
            >
              OPEN
            </button>

            <button
              type="button"
              onClick={() => appendDigit('00')}
              className="h-12 sm:h-14 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.98] font-mono text-base font-bold text-slate-900 transition-transform cursor-pointer"
            >
              00
            </button>
            <button
              type="button"
              onClick={() => appendDigit('0')}
              className="h-12 sm:h-14 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.98] font-mono text-lg font-bold text-slate-900 transition-transform cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => appendDigit('.')}
              className="h-12 sm:h-14 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.98] font-mono text-lg font-bold text-slate-900 transition-transform cursor-pointer"
            >
              .
            </button>
            <button
              type="button"
              onClick={handleSubmitEntry}
              className="h-12 sm:h-14 rounded-lg bg-blue-700 hover:bg-blue-800 active:scale-[0.98] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1 transition-transform cursor-pointer"
            >
              <CornerDownLeft className="w-4 h-4" aria-hidden="true" />
              <span>ADD</span>
            </button>
          </div>
        </div>

        {/* PLU Speed Keys */}
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-800">PLU Speed Keys</span>
            <span className="text-[11px] text-slate-500">Tap to load PLU or double-tap to add</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {products.slice(0, 9).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePluPreset(p)}
                onDoubleClick={() => onAddProduct(p, 1)}
                className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-blue-50 hover:border-blue-300 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-bold text-blue-700">#{p.plu}</span>
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-600">
                    {formatCompactPrice(p.price)}
                  </span>
                </div>
                <div className="text-xs font-medium text-slate-900 truncate mt-0.5">
                  {p.shortName}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
