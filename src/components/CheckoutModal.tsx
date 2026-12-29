import React, { useEffect, useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, QrCode, Split, Wallet, X } from 'lucide-react';
import { BillSummary, Customer, PaymentMethod, SplitPaymentBreakdown } from '../types/billing';
import { formatCurrency } from '../utils/billing';
import { applySplitQuickAmount, computeSplitPaymentState } from '../utils/paymentSplit';

interface CheckoutModalProps {
  isOpen: boolean;
  invoiceNumber: string;
  customer: Customer;
  summary: BillSummary;
  onClose: () => void;
  onComplete: (
    paymentMethod: PaymentMethod,
    amountTendered: number,
    splitBreakdown?: SplitPaymentBreakdown,
  ) => void;
}

const METHODS: { id: PaymentMethod; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'Cash', label: 'Cash', icon: Banknote },
  { id: 'UPI', label: 'UPI / QR', icon: QrCode },
  { id: 'Card', label: 'Card', icon: CreditCard },
  { id: 'Split', label: 'Split', icon: Split },
  { id: 'Credit', label: 'Credit', icon: Wallet },
];

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  invoiceNumber,
  customer,
  summary,
  onClose,
  onComplete,
}) => {
  const [method, setMethod] = useState<PaymentMethod>('Cash');
  const [tenderedInput, setTenderedInput] = useState<string>('');
  const [splitCash, setSplitCash] = useState<string>('0');
  const [splitUpi, setSplitUpi] = useState<string>('0');
  const [splitExtra, setSplitExtra] = useState<string>('0');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setMethod('Cash');
      setTenderedInput(String(summary.grandTotal));
      setSplitCash('0');
      setSplitUpi('0');
      setSplitExtra('0');
      setError('');
    }
  }, [isOpen, summary.grandTotal]);

  if (!isOpen) return null;

  const splitState = computeSplitPaymentState({
    total: summary.grandTotal,
    cashInput: splitCash,
    upiInput: splitUpi,
    extraInput: splitExtra,
  });

  const amountTendered =
    method === 'Credit'
      ? 0
      : method === 'Split'
        ? splitState.totalEntered
        : Number.isFinite(parseFloat(tenderedInput))
          ? parseFloat(tenderedInput)
          : 0;
  const changeDue =
    method === 'Split' ? splitState.changeDue : Math.max(0, amountTendered - summary.grandTotal);
  const balanceShort =
    method === 'Split'
      ? splitState.remainingBalance
      : Math.max(0, summary.grandTotal - amountTendered);

  const nextRound500 = Math.ceil(summary.grandTotal / 500) * 500;
  const nextRound1000 = Math.ceil(summary.grandTotal / 1000) * 1000;
  const quickCashOptions = Array.from(
    new Set([
      summary.grandTotal,
      nextRound500,
      nextRound1000,
      summary.grandTotal + 500,
      summary.grandTotal + 2000,
    ]),
  )
    .filter((v) => v >= summary.grandTotal)
    .sort((a, b) => a - b)
    .slice(0, 4);

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (method === 'Split') {
      if (!splitState.canFinalize) {
        setError(
          `Remaining balance is ${formatCurrency(splitState.remainingBalance)}. Split entries must cover the full payable amount.`,
        );
        return;
      }
      onComplete('Split', splitState.totalEntered, splitState.breakdown);
      return;
    }
    if (method !== 'Credit' && amountTendered < summary.grandTotal) {
      setError(`Received amount is short by ${formatCurrency(balanceShort)}.`);
      return;
    }
    onComplete(method, method === 'Credit' ? 0 : amountTendered);
  };

  const applySplitHelper = (field: 'cash' | 'upi' | 'extra', helperMode: 'half' | 'fill') => {
    const next = applySplitQuickAmount({
      total: summary.grandTotal,
      cash: splitState.cash,
      upi: splitState.upi,
      extra: splitState.extra,
      field,
      mode: helperMode,
    });
    setSplitCash(String(next.cash));
    setSplitUpi(String(next.upi));
    setSplitExtra(String(next.extra));
    setError('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="checkout-modal-title" className="text-base font-bold text-slate-900">
              Complete Payment
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {invoiceNumber} · {customer.name} · {summary.totalQty} units
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          {/* Payable Amount */}
          <div className="rounded-xl bg-slate-900 text-white px-4 py-3.5 flex items-center justify-between">
            <div>
              <span className="text-xs text-slate-400">Net Payable Amount</span>
              <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                {summary.itemCount} items · Tax {formatCurrency(summary.taxTotal)}
              </div>
            </div>
            <div className="font-mono tabular-nums text-2xl font-extrabold">
              {formatCurrency(summary.grandTotal)}
            </div>
          </div>

          {/* Payment Method Selection */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">
              Payment Method
            </span>
            <div className="grid grid-cols-5 gap-1.5">
              {METHODS.map((m) => {
                const Icon = m.icon;
                const active = method === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMethod(m.id);
                      setError('');
                      if (m.id === 'Split') {
                        setSplitCash('0');
                        setSplitUpi('0');
                        setSplitExtra('0');
                      } else if (m.id !== 'Cash' && m.id !== 'Credit') {
                        setTenderedInput(String(summary.grandTotal));
                      }
                    }}
                    aria-pressed={active}
                    className={`py-2.5 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <span className="whitespace-nowrap">{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Amount Tendered (Single mode vs Split mode vs Credit) */}
          {method === 'Split' ? (
            <div className="space-y-2.5" data-testid="checkout-split-panel">
              {(
                [
                  {
                    field: 'cash' as const,
                    label: 'Cash (₹)',
                    value: splitCash,
                    setter: setSplitCash,
                    testId: 'checkout-split-cash',
                  },
                  {
                    field: 'upi' as const,
                    label: 'UPI / GPay (₹)',
                    value: splitUpi,
                    setter: setSplitUpi,
                    testId: 'checkout-split-upi',
                  },
                  {
                    field: 'extra' as const,
                    label: 'Card / Extra (₹)',
                    value: splitExtra,
                    setter: setSplitExtra,
                    testId: 'checkout-split-extra',
                  },
                ] as const
              ).map((row) => (
                <div
                  key={row.field}
                  className="grid grid-cols-12 items-center gap-2"
                >
                  <label
                    htmlFor={row.testId}
                    className="col-span-4 text-xs font-semibold text-slate-700"
                  >
                    {row.label}
                  </label>
                  <input
                    id={row.testId}
                    data-testid={row.testId}
                    type="number"
                    min={0}
                    step="0.01"
                    value={row.value}
                    onChange={(e) => {
                      row.setter(e.target.value);
                      setError('');
                    }}
                    className="col-span-5 h-9 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <div className="col-span-3 flex items-center gap-1 justify-end">
                    <button
                      type="button"
                      data-testid={`${row.testId}-half`}
                      onClick={() => applySplitHelper(row.field, 'half')}
                      className="h-8 px-2 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      1/2
                    </button>
                    <button
                      type="button"
                      data-testid={`${row.testId}-fill`}
                      onClick={() => applySplitHelper(row.field, 'fill')}
                      className="h-8 px-2 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-bold text-blue-800 cursor-pointer"
                    >
                      Fill
                    </button>
                  </div>
                </div>
              ))}

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-medium text-slate-600">
                    {splitState.remainingBalance > 0
                      ? 'Remaining Balance'
                      : splitState.changeDue > 0
                        ? 'Change to Return'
                        : 'Remaining Balance'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    Entered {formatCurrency(splitState.totalEntered)} / {formatCurrency(summary.grandTotal)}
                  </div>
                </div>
                <span
                  data-testid="checkout-split-remaining"
                  className={`font-mono tabular-nums text-base font-bold ${
                    splitState.remainingBalance > 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {splitState.remainingBalance > 0
                    ? formatCurrency(splitState.remainingBalance)
                    : splitState.changeDue > 0
                      ? formatCurrency(splitState.changeDue)
                      : formatCurrency(0)}
                </span>
              </div>
            </div>
          ) : method !== 'Credit' ? (
            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="checkout-tendered-input"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Amount Received (₹)
                </label>
                <input
                  id="checkout-tendered-input"
                  type="number"
                  min={0}
                  step="0.01"
                  value={tenderedInput}
                  onChange={(e) => {
                    setTenderedInput(e.target.value);
                    setError('');
                  }}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 font-mono tabular-nums text-lg font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              {method === 'Cash' && (
                <div className="flex flex-wrap gap-1.5">
                  {quickCashOptions.map((amt, idx) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setTenderedInput(String(amt));
                        setError('');
                      }}
                      className="px-3 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 font-mono tabular-nums text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      {idx === 0 ? 'Exact' : formatCurrency(amt, false)}
                    </button>
                  ))}
                </div>
              )}

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">
                  {balanceShort > 0 ? 'Balance Short' : 'Change to Return'}
                </span>
                <span
                  data-testid="checkout-change-due"
                  className={`font-mono tabular-nums text-base font-bold ${
                    balanceShort > 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {formatCurrency(balanceShort > 0 ? balanceShort : changeDue)}
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs text-amber-900">
              Recording full amount ({formatCurrency(summary.grandTotal)}) as Credit / Due against{' '}
              <strong>{customer.name}</strong>.
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-semibold text-red-600">
              {error}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Pay &amp; Continue</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
