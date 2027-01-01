import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CreditCard, Wallet, X } from 'lucide-react';
import { VendorLedgerEntry, VendorRecord } from '../../types/directory';
import { PurchaseBill, PurchasePaymentMode } from '../../types/inventory';
import { formatCurrency } from '../../utils/billing';
import { roundMoney } from '../../utils/inventoryLogic';
import {
  VendorBillAllocation,
  calculateVendorAdvanceBalance,
  calculateVendorPayableBalance,
} from '../../utils/purchaseBillLogic';

export type VendorPaymentFlowTab = 'bills' | 'advance';

interface PayVendorModalProps {
  isOpen: boolean;
  businessId?: string;
  vendors: VendorRecord[];
  vendorLedger: VendorLedgerEntry[];
  bills: PurchaseBill[];
  initialVendorId?: string;
  onSubmitSettlement: (payload: {
    vendorId: string;
    allocations: VendorBillAllocation[];
    mode: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>;
    referenceNo: string;
    paidAt: string;
    notes: string;
  }) => void;
  onRecordAdvance?: (payload: {
    vendorId: string;
    amount: number;
    mode: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>;
    referenceNo: string;
    paidAt: string;
    notes: string;
    autoApplyToOpenBills: boolean;
  }) => void;
  onClose: () => void;
}

const PAYMENT_MODES: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>[] = [
  'Cash',
  'UPI',
  'Bank transfer',
  'Cheque',
  'Card',
];

export const PayVendorModal: React.FC<PayVendorModalProps> = ({
  isOpen,
  businessId = '',
  vendors,
  vendorLedger,
  bills,
  initialVendorId,
  onSubmitSettlement,
  onRecordAdvance,
  onClose,
}) => {
  const [selectedVendorId, setSelectedVendorId] = useState(
    () =>
      initialVendorId ||
      bills.find((b) => b.status === 'Confirmed' && b.balanceDue > 0)?.vendorId ||
      vendors[0]?.id ||
      '',
  );
  const [paymentFlowTab, setPaymentFlowTab] = useState<VendorPaymentFlowTab>('bills');
  const [mode, setMode] = useState<Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>>('UPI');
  const [referenceNo, setReferenceNo] = useState('');
  const [paidAt, setPaidAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});
  const [advanceAmount, setAdvanceAmount] = useState<string>('');
  const [autoApplyAdvance, setAutoApplyAdvance] = useState<boolean>(true);

  useEffect(() => {
    if (!isOpen) return;
    const defaultVendor =
      initialVendorId ||
      bills.find((b) => b.status === 'Confirmed' && b.balanceDue > 0)?.vendorId ||
      vendors[0]?.id ||
      '';
    setSelectedVendorId(defaultVendor);
    setPaymentFlowTab('bills');
    setReferenceNo('');
    setNotes('');
    setAllocMap({});
    setAdvanceAmount('');
    setAutoApplyAdvance(true);
  }, [isOpen, initialVendorId, bills, vendors]);

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === selectedVendorId) ?? null,
    [vendors, selectedVendorId],
  );

  const vendorPendingBills = useMemo(
    () =>
      bills.filter(
        (b) =>
          b.vendorId === selectedVendorId &&
          b.status === 'Confirmed' &&
          b.balanceDue > 0 &&
          (!businessId || !b.businessId || b.businessId === businessId),
      ),
    [bills, businessId, selectedVendorId],
  );

  const vendorBalance = useMemo(
    () =>
      selectedVendor
        ? calculateVendorPayableBalance(selectedVendor, vendorLedger, businessId || undefined)
        : 0,
    [businessId, selectedVendor, vendorLedger],
  );

  const remainingAdvance = useMemo(
    () =>
      selectedVendor
        ? calculateVendorAdvanceBalance(selectedVendor.id, businessId, vendorLedger, bills)
        : 0,
    [bills, businessId, selectedVendor, vendorLedger],
  );

  const parsedAdvanceAmount = useMemo(() => {
    const val = parseFloat(advanceAmount || '0');
    return Number.isFinite(val) && val > 0 ? roundMoney(val) : 0;
  }, [advanceAmount]);

  const totalAllocated = useMemo(() => {
    return roundMoney(
      vendorPendingBills.reduce((sum, b) => {
        const val = parseFloat(allocMap[b.id] || '0');
        return sum + (Number.isFinite(val) && val > 0 ? Math.min(b.balanceDue, val) : 0);
      }, 0),
    );
  }, [allocMap, vendorPendingBills]);

  if (!isOpen) return null;

  const handlePayAllFull = () => {
    const next: Record<string, string> = {};
    for (const b of vendorPendingBills) {
      next[b.id] = String(b.balanceDue);
    }
    setAllocMap(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVendorId) return;

    if (paymentFlowTab === 'advance') {
      if (parsedAdvanceAmount <= 0 || !onRecordAdvance) return;
      onRecordAdvance({
        vendorId: selectedVendorId,
        amount: parsedAdvanceAmount,
        mode,
        referenceNo: referenceNo.trim(),
        paidAt,
        notes: notes.trim(),
        autoApplyToOpenBills: autoApplyAdvance,
      });
      onClose();
      return;
    }

    if (totalAllocated <= 0) return;
    const allocations: VendorBillAllocation[] = vendorPendingBills
      .map((b) => {
        const val = parseFloat(allocMap[b.id] || '0');
        return {
          billId: b.id,
          amount: Number.isFinite(val) && val > 0 ? Math.min(b.balanceDue, roundMoney(val)) : 0,
        };
      })
      .filter((a) => a.amount > 0);

    if (allocations.length === 0) return;
    onSubmitSettlement({
      vendorId: selectedVendorId,
      allocations,
      mode,
      referenceNo: referenceNo.trim(),
      paidAt,
      notes: notes.trim(),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pay-vendor-title"
      data-testid="pay-vendor-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <div>
              <h2 id="pay-vendor-title" className="text-sm sm:text-base font-bold text-slate-900">
                Pay Vendor / விற்பனையாளருக்கு பணம் செலுத்து
              </h2>
              <p className="text-[11px] text-slate-500">
                Settle one or many pending purchase bills (partial payments supported).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pay vendor modal"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto ks-scroll-y space-y-4 flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Select Vendor / விற்பனையாளர்
              </label>
              <select
                data-testid="pay-vendor-select"
                value={selectedVendorId}
                onChange={(e) => {
                  setSelectedVendorId(e.target.value);
                  setAllocMap({});
                }}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
              >
                <option value="">-- Choose Vendor --</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} {v.phone ? `(${v.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {selectedVendor && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-4">
                  <div>
                    <div className="text-[11px] text-slate-500">Current Payable Balance</div>
                    <div className="font-mono tabular-nums text-base font-extrabold text-slate-900">
                      {formatCurrency(vendorBalance)}
                    </div>
                  </div>
                  <div className="border-l border-slate-200 pl-3">
                    <div className="text-[11px] text-slate-500">Remaining Advance</div>
                    <div
                      data-testid="pay-vendor-advance-balance"
                      className={`font-mono tabular-nums text-sm font-extrabold ${
                        remainingAdvance > 0 ? 'text-blue-700' : 'text-slate-500'
                      }`}
                    >
                      {formatCurrency(remainingAdvance)}
                    </div>
                  </div>
                </div>
                {paymentFlowTab === 'bills' && vendorPendingBills.length > 0 && (
                  <button
                    type="button"
                    data-testid="pay-vendor-fill-all-btn"
                    onClick={handlePayAllFull}
                    className="h-8 px-2.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-[11px] font-bold cursor-pointer"
                  >
                    Fill All Due
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Payment Type Toggle: Bill Settlement vs Vendor Advance */}
          {onRecordAdvance && (
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
              <button
                type="button"
                data-testid="pay-vendor-tab-bills"
                onClick={() => setPaymentFlowTab('bills')}
                className={`flex-1 h-8 rounded-lg text-xs font-bold cursor-pointer transition ${
                  paymentFlowTab === 'bills'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Settle Pending Bills ({vendorPendingBills.length})
              </button>
              <button
                type="button"
                data-testid="pay-vendor-tab-advance"
                onClick={() => setPaymentFlowTab('advance')}
                className={`flex-1 h-8 rounded-lg text-xs font-bold cursor-pointer transition ${
                  paymentFlowTab === 'advance'
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Record Advance Payment
              </button>
            </div>
          )}

          {paymentFlowTab === 'advance' ? (
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Vendor Advance Amount (₹) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  data-testid="pay-vendor-advance-amount-input"
                  value={advanceAmount}
                  onChange={(e) => setAdvanceAmount(e.target.value)}
                  placeholder="Enter advance amount (e.g. 5000)"
                  className="w-full h-10 px-3 rounded-lg border border-blue-300 bg-white font-mono text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="pay-vendor-advance-auto-apply"
                  checked={autoApplyAdvance}
                  onChange={(e) => setAutoApplyAdvance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>
                  Automatically reduce open pending vendor bills first (FIFO) and keep any remaining balance as Vendor Advance for upcoming bills.
                </span>
              </label>
            </div>
          ) : (
          /* Pending Bills Allocation List */
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-700">
              <span>Pending / Partial Purchase Bills ({vendorPendingBills.length})</span>
              <span>Pay Now (₹)</span>
            </div>
            {vendorPendingBills.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No unpaid confirmed purchase bills found for this vendor.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {vendorPendingBills.map((bill) => (
                  <div
                    key={bill.id}
                    className="p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <span className="font-mono">{bill.billNumber}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            bill.paymentStatus === 'Overdue'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {bill.paymentStatus}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        Date: {bill.billDate} · Due: {bill.dueDate} · Total:{' '}
                        {formatCurrency(bill.grandTotal)} · Balance:{' '}
                        <strong className="text-red-700">{formatCurrency(bill.balanceDue)}</strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setAllocMap((prev) => ({ ...prev, [bill.id]: String(bill.balanceDue) }))
                        }
                        className="h-8 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        Full
                      </button>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={bill.balanceDue}
                        data-testid={`pay-vendor-bill-input-${bill.billNumber}`}
                        value={allocMap[bill.id] ?? ''}
                        onChange={(e) =>
                          setAllocMap((prev) => ({ ...prev, [bill.id]: e.target.value }))
                        }
                        placeholder="0.00"
                        className="w-28 h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-right text-xs font-bold text-slate-900"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {/* Payment Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Payment Mode / முறை
              </label>
              <select
                data-testid="pay-vendor-mode-select"
                value={mode}
                onChange={(e) =>
                  setMode(e.target.value as Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>)
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Reference No. (UTR / Cheque)
              </label>
              <input
                type="text"
                data-testid="pay-vendor-ref-input"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="UPI / NEFT / Chq #"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Payment Date / தேதி
              </label>
              <input
                type="date"
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Settlement note..."
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs">
            <CreditCard className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <span className="text-slate-600">
              {paymentFlowTab === 'advance' ? 'Advance Amount:' : 'Total Paying Now:'}
            </span>
            <span
              data-testid="pay-vendor-total-amount"
              className="font-mono tabular-nums text-sm font-extrabold text-emerald-700"
            >
              {formatCurrency(paymentFlowTab === 'advance' ? parsedAdvanceAmount : totalAllocated)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="pay-vendor-submit-btn"
              disabled={
                !selectedVendorId ||
                (paymentFlowTab === 'advance' ? parsedAdvanceAmount <= 0 : totalAllocated <= 0)
              }
              className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>
                {paymentFlowTab === 'advance'
                  ? 'Record Advance / முன்பணம்'
                  : 'Record Payment / பதிவு செய்'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
