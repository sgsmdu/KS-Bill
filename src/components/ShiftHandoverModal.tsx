import React, { useMemo, useState } from 'react';
import { Banknote, CheckCircle2, ClipboardCheck, History, X } from 'lucide-react';
import { CompletedBill } from '../types/billing';
import { KotBusinessBucket } from '../types/kot';
import { formatCurrency } from '../utils/billing';
import {
  ShiftHandoverBucket,
  computeShiftHandoverSummary,
} from '../utils/shiftHandover';

interface ShiftHandoverModalProps {
  isOpen: boolean;
  businessName: string;
  isWithGst: boolean;
  bucket: ShiftHandoverBucket;
  bills: CompletedBill[];
  kotBucket: KotBusinessBucket;
  actorName: string;
  onUpdateOpeningCash: (openingCash: number) => void;
  onRecordHandover: (params: {
    closingCountedCash: number;
    nextOpeningCash: number;
    note?: string;
  }) => void;
  onClose: () => void;
}

export const ShiftHandoverModal: React.FC<ShiftHandoverModalProps> = ({
  isOpen,
  businessName,
  isWithGst,
  bucket,
  bills,
  kotBucket,
  actorName,
  onUpdateOpeningCash,
  onRecordHandover,
  onClose,
}) => {
  const [openingInput, setOpeningInput] = useState<string>(() =>
    String(bucket.openingCash || 0),
  );
  const [countedInput, setCountedInput] = useState<string>('');
  const [nextFloatInput, setNextFloatInput] = useState<string>(() =>
    String(bucket.openingCash || 0),
  );
  const [handoverNote, setHandoverNote] = useState<string>('');

  const parsedCounted =
    countedInput.trim() === '' ? undefined : Math.max(0, Number(countedInput) || 0);

  const summary = useMemo(
    () =>
      computeShiftHandoverSummary({
        businessId: bucket.businessId,
        businessName,
        openingCash: bucket.openingCash,
        bills,
        kotBucket,
        shiftStartIso: bucket.shiftStartIso,
        closingCountedCash: parsedCounted,
      }),
    [bills, bucket.businessId, bucket.openingCash, bucket.shiftStartIso, businessName, kotBucket, parsedCounted],
  );

  if (!isOpen) return null;

  const effectiveCounted = parsedCounted ?? summary.expectedDrawerCash;
  const variance = Math.round((effectiveCounted - summary.expectedDrawerCash) * 100) / 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shift-handover-title"
      data-testid="shift-handover-modal"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Banknote className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="shift-handover-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                Shift Handover &amp; Cash Drawer
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="truncate font-semibold text-slate-700">{businessName}</span>
                <span
                  className={`px-1.5 py-0.5 rounded font-bold ${
                    isWithGst
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {isWithGst ? 'With-GST' : 'Without-GST'}
                </span>
                <span>· Staff: {actorName}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shift handover modal"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Opening Cash Control */}
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-end gap-3 justify-between">
            <div className="min-w-[180px] flex-1">
              <label
                htmlFor="shift-opening-cash-input"
                className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1"
              >
                Opening Cash Float (INR)
              </label>
              <input
                id="shift-opening-cash-input"
                type="number"
                min={0}
                step="0.01"
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const nextOpening = Math.max(0, Number(openingInput) || 0);
                onUpdateOpeningCash(nextOpening);
              }}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
            >
              Update Opening Cash
            </button>
          </div>

          {/* Payment Split Grid */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Shift Payment Split ({summary.paymentSplit.confirmedBillCount} bills)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50">
                <div className="text-[11px] font-semibold text-emerald-800">
                  Cash ({summary.paymentSplit.cashCount})
                </div>
                <div className="font-mono text-sm font-extrabold text-slate-900 mt-0.5">
                  {formatCurrency(summary.paymentSplit.Cash)}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/50">
                <div className="text-[11px] font-semibold text-blue-800">
                  UPI ({summary.paymentSplit.upiCount})
                </div>
                <div className="font-mono text-sm font-extrabold text-slate-900 mt-0.5">
                  {formatCurrency(summary.paymentSplit.UPI)}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/50">
                <div className="text-[11px] font-semibold text-indigo-800">
                  Card ({summary.paymentSplit.cardCount})
                </div>
                <div className="font-mono text-sm font-extrabold text-slate-900 mt-0.5">
                  {formatCurrency(summary.paymentSplit.Card)}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-[11px] font-semibold text-slate-700">
                  Split ({summary.paymentSplit.splitCount})
                </div>
                <div className="font-mono text-sm font-extrabold text-slate-900 mt-0.5">
                  {formatCurrency(summary.paymentSplit.Split)}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/50">
                <div className="text-[11px] font-semibold text-amber-800">
                  Credit ({summary.paymentSplit.creditCount})
                </div>
                <div className="font-mono text-sm font-extrabold text-slate-900 mt-0.5">
                  {formatCurrency(summary.paymentSplit.Credit)}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-slate-900 bg-slate-900 text-white">
                <div className="text-[11px] font-semibold text-slate-300">Gross Confirmed</div>
                <div className="font-mono text-sm font-extrabold mt-0.5">
                  {formatCurrency(summary.paymentSplit.grossConfirmedSales)}
                </div>
              </div>
            </div>
          </div>

          {/* Voids & Drawer Reconciliation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/40 space-y-1.5">
              <div className="text-xs font-bold text-rose-900">Void &amp; Cancellation Count</div>
              <div className="flex justify-between text-xs text-slate-700">
                <span>Cancelled Bills</span>
                <span className="font-mono font-bold">
                  {summary.cancelledBillCount} ({formatCurrency(summary.cancelledTotal)})
                </span>
              </div>
              <div className="flex justify-between text-xs text-slate-700">
                <span>Voided KOTs</span>
                <span className="font-mono font-bold">{summary.voidedKotCount}</span>
              </div>
              <div className="pt-1 border-t border-rose-200 flex justify-between text-xs font-extrabold text-rose-900">
                <span>Total Voids</span>
                <span data-testid="shift-total-voids" className="font-mono">
                  {summary.totalVoidCount}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
              <div className="text-xs font-bold text-slate-900">Cash Drawer Expected</div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Opening Cash</span>
                <span className="font-mono font-semibold">{formatCurrency(summary.openingCash)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>+ Cash Sales</span>
                <span className="font-mono font-semibold">
                  {formatCurrency(summary.paymentSplit.Cash)}
                </span>
              </div>
              <div className="pt-1 border-t border-slate-200 flex justify-between text-xs font-extrabold text-slate-900">
                <span>Expected Drawer Cash</span>
                <span data-testid="shift-expected-cash" className="font-mono">
                  {formatCurrency(summary.expectedDrawerCash)}
                </span>
              </div>
            </div>
          </div>

          {/* Close Shift Action */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRecordHandover({
                closingCountedCash: effectiveCounted,
                nextOpeningCash: Math.max(0, Number(nextFloatInput) || 0),
                note: handoverNote,
              });
              setCountedInput('');
              setHandoverNote('');
            }}
            className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-blue-700" />
                <span>Close Shift &amp; Save Handover Log</span>
              </div>
              <span
                className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                  variance === 0
                    ? 'bg-emerald-100 text-emerald-800'
                    : variance > 0
                      ? 'bg-blue-100 text-blue-800'
                      : 'bg-rose-100 text-rose-800'
                }`}
              >
                Variance: {variance >= 0 ? '+' : ''}
                {formatCurrency(variance)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Counted Cash in Drawer (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={String(summary.expectedDrawerCash)}
                  value={countedInput}
                  onChange={(e) => setCountedInput(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Carry Forward Next Opening Float (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={nextFloatInput}
                  onChange={(e) => setNextFloatInput(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm"
                />
              </div>
            </div>

            <input
              type="text"
              value={handoverNote}
              onChange={(e) => setHandoverNote(e.target.value)}
              placeholder="Handover note (e.g. Evening shift closed by Cashier 1)..."
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs"
            />

            <button
              type="submit"
              className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Save Shift Handover</span>
            </button>
          </form>

          {/* Previous Handovers */}
          {bucket.history.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                <span>Recent Shift Handovers ({bucket.history.length})</span>
              </div>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {bucket.history.slice(0, 5).map((rec) => (
                  <div
                    key={rec.id}
                    className="px-3 py-2 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{rec.closedBy}</span>{' '}
                      <span className="text-slate-500">
                        · {new Date(rec.closedAt).toLocaleString()}
                      </span>
                      {rec.note && <div className="text-[11px] text-slate-500">{rec.note}</div>}
                    </div>
                    <div className="font-mono text-[11px] text-slate-700 text-right">
                      <div>
                        Counted {formatCurrency(rec.closingCountedCash)} / Exp{' '}
                        {formatCurrency(rec.expectedDrawerCash)}
                      </div>
                      <div className="text-slate-500">
                        Sales {formatCurrency(rec.paymentSplit.grossConfirmedSales)} · Voids{' '}
                        {rec.totalVoidCount}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
