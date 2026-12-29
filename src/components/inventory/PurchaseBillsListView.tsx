import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Calendar,
  CreditCard,
  Edit3,
  Eye,
  FileText,
  History,
  Paperclip,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { VendorRecord } from '../../types/directory';
import {
  PurchaseBill,
  PurchaseBillStatus,
  PurchasePaymentStatus,
} from '../../types/inventory';
import { formatCurrency } from '../../utils/billing';

interface PurchaseBillsListViewProps {
  bills: PurchaseBill[];
  vendors: VendorRecord[];
  onNewPurchaseBill: () => void;
  onOpenVendorImporter?: () => void;
  onEditBill: (bill: PurchaseBill) => void;
  onCancelBill: (billId: string, reason: string) => void;
  onPayVendor: (vendorId?: string) => void;
}

export const PurchaseBillsListView: React.FC<PurchaseBillsListViewProps> = ({
  bills,
  vendors,
  onNewPurchaseBill,
  onOpenVendorImporter,
  onEditBill,
  onCancelBill,
  onPayVendor,
}) => {
  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | PurchaseBillStatus>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PurchasePaymentStatus>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [detailBillId, setDetailBillId] = useState<string | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((bill) => {
      if (vendorFilter !== 'all' && bill.vendorId !== vendorFilter) return false;
      if (statusFilter !== 'all' && bill.status !== statusFilter) return false;
      if (paymentFilter !== 'all' && bill.paymentStatus !== paymentFilter) return false;
      if (dateFrom && bill.billDate < dateFrom) return false;
      if (dateTo && bill.billDate > dateTo) return false;
      if (q) {
        const hitLine = bill.lines.some((l) => l.itemName.toLowerCase().includes(q));
        if (
          !bill.billNumber.toLowerCase().includes(q) &&
          !bill.vendorName.toLowerCase().includes(q) &&
          !hitLine
        ) {
          return false;
        }
      }
      return true;
    });
  }, [bills, search, vendorFilter, statusFilter, paymentFilter, dateFrom, dateTo]);

  const kpis = useMemo(() => {
    const confirmed = bills.filter((b) => b.status === 'Confirmed');
    const drafts = bills.filter((b) => b.status === 'Draft');
    const totalPayable = confirmed.reduce((sum, b) => sum + b.balanceDue, 0);
    const unpaidCount = confirmed.filter((b) => b.balanceDue > 0).length;
    return {
      totalCount: bills.length,
      confirmedCount: confirmed.length,
      draftCount: drafts.length,
      totalPayable,
      unpaidCount,
    };
  }, [bills]);

  const detailBill = useMemo(
    () => (detailBillId ? bills.find((b) => b.id === detailBillId) ?? null : null),
    [bills, detailBillId],
  );

  const handleConfirmCancel = () => {
    if (!cancelTargetId) return;
    if (!cancelReason.trim()) {
      setCancelError('A cancellation reason is mandatory.');
      return;
    }
    onCancelBill(cancelTargetId, cancelReason.trim());
    setCancelTargetId(null);
    setCancelReason('');
    setCancelError(null);
  };

  return (
    <div className="space-y-4">
      {/* Header & KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Purchase Bills · கொள்முதல் பில்கள்
          </h3>
          <p className="text-xs text-slate-500">
            Confirmed bills update stock & vendor ledger atomically and cannot be hard-deleted.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onPayVendor()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <CreditCard className="h-4 w-4" />
            Pay Vendor · பணம் செலுத்து
          </button>
          <button
            type="button"
            onClick={onNewPurchaseBill}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            New Purchase Bill
          </button>
          {onOpenVendorImporter && (
            <button
              type="button"
              data-testid="purchase-bills-open-importer-btn"
              onClick={onOpenVendorImporter}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-900 hover:bg-blue-100 cursor-pointer"
            >
              <FileText className="h-4 w-4" />
              Vendor Bill OCR (PC/Tab)
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Total Bills</p>
          <p className="mt-0.5 text-lg font-black text-slate-900">{kpis.totalCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Pending Payable</p>
          <p className="mt-0.5 text-lg font-black text-rose-700">
            {formatCurrency(kpis.totalPayable)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Unpaid / Partial Bills</p>
          <p className="mt-0.5 text-lg font-black text-amber-700">{kpis.unpaidCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Drafts</p>
          <p className="mt-0.5 text-lg font-black text-indigo-700">{kpis.draftCount}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bill no, vendor, item..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-blue-500"
          />
        </div>
        <select
          value={vendorFilter}
          onChange={(e) => setVendorFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
        >
          <option value="all">All Vendors</option>
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | PurchaseBillStatus)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
        >
          <option value="all">All Statuses</option>
          <option value="Confirmed">Confirmed</option>
          <option value="Draft">Draft</option>
          <option value="Cancelled">Cancelled</option>
        </select>
        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value as 'all' | PurchasePaymentStatus)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
        >
          <option value="all">All Payments</option>
          <option value="Paid">Paid</option>
          <option value="Partial">Partial</option>
          <option value="Pending">Pending</option>
          <option value="Overdue">Overdue</option>
        </select>
        <div className="grid grid-cols-2 gap-1">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            className="rounded-lg border border-slate-300 px-1.5 py-1.5 text-[11px] outline-none"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            className="rounded-lg border border-slate-300 px-1.5 py-1.5 text-[11px] outline-none"
          />
        </div>
      </div>

      {/* Bill List (Mobile Cards + Desktop Table) */}
      {filteredBills.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center">
          <FileText className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-bold text-slate-700">No purchase bills match filters</p>
          <p className="text-xs text-slate-500">
            Click "New Purchase Bill" or scan a supplier invoice with OCR to create one.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredBills.map((bill) => (
            <div
              key={bill.id}
              className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs transition hover:border-blue-300"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-sm font-black text-slate-900">
                      {bill.billNumber}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        bill.status === 'Confirmed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : bill.status === 'Draft'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-slate-200 text-slate-700 line-through'
                      }`}
                    >
                      {bill.status}
                    </span>
                    {bill.status !== 'Cancelled' && (
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          bill.paymentStatus === 'Paid'
                            ? 'bg-emerald-50 text-emerald-700'
                            : bill.paymentStatus === 'Overdue'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {bill.paymentStatus}
                      </span>
                    )}
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      {bill.source}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-bold text-slate-800">{bill.vendorName}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      Bill: {bill.billDate}
                    </span>
                    <span>Due: {bill.dueDate}</span>
                    <span>{bill.lines.length} item(s)</span>
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-base font-black text-slate-900">
                    {formatCurrency(bill.grandTotal)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Paid: {formatCurrency(bill.paidAmount)} ·{' '}
                    <span
                      className={
                        bill.balanceDue > 0 ? 'font-bold text-rose-700' : 'text-emerald-700'
                      }
                    >
                      Bal: {formatCurrency(bill.balanceDue)}
                    </span>
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 pt-2.5">
                <button
                  type="button"
                  onClick={() => setDetailBillId(bill.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  <Eye className="h-3.5 w-3.5" />
                  View Details
                </button>
                {bill.status !== 'Cancelled' && (
                  <button
                    type="button"
                    onClick={() => onEditBill(bill)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {bill.status === 'Draft' ? 'Resume / Confirm' : 'Edit'}
                  </button>
                )}
                {bill.status === 'Confirmed' && bill.balanceDue > 0 && (
                  <button
                    type="button"
                    onClick={() => onPayVendor(bill.vendorId)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    Pay Now
                  </button>
                )}
                {bill.status !== 'Cancelled' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelTargetId(bill.id);
                      setCancelReason('');
                      setCancelError(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Cancel Bill
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Bill Detail Modal */}
      {detailBill && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Purchase Bill Details"
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
              <div className="min-w-0">
                <h4 className="truncate text-sm font-bold sm:text-base">
                  Bill {detailBill.billNumber} — {detailBill.vendorName}
                </h4>
                <p className="text-[11px] text-slate-300">
                  {detailBill.status} · {detailBill.paymentStatus} · Bill Date {detailBill.billDate}{' '}
                  · Entry {detailBill.entryDate} · Due {detailBill.dueDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailBillId(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {detailBill.status === 'Cancelled' && detailBill.cancelledReason && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                  <strong>Cancelled Reason:</strong> {detailBill.cancelledReason}
                </div>
              )}

              {/* Stored Item Lines */}
              <div>
                <h5 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                  Stored Item Lines ({detailBill.lines.length})
                </h5>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-bold text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Item</th>
                        <th className="px-2 py-2">Qty</th>
                        <th className="px-2 py-2">Rate</th>
                        <th className="px-2 py-2">GST</th>
                        <th className="px-2 py-2">Sale Price</th>
                        <th className="px-3 py-2 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {detailBill.lines.map((line) => (
                        <tr key={line.id}>
                          <td className="px-3 py-2">
                            <p className="font-semibold text-slate-900">{line.itemName}</p>
                            <p className="text-[10px] text-slate-500">
                              {line.hsnCode ? `HSN ${line.hsnCode} · ` : ''}
                              {line.rackNumber ? `Rack ${line.rackNumber}` : 'No Rack'}
                              {line.pendingSalePrice ? ' · Pending Price' : ''}
                              {line.pendingStockPutAway ? ' · Pending Put-Away' : ''}
                            </p>
                          </td>
                          <td className="px-2 py-2 font-medium">
                            {line.qty} {line.unit}
                          </td>
                          <td className="px-2 py-2">{formatCurrency(line.purchaseRate)}</td>
                          <td className="px-2 py-2">
                            {line.gstRate}% ({formatCurrency(line.gstAmount)})
                          </td>
                          <td className="px-2 py-2">
                            {line.salePrice && line.salePrice > 0 ? (
                              <span className="font-semibold text-emerald-700">
                                {formatCurrency(line.salePrice)}
                              </span>
                            ) : (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                Pending
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-slate-900">
                            {formatCurrency(line.lineTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Totals & Payments */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <h5 className="mb-2 font-bold text-slate-800">Payments Recorded</h5>
                  {detailBill.payments.length === 0 ? (
                    <p className="text-slate-500">No payments recorded yet.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {detailBill.payments.map((p) => (
                        <li
                          key={p.id}
                          className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5"
                        >
                          <span>
                            <strong>{p.mode}</strong> · {p.paidAt}
                            {p.referenceNo ? ` (${p.referenceNo})` : ''}
                          </span>
                          <span className="font-bold text-emerald-700">
                            {formatCurrency(p.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <h5 className="mb-2 font-bold text-slate-800">Bill Summary</h5>
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span>{formatCurrency(detailBill.subtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>GST Total</span>
                      <span>{formatCurrency(detailBill.gstTotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Other Charges</span>
                      <span>{formatCurrency(detailBill.otherCharges)}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1 text-sm font-black">
                      <span>Grand Total</span>
                      <span>{formatCurrency(detailBill.grandTotal)}</span>
                    </div>
                    <div className="flex justify-between text-rose-700">
                      <span>Balance Due</span>
                      <strong>{formatCurrency(detailBill.balanceDue)}</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Attachment Preview */}
              {detailBill.attachmentDataUrl && (
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="mb-2 inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <Paperclip className="h-3.5 w-3.5" />
                    Attached Bill Photo: {detailBill.attachmentName || 'Invoice Image'}
                  </p>
                  {detailBill.attachmentDataUrl.startsWith('data:image/') && (
                    <img
                      src={detailBill.attachmentDataUrl}
                      alt="Supplier bill attachment"
                      className="max-h-56 rounded-lg border border-slate-200 object-contain"
                    />
                  )}
                </div>
              )}

              {/* Audit History */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <h5 className="mb-2 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <History className="h-3.5 w-3.5" />
                  Audit History ({detailBill.auditHistory.length})
                </h5>
                <div className="space-y-2">
                  {detailBill.auditHistory.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-slate-900">{entry.action}</span>
                        <span className="text-[11px] text-slate-500">
                          {entry.actor} · {entry.timestamp}
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-700">{entry.summary}</p>
                      {entry.reason && (
                        <p className="mt-0.5 text-[11px] italic text-amber-800">
                          Reason: {entry.reason}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-4 py-3">
              <button
                type="button"
                onClick={() => setDetailBillId(null)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Cancel Reason Modal */}
      {cancelTargetId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Cancel Purchase Bill"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Cancel Purchase Bill · பில் ரத்து செய்
                </h4>
                <p className="mt-1 text-xs text-slate-600">
                  Confirmed bills are never deleted. Cancelling will atomically reverse stock
                  quantities and vendor ledger balances, and record your reason in the audit trail.
                </p>
              </div>
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Cancellation Reason * · ரத்து காரணம்
              </label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => {
                  setCancelReason(e.target.value);
                  setCancelError(null);
                }}
                placeholder="e.g. Wrong supplier billed / duplicate entry / goods returned"
                className="w-full rounded-xl border border-slate-300 p-2.5 text-xs outline-none focus:border-rose-500"
              />
              {cancelError && (
                <p className="mt-1 text-xs font-semibold text-rose-600">{cancelError}</p>
              )}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCancelTargetId(null);
                  setCancelReason('');
                  setCancelError(null);
                }}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700"
              >
                Keep Bill
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                Confirm Cancellation & Reverse Stock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
