import React from 'react';
import { Clock, PauseCircle, Printer, X } from 'lucide-react';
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
  onClose,
}) => {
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
            {activeTab === 'held' ? 'Hold Bills' : 'Recent Bills'}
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
              No recent bills yet. Completed bills will appear here for quick preview and print.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
              {recentBills.map((bill) => (
                <button
                  key={bill.invoiceNumber}
                  type="button"
                  onClick={() => onViewReceipt(bill)}
                  aria-label={`Open bill ${bill.invoiceNumber} for ${bill.customer.name}`}
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {bill.customer.name}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {bill.invoiceNumber} · {bill.paymentMethod} · {bill.summary.totalQty} Qty
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                      {formatCompactPrice(bill.summary.grandTotal)}
                    </span>
                    <Printer className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
