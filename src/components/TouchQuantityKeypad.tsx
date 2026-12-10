import React from 'react';
import { Check, Delete, Minus, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { CartItem, QuantityInputMode } from '../types/billing';

interface TouchQuantityKeypadProps {
  selectedItem: CartItem | null;
  qtyMode: QuantityInputMode;
  baseQty: number;
  buffer: string;
  previewQty: number;
  onDigit: (digit: string) => void;
  onSetMode: (mode: QuantityInputMode) => void;
  onBackspace: () => void;
  onClear: () => void;
  onConfirm: () => void;
  onDeleteSelected: () => void;
}

export const TouchQuantityKeypad: React.FC<TouchQuantityKeypadProps> = ({
  selectedItem,
  qtyMode,
  baseQty,
  buffer,
  previewQty,
  onDigit,
  onSetMode,
  onBackspace,
  onClear,
  onConfirm,
  onDeleteSelected,
}) => {
  const disabled = !selectedItem;

  const modeStyles: Record<QuantityInputMode, string> = {
    DIRECT: 'bg-blue-700 text-white',
    PLUS: 'bg-emerald-700 text-white',
    MINUS: 'bg-amber-600 text-white',
  };

  const expressionText = (() => {
    if (!selectedItem) return '—';
    if (!buffer) return `Qty: ${selectedItem.qty}`;
    if (qtyMode === 'DIRECT') return `Set: ${previewQty}`;
    if (qtyMode === 'PLUS') return `${baseQty} + ${buffer} = ${previewQty}`;
    return `${baseQty} − ${buffer} = ${previewQty}`;
  })();

  return (
    <div
      data-testid="touch-qty-keypad"
      aria-label="Quantity keypad"
      className="bg-white border border-slate-200 rounded-xl p-1.5 sm:p-2.5 flex flex-col gap-1.5 sm:gap-2 shrink-0 w-[114px] sm:w-[164px] xl:w-[186px] sticky top-[52px] sm:top-[68px]"
    >
      {/* Mode Indicator & Selected Item Display */}
      <div className="rounded-lg bg-slate-900 text-white p-1.5 sm:p-2 space-y-1">
        <div className="flex items-center justify-between gap-1">
          <span
            data-testid="keypad-mode-indicator"
            className={`px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-mono font-bold tracking-wider uppercase ${modeStyles[qtyMode]}`}
          >
            {qtyMode}
          </span>
          {selectedItem && (
            <button
              type="button"
              onClick={onDeleteSelected}
              aria-label={`Remove ${selectedItem.shortName} from cart`}
              title="Remove selected item"
              className="p-1 rounded bg-slate-800 hover:bg-red-600 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="min-w-0">
          <div className="text-[10px] sm:text-xs font-semibold text-slate-200 truncate leading-tight">
            {selectedItem ? `${selectedItem.shortcutCode} · ${selectedItem.shortName}` : 'Select item'}
          </div>
          <div
            data-testid="keypad-qty-readout"
            className="font-mono tabular-nums text-xs sm:text-sm font-extrabold text-white mt-0.5 truncate"
          >
            {expressionText}
          </div>
        </div>
      </div>

      {/* Mode Switch Row: + / - / Clear */}
      <div className="grid grid-cols-3 gap-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onSetMode('PLUS')}
          aria-label="Plus mode (+)"
          aria-pressed={qtyMode === 'PLUS'}
          className={`h-8 sm:h-9 rounded-lg border font-bold text-xs sm:text-sm flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            qtyMode === 'PLUS'
              ? 'bg-emerald-700 border-emerald-700 text-white'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
          }`}
        >
          <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onSetMode('MINUS')}
          aria-label="Minus mode (-)"
          aria-pressed={qtyMode === 'MINUS'}
          className={`h-8 sm:h-9 rounded-lg border font-bold text-xs sm:text-sm flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            qtyMode === 'MINUS'
              ? 'bg-amber-600 border-amber-600 text-white'
              : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
          }`}
        >
          <Minus className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onClear}
          aria-label="Clear quantity input"
          title="Clear input"
          className="h-8 sm:h-9 rounded-lg border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] sm:text-xs font-bold flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 3x4 Numeric Keypad */}
      <div className="grid grid-cols-3 gap-1">
        {['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={disabled}
            onClick={() => onDigit(digit)}
            aria-label={`Keypad ${digit}`}
            className="h-9 sm:h-11 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.96] font-mono tabular-nums text-sm sm:text-base font-bold text-slate-900 transition-transform cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {digit}
          </button>
        ))}

        <button
          type="button"
          disabled={disabled}
          onClick={onBackspace}
          aria-label="Keypad backspace"
          className="h-9 sm:h-11 rounded-lg border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Delete className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('0')}
          aria-label="Keypad 0"
          className="h-9 sm:h-11 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 active:scale-[0.96] font-mono tabular-nums text-sm sm:text-base font-bold text-slate-900 transition-transform cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          0
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onConfirm}
          aria-label="Confirm quantity"
          className="h-9 sm:h-11 rounded-lg bg-blue-700 hover:bg-blue-800 active:scale-[0.96] text-white flex items-center justify-center transition-transform cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Check className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
