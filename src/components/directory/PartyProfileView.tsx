import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Edit3,
  ExternalLink,
  Link2,
  Lock,
  PlusCircle,
  Search,
  Unlink,
  X,
} from 'lucide-react';
import {
  AuditLogEntry,
  CustomerEstimate,
  CustomerLedgerEntry,
  CustomerRecord,
  PartyRole,
  PurchaseBillRecord,
  RolePermissions,
  VendorLedgerEntry,
  VendorRecord,
} from '../../types/directory';
import { formatCurrency } from '../../utils/billing';
import {
  calculateCustomerFinancials,
  calculateVendorFinancials,
  normalizeDigits,
} from '../../utils/directoryLogic';

interface PartyProfileViewProps {
  role: PartyRole;
  record: CustomerRecord | VendorRecord;
  oppositeRecords: (CustomerRecord | VendorRecord)[];
  customerLedger: CustomerLedgerEntry[];
  customerEstimates: CustomerEstimate[];
  vendorLedger: VendorLedgerEntry[];
  purchaseBills: PurchaseBillRecord[];
  auditLogs: AuditLogEntry[];
  permissions: RolePermissions;
  onBack: () => void;
  onEdit: () => void;
  onToggleActive: () => void;
  onLinkRecord: (customerId: string, vendorId: string) => void;
  onUnlinkRecord: (customerId: string, vendorId: string) => void;
  onOpenOppositeProfile: (oppositeRole: PartyRole, id: string) => void;
  onRecordPayment: (amount: number, mode: string, notes: string) => void;
  onUpdateNotes: (notes: string) => void;
}

export const PartyProfileView: React.FC<PartyProfileViewProps> = ({
  role,
  record,
  oppositeRecords,
  customerLedger,
  customerEstimates,
  vendorLedger,
  purchaseBills,
  auditLogs,
  permissions,
  onBack,
  onEdit,
  onToggleActive,
  onLinkRecord,
  onUnlinkRecord,
  onOpenOppositeProfile,
  onRecordPayment,
  onUpdateNotes,
}) => {
  const isCustomer = role === 'customer';
  const roleLabel = isCustomer ? 'Customer' : 'Vendor';
  const oppositeRole: PartyRole = isCustomer ? 'vendor' : 'customer';
  const oppositeLabel = isCustomer ? 'Vendor' : 'Customer';

  const tabs = isCustomer
    ? ([
        { id: 'overview', label: 'Overview' },
        { id: 'history', label: 'Sales History' },
        { id: 'ledger', label: 'Customer Ledger' },
        { id: 'outstanding', label: 'Outstanding' },
        { id: 'payments', label: 'Payments Received' },
        { id: 'docs', label: 'Estimates / Quotations' },
        { id: 'notes', label: 'Notes & Audit' },
      ] as const)
    : ([
        { id: 'overview', label: 'Overview' },
        { id: 'history', label: 'Purchase History' },
        { id: 'ledger', label: 'Vendor Ledger' },
        { id: 'outstanding', label: 'Outstanding Payable' },
        { id: 'payments', label: 'Payments Made' },
        { id: 'docs', label: 'Purchase Bills' },
        { id: 'notes', label: 'Notes & Audit' },
      ] as const);

  const [activeTab, setActiveTab] = useState<string>('overview');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [pendingLinkCandidate, setPendingLinkCandidate] = useState<
    CustomerRecord | VendorRecord | null
  >(null);
  const [unlinkModalOpen, setUnlinkModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [noteDraft, setNoteDraft] = useState(record.notes || '');

  const linkedOppositeId =
    record.role === 'customer' ? record.linkedVendorId : record.linkedCustomerId;

  const linkedOpposite = useMemo(
    () => oppositeRecords.find((r) => r.id === linkedOppositeId),
    [oppositeRecords, linkedOppositeId],
  );

  // Strictly separated financial summaries
  const custFin = useMemo(
    () =>
      record.role === 'customer'
        ? calculateCustomerFinancials(record, customerLedger)
        : null,
    [record, customerLedger],
  );
  const vendFin = useMemo(
    () =>
      record.role === 'vendor' ? calculateVendorFinancials(record, vendorLedger) : null,
    [record, vendorLedger],
  );

  const ownCustLedger = useMemo(
    () => customerLedger.filter((e) => e.customerId === record.id),
    [customerLedger, record.id],
  );
  const ownVendLedger = useMemo(
    () => vendorLedger.filter((e) => e.vendorId === record.id),
    [vendorLedger, record.id],
  );
  const ownEstimates = useMemo(
    () => customerEstimates.filter((e) => e.customerId === record.id),
    [customerEstimates, record.id],
  );
  const ownPurchaseBills = useMemo(
    () => purchaseBills.filter((b) => b.vendorId === record.id),
    [purchaseBills, record.id],
  );
  const ownAudits = useMemo(
    () => auditLogs.filter((a) => a.entityType === role && a.entityId === record.id),
    [auditLogs, role, record.id],
  );

  const searchableOpposites = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    const myPhone = normalizeDigits(record.phone);
    const myGstin = (record.gstin || '').trim().toUpperCase();

    return oppositeRecords
      .filter((r) => {
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          r.phone.includes(q) ||
          (r.gstin || '').toLowerCase().includes(q)
        );
      })
      .map((r) => {
        const phoneMatch = myPhone.length >= 8 && normalizeDigits(r.phone) === myPhone;
        const gstinMatch =
          myGstin.length >= 10 && (r.gstin || '').trim().toUpperCase() === myGstin;
        return {
          record: r,
          suggested: phoneMatch || gstinMatch,
          reason:
            phoneMatch && gstinMatch
              ? 'Matching Mobile & GSTIN'
              : phoneMatch
                ? 'Matching Mobile Number'
                : gstinMatch
                  ? 'Matching GSTIN'
                  : '',
        };
      })
      .sort((a, b) => Number(b.suggested) - Number(a.suggested));
  }, [oppositeRecords, linkSearch, record.phone, record.gstin]);

  const handleConfirmLink = () => {
    if (!pendingLinkCandidate) return;
    if (isCustomer) {
      onLinkRecord(record.id, pendingLinkCandidate.id);
    } else {
      onLinkRecord(pendingLinkCandidate.id, record.id);
    }
    setPendingLinkCandidate(null);
    setLinkModalOpen(false);
  };

  const handleConfirmUnlink = () => {
    if (!linkedOpposite) return;
    if (isCustomer) {
      onUnlinkRecord(record.id, linkedOpposite.id);
    } else {
      onUnlinkRecord(linkedOpposite.id, record.id);
    }
    setUnlinkModalOpen(false);
  };

  const handleSubmitPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(paymentAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    onRecordPayment(amt, paymentMode, paymentNotes.trim() || `${paymentMode} settlement`);
    setPaymentAmount('');
    setPaymentNotes('');
    setPaymentModalOpen(false);
  };

  return (
    <div data-testid={`${role}-profile-view`} className="space-y-4">
      {/* Top Profile Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              data-testid="profile-back-btn"
              onClick={onBack}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                  {record.name}
                </h2>
                <span className="text-xs font-semibold text-slate-500">
                  · {roleLabel} Profile ({record.status === 'active' ? 'Active' : 'Inactive'})
                </span>
              </div>
              <div className="text-xs text-slate-600 font-mono mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>{record.phone || 'No mobile number'}</span>
                {record.gstin && <span>GSTIN: {record.gstin}</span>}
                {record.city && <span className="font-sans">{record.city}</span>}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {permissions.canViewFinancials && (
              <button
                type="button"
                data-testid="profile-record-payment-btn"
                onClick={() => setPaymentModalOpen(true)}
                className="h-9 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isCustomer ? 'Record Payment Received' : 'Record Payment Made'}</span>
              </button>
            )}

            {linkedOpposite ? (
              <button
                type="button"
                data-testid="profile-unlink-btn"
                disabled={!permissions.canLinkUnlink}
                onClick={() => setUnlinkModalOpen(true)}
                className="h-9 px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-45 text-red-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Unlink {oppositeLabel}</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="profile-link-btn"
                disabled={!permissions.canLinkUnlink}
                onClick={() => {
                  setLinkSearch('');
                  setPendingLinkCandidate(null);
                  setLinkModalOpen(true);
                }}
                className="h-9 px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-45 text-blue-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Link as {oppositeLabel}</span>
              </button>
            )}

            <button
              type="button"
              disabled={!permissions.canEdit}
              onClick={onEdit}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit</span>
            </button>

            <button
              type="button"
              disabled={!permissions.canDeactivate}
              onClick={onToggleActive}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-600 text-xs font-medium cursor-pointer"
            >
              {record.status === 'active' ? 'Deactivate' : 'Reactivate'}
            </button>
          </div>
        </div>

        {/* Linked Status Banner (Clearly States Separate Ledgers) */}
        {linkedOpposite && (
          <div
            data-testid="linked-party-banner"
            className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 text-blue-950">
              <Link2 className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              <span>
                Linked with {oppositeLabel}:{' '}
                <strong>{linkedOpposite.name}</strong> — financial ledgers and balances remain
                strictly separate.
              </span>
            </div>
            <button
              type="button"
              data-testid="jump-linked-profile-btn"
              onClick={() => onOpenOppositeProfile(oppositeRole, linkedOpposite.id)}
              className="text-blue-800 hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Open {oppositeLabel} Profile</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Role-Specific Financial Summary KPIs (Strict Ledger Separation) */}
      {permissions.canViewFinancials ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-500">
              {isCustomer ? 'Total Sales (Customer Ledger)' : 'Total Purchases (Vendor Ledger)'}
            </div>
            <div className="font-mono tabular-nums text-xl font-extrabold text-slate-900 mt-1">
              {formatCurrency(isCustomer ? custFin!.totalSales : vendFin!.totalPurchases)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-500">
              {isCustomer ? 'Total Received' : 'Total Paid'}
            </div>
            <div className="font-mono tabular-nums text-xl font-extrabold text-emerald-700 mt-1">
              {formatCurrency(isCustomer ? custFin!.totalReceived : vendFin!.totalPaid)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-500">
              {isCustomer ? 'Outstanding Balance' : 'Outstanding Payable'}
            </div>
            <div
              data-testid="profile-outstanding-amount"
              className="font-mono tabular-nums text-xl font-extrabold text-amber-700 mt-1"
            >
              {formatCurrency(
                isCustomer ? custFin!.outstandingBalance : vendFin!.outstandingPayable,
              )}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-500">Last Purchase</div>
            <div className="font-mono text-sm font-bold text-slate-800 mt-2">
              {(isCustomer ? custFin!.lastPurchaseDate : vendFin!.lastPurchaseDate) || 'None yet'}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-center gap-2 text-xs text-slate-600">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          <span>
            Financial balances and ledgers are hidden for the current role ({permissions.label}).
          </span>
        </div>
      )}

      {/* 7-Tab Profile Bar */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/70 overflow-x-auto">
          <nav className="flex items-center gap-1 min-w-max" aria-label={`${roleLabel} profile tabs`}>
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`profile-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="p-4">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2.5">
                <h3 className="font-bold text-slate-900">Contact &amp; Business Details</h3>
                <dl className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-3.5">
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Business Name</dt>
                    <dd className="font-medium text-slate-900 text-right">
                      {record.businessName || '—'}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Contact Person</dt>
                    <dd className="font-medium text-slate-900 text-right">
                      {record.contactPerson || '—'}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Mobile / Alternate</dt>
                    <dd className="font-mono text-slate-900 text-right">
                      {record.phone || '—'}
                      {record.alternatePhone ? ` · ${record.alternatePhone}` : ''}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Email</dt>
                    <dd className="text-slate-900 text-right">{record.email || '—'}</dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">GSTIN</dt>
                    <dd className="font-mono text-slate-900 text-right">{record.gstin || '—'}</dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Address</dt>
                    <dd className="text-slate-900 text-right">
                      {[record.address, record.city, record.state, record.pinCode]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-2.5">
                <h3 className="font-bold text-slate-900">
                  {isCustomer ? 'Customer Preferences & Credit' : 'Vendor Terms & Bank Details'}
                </h3>
                <dl className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-3.5">
                  {record.role === 'customer' ? (
                    <>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Customer Type</dt>
                        <dd className="font-semibold text-slate-900">{record.customerType}</dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Credit Limit</dt>
                        <dd className="font-mono font-semibold text-slate-900">
                          {formatCurrency(record.creditLimit)}
                        </dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Preferred Language</dt>
                        <dd className="text-slate-900">{record.preferredLanguage}</dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">WhatsApp Preference</dt>
                        <dd className="text-slate-900">
                          {record.whatsappOptIn ? 'Opted In' : 'Disabled'}
                        </dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Delivery Address</dt>
                        <dd className="text-slate-900 text-right">
                          {record.deliveryAddress || 'Same as billing'}
                        </dd>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Vendor Type</dt>
                        <dd className="font-semibold text-slate-900">{record.vendorType}</dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Credit Period</dt>
                        <dd className="font-mono text-slate-900">{record.creditPeriodDays} Days</dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Bank / IFSC</dt>
                        <dd className="font-mono text-slate-900 text-right">
                          {permissions.canEditBankDetails
                            ? record.bankName
                              ? `${record.bankName} · ${record.ifsc || ''}`
                              : 'Not provided'
                            : 'Restricted'}
                        </dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Account / UPI</dt>
                        <dd className="font-mono text-slate-900 text-right">
                          {permissions.canEditBankDetails
                            ? record.accountNumber || record.upiId || 'Not provided'
                            : 'Restricted'}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
              </div>
            </div>
          )}

          {/* TAB 2: SALES HISTORY / PURCHASE HISTORY */}
          {activeTab === 'history' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-[11px] text-slate-600">
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-2">Reference</th>
                    <th className="py-2 px-2">Notes</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(isCustomer
                    ? ownCustLedger.filter((e) => e.type === 'Sales Invoice')
                    : ownVendLedger.filter((e) => e.type === 'Purchase Bill')
                  ).map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 px-3 font-mono text-slate-600">{row.date}</td>
                      <td className="py-2 px-2 font-mono font-semibold text-slate-900">
                        {row.reference}
                      </td>
                      <td className="py-2 px-2 text-slate-600">{row.notes}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                        {formatCurrency(isCustomer ? row.debit : row.credit)}
                      </td>
                    </tr>
                  ))}
                  {(isCustomer
                    ? ownCustLedger.filter((e) => e.type === 'Sales Invoice').length === 0
                    : ownVendLedger.filter((e) => e.type === 'Purchase Bill').length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        No confirmed {isCustomer ? 'sales invoices' : 'purchase bills'} yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 3: CUSTOMER LEDGER / VENDOR LEDGER (STRICTLY SEPARATED) */}
          {activeTab === 'ledger' && (
            <div data-testid={`${role}-ledger-table`} className="space-y-2">
              <div className="text-[11px] text-slate-500">
                Showing entries exclusively from <strong>{roleLabel} Ledger</strong> (Opening
                Balance: <span className="font-mono">{formatCurrency(record.openingBalance)}</span>
                ).
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-left text-[11px] text-slate-600">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-2">Reference</th>
                      <th className="py-2 px-2">Type</th>
                      <th className="py-2 px-2">Notes</th>
                      <th className="py-2 px-2 text-right">Debit</th>
                      <th className="py-2 px-3 text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(isCustomer ? ownCustLedger : ownVendLedger).map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2 px-3 font-mono text-slate-600">{entry.date}</td>
                        <td className="py-2 px-2 font-mono font-semibold text-slate-900">
                          {entry.reference}
                        </td>
                        <td className="py-2 px-2 font-medium text-slate-700">{entry.type}</td>
                        <td className="py-2 px-2 text-slate-600">{entry.notes}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-900">
                          {entry.debit > 0 ? formatCurrency(entry.debit) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                          {entry.credit > 0 ? formatCurrency(entry.credit) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: OUTSTANDING / OUTSTANDING PAYABLE */}
          {activeTab === 'outstanding' && (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-amber-950">
                    {isCustomer ? 'Customer Outstanding Receivable' : 'Vendor Outstanding Payable'}
                  </div>
                  <p className="text-amber-800 mt-0.5">
                    Calculated strictly from {roleLabel} opening balance and confirmed {roleLabel}{' '}
                    transactions. Never combined with opposite-role balances.
                  </p>
                </div>
                <div className="font-mono text-xl font-extrabold text-amber-900">
                  {formatCurrency(
                    isCustomer ? custFin!.outstandingBalance : vendFin!.outstandingPayable,
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: PAYMENTS RECEIVED / PAYMENTS MADE */}
          {activeTab === 'payments' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-[11px] text-slate-600">
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-2">Receipt / Voucher</th>
                    <th className="py-2 px-2">Mode</th>
                    <th className="py-2 px-2">Notes</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(isCustomer
                    ? ownCustLedger.filter((e) => e.type === 'Payment Received')
                    : ownVendLedger.filter((e) => e.type === 'Payment Made')
                  ).map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 px-3 font-mono text-slate-600">{row.date}</td>
                      <td className="py-2 px-2 font-mono font-semibold text-slate-900">
                        {row.reference}
                      </td>
                      <td className="py-2 px-2 text-slate-700">{row.paymentMode || 'Cash'}</td>
                      <td className="py-2 px-2 text-slate-600">{row.notes}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {formatCurrency(isCustomer ? row.credit : row.debit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 6: ESTIMATES / PURCHASE BILLS */}
          {activeTab === 'docs' && (
            <div className="overflow-x-auto">
              {isCustomer ? (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-left text-[11px] text-slate-600">
                      <th className="py-2 px-3">Estimate #</th>
                      <th className="py-2 px-2">Date</th>
                      <th className="py-2 px-2">Items</th>
                      <th className="py-2 px-2">Status</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ownEstimates.map((est) => (
                      <tr key={est.id}>
                        <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                          {est.estimateNumber}
                        </td>
                        <td className="py-2 px-2 font-mono text-slate-600">{est.date}</td>
                        <td className="py-2 px-2 font-mono">{est.itemCount}</td>
                        <td className="py-2 px-2 font-semibold text-blue-700">{est.status}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          {formatCurrency(est.amount)}
                        </td>
                      </tr>
                    ))}
                    {ownEstimates.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          No estimates or quotations for this customer.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-left text-[11px] text-slate-600">
                      <th className="py-2 px-3">Invoice #</th>
                      <th className="py-2 px-2">Date</th>
                      <th className="py-2 px-2">Source</th>
                      <th className="py-2 px-2 text-right">GST</th>
                      <th className="py-2 px-3 text-right">Grand Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ownPurchaseBills.map((pb) => (
                      <tr key={pb.id}>
                        <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                          {pb.invoiceNumber}
                        </td>
                        <td className="py-2 px-2 font-mono text-slate-600">{pb.invoiceDate}</td>
                        <td className="py-2 px-2 text-slate-700">{pb.source}</td>
                        <td className="py-2 px-2 text-right font-mono text-slate-600">
                          {formatCurrency(pb.gstTotal)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          {formatCurrency(pb.grandTotal)}
                        </td>
                      </tr>
                    ))}
                    {ownPurchaseBills.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          No confirmed purchase bills yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* TAB 7: NOTES & AUDIT HISTORY */}
          {activeTab === 'notes' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2">
                <h3 className="font-bold text-slate-900">Internal Notes</h3>
                <textarea
                  rows={4}
                  disabled={!permissions.canEdit}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs disabled:bg-slate-50"
                />
                {permissions.canEdit && (
                  <button
                    type="button"
                    onClick={() => onUpdateNotes(noteDraft)}
                    className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save Notes
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="font-bold text-slate-900">Audit History (Financial Records Never Deleted)</h3>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {ownAudits.length === 0 ? (
                    <div className="p-4 text-slate-500">
                      Created by {record.createdBy} on {record.createdAt}.
                    </div>
                  ) : (
                    ownAudits.map((a) => (
                      <div key={a.id} className="p-3 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{a.action}</span>
                          <span className="font-mono text-[10.5px] text-slate-500">
                            {a.timestamp}
                          </span>
                        </div>
                        <div className="text-slate-600">{a.summary}</div>
                        <div className="text-[10.5px] text-slate-400">
                          By {a.actor} ({a.actorRole})
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* LINK CUSTOMER <-> VENDOR MODAL */}
      {linkModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="link-modal-title"
          data-testid="link-party-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 id="link-modal-title" className="text-sm font-bold text-slate-900">
                  Link {roleLabel} with {oppositeLabel}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Optional link only — never merges records, balances, or financial ledgers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                aria-label="Close link dialog"
                className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              {!pendingLinkCandidate ? (
                <>
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      data-testid="link-search-input"
                      value={linkSearch}
                      onChange={(e) => setLinkSearch(e.target.value)}
                      placeholder={`Search existing ${oppositeLabel.toLowerCase()} by name, mobile, or GSTIN...`}
                      className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>

                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                    {searchableOpposites.map(({ record: cand, suggested, reason }) => (
                      <div
                        key={cand.id}
                        className="p-3 flex items-center justify-between gap-2 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                            <span className="truncate">{cand.name}</span>
                            {suggested && (
                              <span className="text-[10px] font-bold text-blue-700 shrink-0">
                                · Suggested ({reason})
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {cand.phone || 'No mobile'} {cand.gstin ? `· ${cand.gstin}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid={`select-link-candidate-${cand.id}`}
                          onClick={() => setPendingLinkCandidate(cand)}
                          className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold shrink-0 cursor-pointer"
                        >
                          Select
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div
                  data-testid="link-confirmation-step"
                  className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2.5"
                >
                  <div className="font-bold text-blue-950">Confirm Optional Record Link</div>
                  <p className="text-blue-900 leading-relaxed">
                    Link {roleLabel} <strong>{record.name}</strong> with {oppositeLabel}{' '}
                    <strong>{pendingLinkCandidate.name}</strong>?
                  </p>
                  <ul className="list-disc pl-5 text-[11px] text-blue-900 space-y-1">
                    <li>Customer Ledger and Vendor Ledger will remain completely separate.</li>
                    <li>Outstanding receivable and payable balances will NOT be combined.</li>
                    <li>You can unlink anytime without deleting records or financial history.</li>
                  </ul>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setPendingLinkCandidate(null)}
                      className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      data-testid="confirm-link-btn"
                      onClick={handleConfirmLink}
                      className="h-8 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer"
                    >
                      Confirm Link
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* UNLINK CONFIRMATION MODAL */}
      {unlinkModalOpen && linkedOpposite && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="unlink-confirm-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm shadow-xl p-5 space-y-4 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">Unlink Records?</h2>
                <p className="text-slate-600 mt-1 leading-relaxed">
                  Unlink <strong>{record.name}</strong> from <strong>{linkedOpposite.name}</strong>?
                  Neither record nor any financial transaction will be deleted, and this action will
                  be logged in Audit History.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnlinkModalOpen(false)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-unlink-btn"
                onClick={handleConfirmUnlink}
                className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
              >
                Confirm Unlink
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECORD PAYMENT MODAL */}
      {paymentModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3"
        >
          <form
            onSubmit={handleSubmitPayment}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm shadow-xl overflow-hidden text-xs"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {isCustomer ? 'Record Payment Received' : 'Record Payment Made'}
              </h2>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                aria-label="Close payment modal"
                className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Amount (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Mode</label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Card">Card</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Reference number or remark"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
              >
                Post to {roleLabel} Ledger
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
