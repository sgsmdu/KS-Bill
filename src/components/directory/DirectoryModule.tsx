import React, { useEffect, useMemo, useState } from 'react';
import {
  Edit3,
  Eye,
  Link2,
  Plus,
  Search,
  SlidersHorizontal,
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
} from '../../utils/directoryLogic';
import { PartyFormModal } from './PartyFormModal';
import { PartyProfileView } from './PartyProfileView';

interface DirectoryModuleProps {
  role: PartyRole;
  customers: CustomerRecord[];
  vendors: VendorRecord[];
  customerLedger: CustomerLedgerEntry[];
  customerEstimates: CustomerEstimate[];
  vendorLedger: VendorLedgerEntry[];
  purchaseBills: PurchaseBillRecord[];
  auditLogs: AuditLogEntry[];
  permissions: RolePermissions;
  actorName: string;
  initialSelectedId?: string | null;
  onClearInitialSelected?: () => void;
  onSaveCustomer: (record: CustomerRecord, isEdit: boolean) => void;
  onSaveVendor: (record: VendorRecord, isEdit: boolean) => void;
  onTogglePartyStatus: (role: PartyRole, id: string) => void;
  onLinkCustomerVendor: (customerId: string, vendorId: string) => void;
  onUnlinkCustomerVendor: (customerId: string, vendorId: string) => void;
  onOpenOppositeProfile: (oppositeRole: PartyRole, id: string) => void;
  onRecordPayment: (role: PartyRole, id: string, amount: number, mode: string, notes: string) => void;
  onUpdateNotes: (role: PartyRole, id: string, notes: string) => void;
}

export const DirectoryModule: React.FC<DirectoryModuleProps> = ({
  role,
  customers,
  vendors,
  customerLedger,
  customerEstimates,
  vendorLedger,
  purchaseBills,
  auditLogs,
  permissions,
  actorName,
  initialSelectedId,
  onClearInitialSelected,
  onSaveCustomer,
  onSaveVendor,
  onTogglePartyStatus,
  onLinkCustomerVendor,
  onUnlinkCustomerVendor,
  onOpenOppositeProfile,
  onRecordPayment,
  onUpdateNotes,
}) => {
  const isCustomer = role === 'customer';
  const roleLabel = isCustomer ? 'Customer' : 'Vendor';
  const pluralLabel = isCustomer ? 'Customers' : 'Vendors';

  const records = isCustomer ? customers : vendors;
  const oppositeRecords = isCustomer ? vendors : customers;

  const [nameQuery, setNameQuery] = useState('');
  const [phoneQuery, setPhoneQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId || null);
  const [formOpen, setFormOpen] = useState(false);
  const [formAdvanced, setFormAdvanced] = useState(false);
  const [editingRecord, setEditingRecord] = useState<CustomerRecord | VendorRecord | null>(null);

  useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      onClearInitialSelected?.();
    }
  }, [initialSelectedId, onClearInitialSelected]);

  // Reset search filters only when role switches without an explicit target profile
  useEffect(() => {
    setNameQuery('');
    setPhoneQuery('');
  }, [role]);

  const financialsById = useMemo(() => {
    const map = new Map<string, number>();
    if (isCustomer) {
      for (const c of customers) {
        map.set(c.id, calculateCustomerFinancials(c, customerLedger).outstandingBalance);
      }
    } else {
      for (const v of vendors) {
        map.set(v.id, calculateVendorFinancials(v, vendorLedger).outstandingPayable);
      }
    }
    return map;
  }, [isCustomer, customers, vendors, customerLedger, vendorLedger]);

  const stats = useMemo(() => {
    const active = records.filter((r) => r.status === 'active').length;
    const withOutstanding = records.filter((r) => (financialsById.get(r.id) ?? 0) > 0).length;
    return { total: records.length, active, withOutstanding };
  }, [records, financialsById]);

  const filtered = useMemo(() => {
    const nq = nameQuery.trim().toLowerCase();
    const pq = phoneQuery.replace(/[^\d]/g, '');
    return records.filter((r) => {
      if (nq && !r.name.toLowerCase().includes(nq) && !(r.businessName || '').toLowerCase().includes(nq)) {
        return false;
      }
      if (pq && !r.phone.replace(/[^\d]/g, '').includes(pq)) {
        return false;
      }
      return true;
    });
  }, [records, nameQuery, phoneQuery]);

  const selectedRecord = useMemo(
    () => (selectedId ? records.find((r) => r.id === selectedId) ?? null : null),
    [records, selectedId],
  );

  if (selectedRecord) {
    return (
      <>
        <PartyProfileView
          role={role}
          record={selectedRecord}
          oppositeRecords={oppositeRecords}
          customerLedger={customerLedger}
          customerEstimates={customerEstimates}
          vendorLedger={vendorLedger}
          purchaseBills={purchaseBills}
          auditLogs={auditLogs}
          permissions={permissions}
          onBack={() => setSelectedId(null)}
          onEdit={() => {
            setEditingRecord(selectedRecord);
            setFormAdvanced(true);
            setFormOpen(true);
          }}
          onToggleActive={() => onTogglePartyStatus(role, selectedRecord.id)}
          onLinkRecord={onLinkCustomerVendor}
          onUnlinkRecord={onUnlinkCustomerVendor}
          onOpenOppositeProfile={onOpenOppositeProfile}
          onRecordPayment={(amount, mode, notes) =>
            onRecordPayment(role, selectedRecord.id, amount, mode, notes)
          }
          onUpdateNotes={(notes) => onUpdateNotes(role, selectedRecord.id, notes)}
        />
        <PartyFormModal
          isOpen={formOpen}
          role={role}
          sameRoleRecords={records}
          oppositeRoleRecords={oppositeRecords}
          editingRecord={editingRecord}
          defaultAdvancedOpen={formAdvanced}
          permissions={permissions}
          actorName={actorName}
          onSaveCustomer={onSaveCustomer}
          onSaveVendor={onSaveVendor}
          onOpenExistingRecord={(id) => setSelectedId(id)}
          onClose={() => {
            setFormOpen(false);
            setEditingRecord(null);
          }}
        />
      </>
    );
  }

  return (
    <div data-testid={`${role}-directory-module`} className="space-y-4">
      {/* KPI Row — Consistent Layout for Both Customer Directory and Vendor Directory */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 font-medium">Total {pluralLabel}</div>
          <div
            data-testid={`kpi-total-${role}s`}
            className="font-mono tabular-nums text-2xl font-extrabold text-slate-900 mt-1"
          >
            {stats.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 font-medium">Active {pluralLabel}</div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-emerald-700 mt-1">
            {stats.active}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 font-medium">
            {isCustomer ? 'Customers with Outstanding' : 'Vendors with Outstanding Payable'}
          </div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-amber-700 mt-1">
            {stats.withOutstanding}
          </div>
        </div>
      </div>

      {/* Search & Add Bar (Identical Structure for Both Roles) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[160px]">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid={`${role}-search-name`}
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
              placeholder={`Search ${roleLabel.toLowerCase()} by name...`}
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="relative flex-1 min-w-[150px] max-w-[220px]">
            <input
              type="tel"
              data-testid={`${role}-search-phone`}
              value={phoneQuery}
              onChange={(e) => setPhoneQuery(e.target.value)}
              placeholder="Search by mobile..."
              className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid={`btn-add-${role}`}
            disabled={!permissions.canAdd}
            onClick={() => {
              setEditingRecord(null);
              setFormAdvanced(false);
              setFormOpen(true);
            }}
            className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add {roleLabel}</span>
          </button>
          <button
            type="button"
            data-testid={`btn-add-${role}-advanced`}
            disabled={!permissions.canAdd}
            onClick={() => {
              setEditingRecord(null);
              setFormAdvanced(true);
              setFormOpen(true);
            }}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Advanced Entry</span>
          </button>
        </div>
      </div>

      {/* Recent Customers / Vendors Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5">
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-xs font-bold text-slate-800">Recent {pluralLabel}</h2>
          <span className="text-[11px] text-slate-500">
            Separate directory &amp; financial ledger from {isCustomer ? 'Vendors' : 'Customers'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {records.slice(0, 4).map((r) => {
            const bal = financialsById.get(r.id) ?? 0;
            const isLinked =
              r.role === 'customer' ? Boolean(r.linkedVendorId) : Boolean(r.linkedCustomerId);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 hover:bg-blue-50/50 hover:border-blue-300 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-slate-900 truncate">{r.name}</span>
                  {isLinked && (
                    <Link2 className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-label="Linked" />
                  )}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  {r.phone || 'No mobile'}
                </div>
                {permissions.canViewFinancials && (
                  <div
                    className={`text-[11px] font-mono font-semibold mt-1 ${
                      bal > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {bal > 0
                      ? `${isCustomer ? 'Due' : 'Payable'}: ${formatCurrency(bal)}`
                      : 'Settled'}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 text-left">
                <th className="py-2.5 px-3">{roleLabel} Name</th>
                <th className="py-2.5 px-2">Mobile Number</th>
                <th className="py-2.5 px-2">GSTIN / Type</th>
                <th className="py-2.5 px-2">Link Status</th>
                {permissions.canViewFinancials && (
                  <th className="py-2.5 px-2 text-right">
                    {isCustomer ? 'Outstanding' : 'Payable'}
                  </th>
                )}
                <th className="py-2.5 px-2">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((r) => {
                const bal = financialsById.get(r.id) ?? 0;
                const isLinked =
                  r.role === 'customer' ? Boolean(r.linkedVendorId) : Boolean(r.linkedCustomerId);
                return (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        data-testid={`open-${role}-profile-${r.id}`}
                        onClick={() => setSelectedId(r.id)}
                        className="font-bold text-slate-900 hover:text-blue-700 text-left cursor-pointer"
                      >
                        {r.name}
                      </button>
                      <div className="text-[11px] text-slate-500">{r.city || '—'}</div>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-slate-700 whitespace-nowrap">
                      {r.phone || '—'}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <div className="font-medium text-slate-800">
                        {r.role === 'customer' ? r.customerType : r.vendorType}
                      </div>
                      <div className="font-mono text-[10.5px] text-slate-500">
                        {r.gstin || 'No GSTIN'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      {isLinked ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                          <Link2 className="w-3 h-3" aria-hidden="true" />
                          <span>Linked to {isCustomer ? 'Vendor' : 'Customer'}</span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">Not linked</span>
                      )}
                    </td>
                    {permissions.canViewFinancials && (
                      <td
                        className={`py-2.5 px-2 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          bal > 0 ? 'text-amber-700' : 'text-slate-700'
                        }`}
                      >
                        {formatCurrency(bal)}
                      </td>
                    )}
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-semibold ${
                          r.status === 'active' ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {r.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedId(r.id)}
                          className="h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-200 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" aria-hidden="true" />
                          <span>Profile</span>
                        </button>
                        <button
                          type="button"
                          disabled={!permissions.canEdit}
                          onClick={() => {
                            setEditingRecord(r);
                            setFormAdvanced(true);
                            setFormOpen(true);
                          }}
                          className="h-7 px-2 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No {pluralLabel.toLowerCase()} match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Unified Simple + Advanced Entry Modal */}
      <PartyFormModal
        isOpen={formOpen}
        role={role}
        sameRoleRecords={records}
        oppositeRoleRecords={oppositeRecords}
        editingRecord={editingRecord}
        defaultAdvancedOpen={formAdvanced}
        permissions={permissions}
        actorName={actorName}
        onSaveCustomer={onSaveCustomer}
        onSaveVendor={onSaveVendor}
        onOpenExistingRecord={(id) => setSelectedId(id)}
        onClose={() => {
          setFormOpen(false);
          setEditingRecord(null);
        }}
      />
    </div>
  );
};
