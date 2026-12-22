import React, { useState } from 'react';
import { Check, Tag, X } from 'lucide-react';
import { Category } from '../../types/billing';
import { ManagedProduct, MarginType } from '../../types/inventory';
import { computeSellingPriceFromMargin } from '../../utils/inventoryLogic';
import { getAssignableCategories, getDefaultCategoryId } from '../../utils/inventoryCategories';

interface MakeSellableModalProps {
  selectedItems: ManagedProduct[];
  categories: Category[];
  onClose: () => void;
  onConfirm: (payload: {
    itemIds: string[];
    pricingMode: 'fixed' | 'margin';
    fixedPrice?: number;
    marginType?: MarginType;
    marginValue?: number;
    categoryId: string;
  }) => void;
}

export const MakeSellableModal: React.FC<MakeSellableModalProps> = ({
  selectedItems,
  categories,
  onClose,
  onConfirm,
}) => {
  const [pricingMode, setPricingMode] = useState<'fixed' | 'margin'>(
    selectedItems.length === 1 ? 'fixed' : 'margin',
  );
  const [fixedPrice, setFixedPrice] = useState<string>(() => {
    if (selectedItems.length === 1 && selectedItems[0].price > 0) {
      return String(selectedItems[0].price);
    }
    if (selectedItems.length === 1 && selectedItems[0].purchasePrice > 0) {
      return String(computeSellingPriceFromMargin(selectedItems[0].purchasePrice, 'percent', 25));
    }
    return '';
  });
  const [marginType, setMarginType] = useState<MarginType>('percent');
  const [marginValue, setMarginValue] = useState<string>('30');
  const [categoryId, setCategoryId] = useState<string>(
    selectedItems[0]?.categoryId || getDefaultCategoryId(categories),
  );
  const [error, setError] = useState<string>('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pricingMode === 'fixed') {
      const parsed = parseFloat(fixedPrice);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError('Enter a valid selling price greater than ₹0.');
        return;
      }
      onConfirm({
        itemIds: selectedItems.map((i) => i.id),
        pricingMode: 'fixed',
        fixedPrice: parsed,
        categoryId,
      });
      return;
    }

    const mVal = parseFloat(marginValue);
    if (!Number.isFinite(mVal) || mVal < 0) {
      setError('Enter a valid margin value (0 or above).');
      return;
    }
    onConfirm({
      itemIds: selectedItems.map((i) => i.id),
      pricingMode: 'margin',
      marginType,
      marginValue: mVal,
      categoryId,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Make Items Sellable"
    >
      <div className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Tag className="w-4 h-4 text-blue-600 shrink-0" />
              <span>Make Sellable / விற்பனைக்கு சேர்</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enable {selectedItems.length} stock item{selectedItems.length === 1 ? '' : 's'} for
              Touch, Machine, Normal, Scan & Voice billing.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
              Selected Stock Items / தேர்ந்தெடுக்கப்பட்டவை ({selectedItems.length})
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {selectedItems.map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800"
                >
                  <span className="font-mono text-[10px] text-blue-700">{item.shortcutCode}</span>
                  <span>{item.shortName || item.name}</span>
                </span>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Pricing Method / விலை நிர்ணய முறை
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPricingMode('fixed');
                  setError('');
                }}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                  pricingMode === 'fixed'
                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Set Sale Price (₹)
                <span className="block text-[10px] font-normal text-slate-500">
                  நேரடி விற்பனை விலை
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPricingMode('margin');
                  setError('');
                }}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                  pricingMode === 'margin'
                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Auto from Margin
                <span className="block text-[10px] font-normal text-slate-500">
                  லாப சதவீதம் / மதிப்பு
                </span>
              </button>
            </div>
          </div>

          {pricingMode === 'fixed' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Selling Price (₹) / விற்பனை விலை
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={fixedPrice}
                onChange={(e) => {
                  setFixedPrice(e.target.value);
                  setError('');
                }}
                placeholder="e.g. 150.00"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                required
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Margin Type / வகை
                </label>
                <select
                  value={marginType}
                  onChange={(e) => setMarginType(e.target.value as MarginType)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white focus:border-blue-500 focus:outline-none"
                >
                  <option value="percent">Percent (%)</option>
                  <option value="flat">Flat Markup (₹)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Margin Value / மதிப்பு
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={marginValue}
                  onChange={(e) => {
                    setMarginValue(e.target.value);
                    setError('');
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                  required
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Billing Category / பிரிவு
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white focus:border-blue-500 focus:outline-none"
            >
              {getAssignableCategories(categories).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel / ரத்து
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 shadow-sm"
            >
              <Check className="w-4 h-4" />
              <span>Make Sellable / விற்பனைக்கு சேர்</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
