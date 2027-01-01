import React, { useState } from 'react';
import {
  Minus,
  PauseCircle,
  Percent,
  Plus,
  ReceiptText,
  ShoppingBag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { BillDiscount, BillSummary, CartItem, Customer } from '../types/billing';
import {
  calculateLineMetrics,
  formatCompactPrice,
  formatCurrency,
  isItemTaxInclusive,
} from '../utils/billing';

interface CartPanelProps {
  invoiceNumber: string;
  customer: Customer;
  cart: CartItem[];
  summary: BillSummary;
  billDiscount: BillDiscount;
  taxEnabled: boolean;
  roundOffEnabled: boolean;
  note: string;
  onUpdateQty: (productId: string, qty: number, rate?: number) => void;
  onRemoveItem: (productId: string, rate?: number) => void;
  onBillDiscountChange: (discount: BillDiscount) => void;
  onToggleTax: () => void;
  onToggleRoundOff: () => void;
  onNoteChange: (note: string) => void;
  onOpenCustomerModal: () => void;
  onClearCart: () => void;
  onHoldBill: () => void;
  onOpenCheckout: () => void;
  kotParcelEnabled?: boolean;
  onOpenParcelKot?: () => void;
  onCloseMobileSheet?: () => void;
  shortcutHints?: {
    openCustomer?: string;
    holdBill?: string;
    openPayment?: string;
  };
}

export const CartPanel: React.FC<CartPanelProps> = ({
  invoiceNumber,
  customer,
  cart,
  summary,
  billDiscount,
  taxEnabled,
  roundOffEnabled,
  note,
  onUpdateQty,
  onRemoveItem,
  onBillDiscountChange,
  onToggleTax,
  onToggleRoundOff,
  onNoteChange,
  onOpenCustomerModal,
  onClearCart,
  onHoldBill,
  onOpenCheckout,
  kotParcelEnabled = false,
  onOpenParcelKot,
  onCloseMobileSheet,
  shortcutHints,
}) => {
  const [showOptions, setShowOptions] = useState(false);

  return (
    <aside
      aria-label="Current bill summary"
      className="bg-white border border-slate-200 rounded-xl flex flex-col h-full overflow-hidden"
    >
      {/* Bill Header */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900">Current Bill</h2>
            <span className="font-mono text-[11px] text-slate-500">
              {invoiceNumber}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenCustomerModal}
            title={
              shortcutHints?.openCustomer
                ? `Customer entry (${shortcutHints.openCustomer})`
                : undefined
            }
            className="mt-0.5 flex items-center gap-1 text-xs text-slate-600 hover:text-blue-700 transition-colors max-w-full cursor-pointer"
          >
            <User className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">{customer.name}</span>
            {customer.type !== customer.name && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-slate-400 shrink-0">{customer.type}</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono tabular-nums text-xs font-semibold text-slate-700">
            {summary.totalQty} {summary.totalQty === 1 ? 'unit' : 'units'}
          </span>
          {onCloseMobileSheet && (
            <button
              type="button"
              onClick={onCloseMobileSheet}
              aria-label="Close bill panel"
              className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Cart Line Items */}
      <div className="flex-1 overflow-y-auto ks-scroll-y min-h-[180px]">
        {cart.length === 0 ? (
          <div className="h-full min-h-[200px] px-6 py-10 flex flex-col items-center justify-center text-center">
            <ShoppingBag className="w-8 h-8 text-slate-300 mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700">No items in bill yet</p>
            <p className="text-xs text-slate-500 mt-1 max-w-[240px]">
              Add products from any mode — your cart stays synced when switching modes.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {cart.map((item) => {
              const metrics = calculateLineMetrics(item, taxEnabled);
              return (
                <li
                  key={`${item.productId}-${item.rate}`}
                  className="px-3.5 py-2.5 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-900 leading-snug truncate">
                        {item.shortName}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {formatCompactPrice(item.rate)} × {item.qty}
                        {item.discountPercent > 0 ? ` · -${item.discountPercent}%` : ''}
                        {taxEnabled
                          ? ` · GST ${item.taxRate}%${isItemTaxInclusive(item) ? ' (Incl)' : ''}`
                          : ''}
                      </p>
                    </div>
                    <div className="font-mono tabular-nums text-xs font-bold text-slate-900 shrink-0">
                      {formatCurrency(metrics.lineTotal)}
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-md border border-slate-200 bg-white">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.productId, item.qty - 1, item.rate)}
                        aria-label={`Decrease ${item.shortName} quantity`}
                        className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-l-md cursor-pointer"
                      >
                        <Minus className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <span className="w-8 text-center font-mono tabular-nums text-xs font-bold text-slate-900">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.productId, item.qty + 1, item.rate)}
                        aria-label={`Increase ${item.shortName} quantity`}
                        className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-r-md cursor-pointer"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.productId, item.rate)}
                      aria-label={`Remove ${item.shortName} from bill`}
                      className="text-[11px] font-medium text-slate-400 hover:text-red-600 flex items-center gap-1 px-1.5 py-1 rounded hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Discount, Tax & Note Options */}
      <div className="border-t border-slate-200 px-3.5 py-2.5 bg-slate-50/50 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowOptions((s) => !s)}
            aria-expanded={showOptions}
            className="text-xs font-semibold text-slate-700 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
          >
            <Percent className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>{showOptions ? 'Hide Discount & Note' : 'Bill Discount & Note'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleTax}
              aria-pressed={taxEnabled}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${
                taxEnabled
                  ? 'bg-white border-slate-300 text-slate-800'
                  : 'bg-slate-100 border-slate-200 text-slate-400'
              }`}
            >
              GST {taxEnabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={onToggleRoundOff}
              aria-pressed={roundOffEnabled}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${
                roundOffEnabled
                  ? 'bg-white border-slate-300 text-slate-800'
                  : 'bg-slate-100 border-slate-200 text-slate-400'
              }`}
            >
              Round {roundOffEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        {showOptions && (
          <div className="mt-2.5 pt-2.5 border-t border-slate-200/80 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onBillDiscountChange({ ...billDiscount, type: 'percent' })}
                  className={`px-2 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                    billDiscount.type === 'percent'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600'
                  }`}
                >
                  %
                </button>
                <button
                  type="button"
                  onClick={() => onBillDiscountChange({ ...billDiscount, type: 'flat' })}
                  className={`px-2 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                    billDiscount.type === 'flat'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600'
                  }`}
                >
                  ₹
                </button>
              </div>
              <label htmlFor="bill-discount-input" className="sr-only">
                Bill discount value
              </label>
              <input
                id="bill-discount-input"
                type="number"
                min={0}
                max={billDiscount.type === 'percent' ? 100 : undefined}
                value={billDiscount.value || ''}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  onBillDiscountChange({
                    ...billDiscount,
                    value: Number.isFinite(val) && val >= 0 ? val : 0,
                  });
                }}
                placeholder={billDiscount.type === 'percent' ? 'Bill discount %' : 'Flat discount ₹'}
                className="flex-1 h-8 px-2.5 rounded-md border border-slate-200 bg-white font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="bill-note-input" className="sr-only">
                Invoice note
              </label>
              <input
                id="bill-note-input"
                type="text"
                value={note}
                onChange={(e) => onNoteChange(e.target.value)}
                placeholder="Optional bill note or PO reference..."
                className="w-full h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Totals Breakdown & Actions */}
      <div className="border-t border-slate-200 px-4 py-3 bg-white shrink-0">
        <div className="space-y-1 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {formatCurrency(summary.subtotal)}
            </span>
          </div>

          {(summary.lineDiscountTotal > 0 || summary.billDiscountAmount > 0) && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount</span>
              <span className="font-mono tabular-nums font-medium">
                −{formatCurrency(summary.lineDiscountTotal + summary.billDiscountAmount)}
              </span>
            </div>
          )}

          <div className="flex justify-between text-slate-600">
            <span>{taxEnabled ? 'GST Tax' : 'GST (Exempt)'}</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {formatCurrency(summary.taxTotal)}
            </span>
          </div>

          {roundOffEnabled && Math.abs(summary.roundOff) > 0.001 && (
            <div className="flex justify-between text-slate-500">
              <span>Round Off</span>
              <span className="font-mono tabular-nums">
                {summary.roundOff >= 0 ? '+' : ''}
                {summary.roundOff.toFixed(2)}
              </span>
            </div>
          )}

          <div className="pt-2 mt-2 border-t border-slate-200 flex items-baseline justify-between">
            <span className="text-sm font-bold text-slate-900">Grand Total</span>
            <span
              data-testid="cart-grand-total"
              className="font-mono tabular-nums text-xl font-extrabold text-slate-900"
            >
              {formatCurrency(summary.grandTotal)}
            </span>
          </div>
        </div>

        {/* KOT Parcel Dispatch Button (ONLY when Restaurant KOT add-on is ON) */}
        {kotParcelEnabled && onOpenParcelKot && (
          <button
            type="button"
            data-testid="cashier-parcel-kot-btn"
            disabled={cart.length === 0}
            onClick={onOpenParcelKot}
            className="mt-2.5 w-full h-8 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 disabled:opacity-40 disabled:cursor-not-allowed text-orange-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Parcel → Send to Kitchen (Token / Paid Tag)</span>
          </button>
        )}

        {/* Action Buttons */}
        <div className="mt-3 grid grid-cols-12 gap-2">
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={onClearCart}
            aria-label="Clear current bill"
            className="col-span-3 h-10 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={onHoldBill}
            title={shortcutHints?.holdBill ? `Hold bill (${shortcutHints.holdBill})` : undefined}
            className="col-span-3 h-10 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 disabled:cursor-not-allowed text-amber-900 text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
          >
            <PauseCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Hold</span>
          </button>
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={onOpenCheckout}
            title={
              shortcutHints?.openPayment
                ? `Open Payment & Checkout (${shortcutHints.openPayment})`
                : undefined
            }
            className="col-span-6 h-10 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <ReceiptText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Pay &amp; Checkout</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
