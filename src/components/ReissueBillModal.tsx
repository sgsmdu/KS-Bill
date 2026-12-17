import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, Minus, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { CartItem, CompletedBill, PaymentMethod } from '../types/billing';
import { calculateBillSummary, formatCurrency } from '../utils/billing';

interface ReissueBillModalProps {
  bill: CompletedBill | null;
  onClose: () => void;
  onConfirmReissue: (payload: {
    originalBill: CompletedBill;
    reason: string;
    nextItems: CartItem[];
    nextPaymentMethod: PaymentMethod;
    nextAmountTendered: number;
    nextNote: string;
  }) => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Card', 'Split', 'Credit'];

export const ReissueBillModal: React.FC<ReissueBillModalProps> = ({
  bill,
  onClose,
  onConfirmReissue,
}) => {
  const [reason, setReason] = useState('');
  const [items, setItems] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [amountTenderedInput, setAmountTenderedInput] = useState('0');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (bill) {
      setReason('');
      setItems(bill.items.map((i) => ({ ...i })));
      setPaymentMethod(bill.paymentMethod);
      setAmountTenderedInput(String(bill.amountTendered));
      setNote(bill.note || '');
      setError(null);
    }
  }, [bill]);

  const summary = useMemo(() => {
    if (!bill) return null;
    return calculateBillSummary(items, bill.billDiscount, bill.taxEnabled, true);
  }, [bill, items]);

  if (!bill || !summary) return null;

  const updateItemQty = (idx: number, nextQty: number) => {
    if (nextQty <= 0) return;
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, qty: nextQty } : it)));
  };

  const removeItem = (idx: number) => {
    if (items.length <= 1) {
      setError('Reissued bill must keep at least 1 item.');
      return;
    }
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!reason.trim()) {
      setError('Cancellation reason is required.');
      return;
    }
    if (items.length === 0) {
      setError('At least one line item is required.');
      return;
    }
    const parsedTendered =
      paymentMethod === 'Credit'
        ? 0
        : Number.isFinite(parseFloat(amountTenderedInput))
          ? parseFloat(amountTenderedInput)
          : summary.grandTotal;
    if (paymentMethod !== 'Credit' && parsedTendered < summary.grandTotal) {
      setError(`Amount tendered must cover new total (${formatCurrency(summary.grandTotal)}).`);
      return;
    }
    onConfirmReissue({
      originalBill: bill,
      reason: reason.trim(),
      nextItems: items,
      nextPaymentMethod: paymentMethod,
      nextAmountTendered: parsedTendered,
      nextNote: note.trim(),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reissue-bill-title"
      data-testid="reissue-bill-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <h2 id="reissue-bill-title" className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Edit3 className="w-4 h-4 text-blue-700" />
              <span>Cancel &amp; Reissue · {bill.invoiceNumber}</span>
            </h2>
            <p className="text-[11px] text-slate-500">
              Cancels #{bill.invoiceNumber} (number never reused), reverses stock &amp; payment, and
              issues a new linked invoice.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cancel and reissue modal"
            className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto ks-scroll-y flex-1 space-y-4 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-semibold"
            >
              {error}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-800 mb-1">
              Cancellation Reason (Required) *
            </label>
            <input
              type="text"
              data-testid="reissue-reason-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Wrong qty entered / Customer changed item"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
              Adjust Items for Reissued Invoice
            </div>
            <div className="divide-y divide-slate-100">
              {items.map((item, idx) => (
                <div key={`${item.productId}-${idx}`} className="px-3 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 truncate">{item.shortName || item.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {formatCurrency(item.rate)} / {item.unit}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateItemQty(idx, item.qty - 1)}
                      className="w-7 h-7 rounded border border-slate-300 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      value={item.qty}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (Number.isFinite(val) && val > 0) updateItemQty(idx, val);
                      }}
                      className="w-14 h-7 px-1 text-center rounded border border-slate-300 font-mono font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => updateItemQty(idx, item.qty + 1)}
                      className="w-7 h-7 rounded border border-slate-300 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeItem(idx)}
                      aria-label="Remove item"
                      className="w-7 h-7 rounded hover:bg-rose-50 text-rose-600 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  const nextPm = e.target.value as PaymentMethod;
                  setPaymentMethod(nextPm);
                  if (nextPm === 'Credit') setAmountTenderedInput('0');
                  else setAmountTenderedInput(String(summary.grandTotal));
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Amount Tendered</label>
              <input
                type="number"
                disabled={paymentMethod === 'Credit'}
                value={amountTenderedInput}
                onChange={(e) => setAmountTenderedInput(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono disabled:bg-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Note</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={`Reissued from #${bill.invoiceNumber}`}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>

          <div className="rounded-xl bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-300">
                Original Total: {formatCurrency(bill.summary.grandTotal)}
              </div>
              <div className="text-xs font-bold">New Reissued Total</div>
            </div>
            <div className="font-mono text-lg font-extrabold">
              {formatCurrency(summary.grandTotal)}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid="reissue-confirm-btn"
            className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Cancel Original &amp; Issue New Bill</span>
          </button>
        </div>
      </form>
    </div>
  );
};
