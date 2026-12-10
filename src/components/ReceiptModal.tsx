import React from 'react';
import { CheckCircle2, Printer, PlusCircle, X } from 'lucide-react';
import { CompletedBill } from '../types/billing';
import { calculateLineMetrics, formatCurrency } from '../utils/billing';

interface ReceiptModalProps {
  bill: CompletedBill | null;
  onClose: () => void;
  onStartNewBill: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  bill,
  onClose,
  onStartNewBill,
}) => {
  if (!bill) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Top confirmation banner */}
        <div className="px-5 py-3.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <h2 id="receipt-modal-title" className="text-sm font-bold">
              Bill Completed · {bill.invoiceNumber}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invoice receipt"
            className="w-7 h-7 rounded-lg hover:bg-emerald-100 flex items-center justify-center text-emerald-800 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Printable Receipt Body */}
        <div className="p-5 overflow-y-auto ks-scroll-y flex-1">
          <div
            id="ks-printable-receipt"
            className="border border-slate-200 rounded-xl p-4 bg-white text-slate-900"
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              <div className="font-bold text-base tracking-tight">KS Billing</div>
              <div className="text-[11px] text-slate-500">
                One Platform. Every Business. Every Device.
              </div>
              <div className="text-[11px] text-slate-500 mt-1 font-mono">
                GSTIN: 29AABCK7740M1Z4 · Counter 01
              </div>
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-300 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Invoice</span>
                <span className="font-mono font-semibold">{bill.invoiceNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Date</span>
                <span className="font-mono">{bill.createdAt}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Customer</span>
                <span className="font-semibold text-right">{bill.customer.name}</span>
              </div>
              {bill.customer.gstin && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer GSTIN</span>
                  <span className="font-mono">{bill.customer.gstin}</span>
                </div>
              )}
            </div>

            <table className="w-full text-xs my-2.5">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                  <th className="py-1 text-left font-semibold">Item</th>
                  <th className="py-1 text-right font-semibold">Qty</th>
                  <th className="py-1 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bill.items.map((item) => {
                  const m = calculateLineMetrics(item, bill.taxEnabled);
                  return (
                    <tr key={`${item.productId}-${item.rate}`}>
                      <td className="py-1.5 pr-2">
                        <div className="font-medium text-slate-900">{item.shortName}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {formatCurrency(item.rate)}
                          {item.discountPercent > 0 ? ` (-${item.discountPercent}%)` : ''}
                        </div>
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums align-top">
                        {item.qty}
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums font-semibold align-top">
                        {formatCurrency(m.lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="border-t border-dashed border-slate-300 pt-2.5 text-xs space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(bill.summary.subtotal)}
                </span>
              </div>
              {bill.summary.lineDiscountTotal + bill.summary.billDiscountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Total Discount</span>
                  <span className="font-mono tabular-nums">
                    −{formatCurrency(bill.summary.lineDiscountTotal + bill.summary.billDiscountAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>GST</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(bill.summary.taxTotal)}
                </span>
              </div>
              {Math.abs(bill.summary.roundOff) > 0.001 && (
                <div className="flex justify-between text-slate-500">
                  <span>Round Off</span>
                  <span className="font-mono tabular-nums">
                    {bill.summary.roundOff >= 0 ? '+' : ''}
                    {bill.summary.roundOff.toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-1.5 border-t border-slate-200">
                <span>Grand Total</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(bill.summary.grandTotal)}
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-600 pt-1">
                <span>Paid via {bill.paymentMethod}</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(bill.amountTendered)}
                </span>
              </div>
              {bill.changeDue > 0 && (
                <div className="flex justify-between text-[11px] text-emerald-700 font-semibold">
                  <span>Change Returned</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(bill.changeDue)}
                  </span>
                </div>
              )}
            </div>

            {bill.note && (
              <div className="mt-2.5 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                Note: {bill.note}
              </div>
            )}

            <div className="mt-3 pt-2 border-t border-dashed border-slate-300 text-center text-[11px] text-slate-500">
              Thank you for your business. Powered by KS Billing.
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>Print Receipt</span>
          </button>
          <button
            type="button"
            onClick={onStartNewBill}
            className="h-10 px-5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            <span>New Bill</span>
          </button>
        </div>
      </div>
    </div>
  );
};
