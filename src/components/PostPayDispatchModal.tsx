import React, { useEffect } from 'react';
import { CheckCircle2, ChefHat, Eye, Printer, UtensilsCrossed, X } from 'lucide-react';
import { CompletedBill } from '../types/billing';
import { formatCurrency } from '../utils/billing';
import { PostPayDispatchAction } from '../utils/postPayDispatch';

interface PostPayDispatchModalProps {
  bill: CompletedBill | null;
  kotEnabled: boolean;
  counterPrinterName: string;
  kitchenPrinterSummary?: string;
  onDispatch: (action: PostPayDispatchAction) => void;
  onOpenReceiptPreview: (bill: CompletedBill) => void;
  onClose: () => void;
}

export const PostPayDispatchModal: React.FC<PostPayDispatchModalProps> = ({
  bill,
  kotEnabled,
  counterPrinterName,
  kitchenPrinterSummary,
  onDispatch,
  onOpenReceiptPreview,
  onClose,
}) => {
  useEffect(() => {
    if (!bill) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        onDispatch('done_no_print');
      } else if (e.key === '2') {
        e.preventDefault();
        onDispatch('print');
      } else if (e.key === '3' && kotEnabled) {
        e.preventDefault();
        onDispatch('kitchen');
      } else if (e.key === '4' && kotEnabled) {
        e.preventDefault();
        onDispatch('kitchen_and_print');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [bill, kotEnabled, onDispatch, onClose]);

  if (!bill) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-pay-dispatch-title"
      data-testid="post-pay-dispatch-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-emerald-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="post-pay-dispatch-title"
                className="text-sm font-extrabold text-slate-900"
              >
                Payment Recorded · {bill.invoiceNumber}
              </h2>
              <p className="text-xs text-emerald-800 font-semibold font-mono tabular-nums">
                {formatCurrency(bill.summary.grandTotal)} via {bill.paymentMethod}
                {bill.splitBreakdown
                  ? ` (Cash ₹${bill.splitBreakdown.cash} · UPI ₹${bill.splitBreakdown.upi}${
                      bill.splitBreakdown.extra > 0 ? ` · Card ₹${bill.splitBreakdown.extra}` : ''
                    })`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dispatch prompt"
            className="w-8 h-8 rounded-lg hover:bg-emerald-100 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <p className="text-xs font-semibold text-slate-600">
            Choose print &amp; kitchen dispatch action (Keys 1–{kotEnabled ? '4' : '2'}):
          </p>

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              data-testid="dispatch-done-no-print"
              onClick={() => onDispatch('done_no_print')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-between text-left cursor-pointer"
            >
              <div>
                <div className="text-xs font-bold text-slate-900">1. Done / No Print</div>
                <div className="text-[11px] text-slate-500">
                  Payment saved only · no counter print · no kitchen dispatch
                </div>
              </div>
              <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0" />
            </button>

            <button
              type="button"
              data-testid="dispatch-print"
              onClick={() => onDispatch('print')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-blue-300 bg-blue-50/60 hover:bg-blue-100/70 flex items-center justify-between text-left cursor-pointer"
            >
              <div>
                <div className="text-xs font-bold text-blue-950">2. Print Counter Bill</div>
                <div className="text-[11px] text-blue-800 truncate">
                  Direct print to: {counterPrinterName || 'Default Counter Printer'}
                </div>
              </div>
              <Printer className="w-4 h-4 text-blue-700 shrink-0" />
            </button>

            {kotEnabled && (
              <>
                <button
                  type="button"
                  data-testid="dispatch-kitchen"
                  onClick={() => onDispatch('kitchen')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50/70 hover:bg-amber-100/80 flex items-center justify-between text-left cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-amber-950">
                      3. Kitchen (Counter Print + Display)
                    </div>
                    <div className="text-[11px] text-amber-800">
                      Counter bill + send order to Kitchen Display (no kitchen printer)
                    </div>
                  </div>
                  <ChefHat className="w-4 h-4 text-amber-700 shrink-0" />
                </button>

                <button
                  type="button"
                  data-testid="dispatch-kitchen-and-print"
                  onClick={() => onDispatch('kitchen_and_print')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-emerald-500 bg-emerald-700 hover:bg-emerald-800 text-white flex items-center justify-between text-left cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold">
                      4. Kitchen + Print (Counter + Display + Kitchen KOT)
                    </div>
                    <div className="text-[11px] text-emerald-100 truncate">
                      {kitchenPrinterSummary || 'Counter printer + Kitchen Display + Station KOT printers'}
                    </div>
                  </div>
                  <UtensilsCrossed className="w-4 h-4 shrink-0" />
                </button>
              </>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="dispatch-view-full-receipt"
              onClick={() => onOpenReceiptPreview(bill)}
              className="h-8 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview / PDF / WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Start Next Bill
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
