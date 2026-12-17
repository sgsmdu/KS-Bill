import React, { useState } from 'react';
import { AlertTriangle, Clock, PauseCircle, Printer, RotateCcw, X } from 'lucide-react';
import { CompletedBill, HeldBill } from '../types/billing';
import { calculateBillSummary, formatCompactPrice } from '../utils/billing';

interface BillsDrawerProps {
  isOpen: boolean;
  activeTab: 'held' | 'recent';
  onTabChange: (tab: 'held' | 'recent') => void;
  heldBills: HeldBill[];
  recentBills: CompletedBill[];
  onResumeHeld: (held: HeldBill) => void;
  onViewReceipt: (bill: CompletedBill) => void;
  onCancelOrReturnBill?: (
    bill: CompletedBill,
    mode: 'Cancelled' | 'Returned',
    reason: string,
  ) => void;
  onReissueBill?: (bill: CompletedBill) => void;
  onClose: () => void;
}

export const BillsDrawer: React.FC<BillsDrawerProps> = ({
  isOpen,
  activeTab,
  onTabChange,
  heldBills,
  recentBills,
  onResumeHeld,
  onViewReceipt,
  onCancelOrReturnBill,
  onReissueBill,
  onClose,
}) => {
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<'Cancelled' | 'Returned'>('Cancelled');
  const [reason, setReason] = useState<string>('');

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bills-drawer-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end"
    >
      <div className="bg-white w-full max-w-md h-full shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="bills-drawer-title" className="text-base font-bold text-slate-900">
            {activeTab === 'held' ? 'Hold Bills' : 'Recent Bills / சமீபத்திய பில்கள்'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bills drawer"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => onTabChange('held')}
              aria-pressed={activeTab === 'held'}
              className={`h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'held'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PauseCircle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
              <span>Hold Bills ({heldBills.length})</span>
            </button>
            <button
              type="button"
              onClick={() => onTabChange('recent')}
              aria-pressed={activeTab === 'recent'}
              className={`h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'recent'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
              <span>Recent Bills ({recentBills.length})</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto ks-scroll-y p-4">
          {activeTab === 'held' ? (
            heldBills.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No held bills yet. Single-tap Hold in the header to park the active bill.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                {heldBills.map((held) => {
                  const summary = calculateBillSummary(
                    held.items,
                    held.billDiscount,
                    held.taxEnabled,
                    held.roundOffEnabled,
                  );
                  const displayName = held.customer.name.trim() || 'Cash Bill';
                  const formattedAmount = formatCompactPrice(summary.grandTotal);
                  return (
                    <button
                      key={held.id}
                      type="button"
                      onClick={() => onResumeHeld(held)}
                      aria-label={`Restore held bill for ${displayName}, ${formattedAmount}, ${summary.totalQty} Qty`}
                      className="w-full px-4 py-3.5 text-left hover:bg-blue-50/70 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-sm font-semibold text-slate-900 truncate flex-1">
                        {displayName}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        |
                      </span>
                      <span className="font-mono tabular-nums text-sm font-bold text-slate-900 shrink-0">
                        {formattedAmount}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        |
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-blue-700 shrink-0">
                        {summary.totalQty} Qty
                      </span>
                    </button>
                  );
                })}
              </div>
            )
          ) : recentBills.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No recent bills yet. Completed bills will appear here for quick preview, print, or
              atomic cancel/return.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
              {recentBills.map((bill) => {
                const status = bill.status ?? 'Confirmed';
                const isReversed = status === 'Cancelled' || status === 'Returned';
                const billKey = bill.id || bill.invoiceNumber;
                const isConfirming = confirmingKey === billKey;

                return (
                  <div
                    key={billKey}
                    className={`px-4 py-3 space-y-2 ${isReversed ? 'bg-slate-50/80' : 'hover:bg-slate-50/50'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onViewReceipt(bill)}
                        aria-label={`Open bill ${bill.invoiceNumber} for ${bill.customer.name}`}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {bill.customer.name}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              status === 'Cancelled'
                                ? 'bg-rose-100 text-rose-800'
                                : status === 'Returned'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {bill.invoiceNumber} · {bill.paymentMethod} · {bill.summary.totalQty} Qty
                        </div>
                        {bill.reissuedFromInvoiceNumber && (
                          <div className="text-[10.5px] font-semibold text-blue-700 mt-0.5">
                            Reissued from #{bill.reissuedFromInvoiceNumber}
                          </div>
                        )}
                        {bill.reissuedToInvoiceNumber && (
                          <div className="text-[10.5px] font-semibold text-rose-700 mt-0.5">
                            Cancelled &amp; reissued as #{bill.reissuedToInvoiceNumber}
                          </div>
                        )}
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                          {formatCompactPrice(bill.summary.grandTotal)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onViewReceipt(bill)}
                          aria-label={`Preview ${bill.invoiceNumber}`}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {bill.negativeStockWarnings && bill.negativeStockWarnings.length > 0 && (
                      <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-900 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span>{bill.negativeStockWarnings.join('; ')}</span>
                      </div>
                    )}

                    {(onReissueBill || onCancelOrReturnBill) && !isReversed && !isConfirming && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {onReissueBill && (
                          <button
                            type="button"
                            data-testid={`btn-reissue-bill-${bill.invoiceNumber}`}
                            onClick={() => onReissueBill(bill)}
                            className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2 py-1 text-[11px] font-semibold text-blue-800 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Cancel &amp; Reissue</span>
                          </button>
                        )}
                        {onCancelOrReturnBill && (
                          <>
                            <button
                              type="button"
                              data-testid={`btn-cancel-bill-${bill.invoiceNumber}`}
                              onClick={() => {
                                setConfirmingKey(billKey);
                                setConfirmMode('Cancelled');
                                setReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[11px] font-semibold text-rose-700 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Cancel Bill (Reverse Stock)</span>
                            </button>
                            <button
                              type="button"
                              data-testid={`btn-return-bill-${bill.invoiceNumber}`}
                              onClick={() => {
                                setConfirmingKey(billKey);
                                setConfirmMode('Returned');
                                setReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 hover:bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900 cursor-pointer"
                            >
                              <span>Return</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {isConfirming && onCancelOrReturnBill && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-2.5 space-y-2">
                        <div className="text-[11px] font-bold text-rose-900">
                          Confirm {confirmMode} &amp; Reverse Stock Movements / இருப்பு திரும்பச் சேர்
                        </div>
                        <input
                          type="text"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="Reason (e.g. Wrong order / Customer return)"
                          className="w-full h-8 px-2 rounded border border-rose-200 bg-white text-xs text-slate-900"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmingKey(null)}
                            className="h-7 px-2.5 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            Back
                          </button>
                          <button
                            type="button"
                            data-testid={`confirm-cancel-bill-${bill.invoiceNumber}`}
                            onClick={() => {
                              onCancelOrReturnBill(bill, confirmMode, reason.trim());
                              setConfirmingKey(null);
                            }}
                            className="h-7 px-3 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Confirm {confirmMode}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
