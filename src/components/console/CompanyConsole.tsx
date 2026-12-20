import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  LayoutDashboard,
  LogOut,
  PackageCheck,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';
import { ADDONS_CATALOG } from '../../data/platformSeed';
import { AdminSettingsStore } from '../../types/adminSettings';
import {
  FailureScenarioId,
  HybridOperatingCondition,
  HybridState,
  SyncConflictRecord,
} from '../../types/hybrid';
import {
  AuthSession,
  DerivedLicenceStatus,
  PlatformState,
  SaleRecord,
  StoreRecord,
} from '../../types/platform';
import {
  computeConsoleDashboardMetrics,
  getRenewalDueStores,
  recordRenewalPayment,
} from '../../utils/consoleLogic';
import {
  computeDaysLeft,
  deriveLicenceStatus,
  normalizeEmail,
} from '../../utils/licenceLogic';
import { buildBusinessConfigsForStore } from '../../services/platformStore';
import { PrototypeLoginSwitcher } from '../auth/LoginScreen';
import { NewShopWizardModal } from './NewShopWizardModal';
import { OwnerGroupsTab } from './OwnerGroupsTab';
import { StoreDetailView } from './StoreDetailView';

interface CompanyConsoleProps {
  session: AuthSession;
  platformState: PlatformState;
  adminSettings: AdminSettingsStore;
  hybridState: HybridState;
  onSetHybridCondition: (condition: HybridOperatingCondition, reason?: string) => void;
  onRunHybridSync: () => void;
  onToggleDeviceAuth: (deviceId: string) => void;
  onResolveConflict: (
    conflictId: string,
    resolution: SyncConflictRecord['status'],
    note: string,
  ) => void;
  onRunFailureScenario: (scenarioId: FailureScenarioId) => void;
  onResetHybridDemo: () => void;
  onUpdatePlatformState: (next: PlatformState) => void;
  onUpdateAdminSettings: (next: AdminSettingsStore) => void;
  onSwitchToBilling: () => void;
  onPrototypeLogin: (email: string, displayName?: string) => void;
  onSignOut: () => void;
}

type ConsoleTab = 'dashboard' | 'customers' | 'owner_groups' | 'sales' | 'addons';

export const CompanyConsole: React.FC<CompanyConsoleProps> = ({
  session,
  platformState,
  adminSettings,
  hybridState,
  onSetHybridCondition,
  onRunHybridSync,
  onToggleDeviceAuth,
  onResolveConflict,
  onRunFailureScenario,
  onResetHybridDemo,
  onUpdatePlatformState,
  onUpdateAdminSettings,
  onSwitchToBilling,
  onPrototypeLogin,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState<ConsoleTab>('dashboard');
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | DerivedLicenceStatus>('All');
  const [notice, setNotice] = useState<string | null>(null);

  // Super Admin linked emails (1 or 2)
  const [superEmail1, setSuperEmail1] = useState(platformState.superAdminEmails[0] ?? '');
  const [superEmail2, setSuperEmail2] = useState(platformState.superAdminEmails[1] ?? '');

  // Quick renewal modal state
  const [renewTargetStoreId, setRenewTargetStoreId] = useState<string | null>(null);
  const [renewAmount, setRenewAmount] = useState('3000');
  const [renewPayMode, setRenewPayMode] = useState<SaleRecord['paymentMode']>('UPI');
  const [renewRef, setRenewRef] = useState('');
  const [renewPendingSaleId, setRenewPendingSaleId] = useState<string | undefined>(undefined);

  const metrics = useMemo(
    () => computeConsoleDashboardMetrics(platformState),
    [platformState],
  );
  const renewalDueRows = useMemo(
    () => getRenewalDueStores(platformState.stores),
    [platformState.stores],
  );

  const customerStores = useMemo(
    () => platformState.stores.filter((s) => !s.isInternalCompanyStore),
    [platformState.stores],
  );
  const internalStore = useMemo(
    () => platformState.stores.find((s) => s.isInternalCompanyStore),
    [platformState.stores],
  );

  const filteredStores = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customerStores.filter((store) => {
      const status = deriveLicenceStatus(store.licence);
      if (statusFilter !== 'All' && status !== statusFilter) return false;
      if (!q) return true;
      return (
        store.companyName.toLowerCase().includes(q) ||
        store.ownerEmail.toLowerCase().includes(q) ||
        store.fieldPack.toLowerCase().includes(q) ||
        store.businessUnits.some((b) => b.name.toLowerCase().includes(q))
      );
    });
  }, [customerStores, searchQuery, statusFilter]);

  const selectedStore = useMemo(
    () => platformState.stores.find((s) => s.id === selectedStoreId) ?? null,
    [platformState.stores, selectedStoreId],
  );

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 3500);
  };

  const handleSaveSuperAdminEmails = (e: React.FormEvent) => {
    e.preventDefault();
    const list = [normalizeEmail(superEmail1), normalizeEmail(superEmail2)].filter(
      (x) => x && x.includes('@'),
    );
    const dedup = Array.from(new Set(list)).slice(0, 2);
    if (dedup.length === 0) {
      flash('At least 1 valid Super Admin Gmail ID is required.');
      return;
    }
    onUpdatePlatformState({ ...platformState, superAdminEmails: dedup });
    flash(`Updated linked Super Admin Gmail IDs (${dedup.join(', ')}).`);
  };

  const openRenewModal = (store: StoreRecord, pendingSaleId?: string, presetAmount?: number) => {
    setRenewTargetStoreId(store.id);
    setRenewAmount(String(presetAmount ?? (store.licence.amountInr > 0 ? store.licence.amountInr : 3000)));
    setRenewPayMode('UPI');
    setRenewRef('');
    setRenewPendingSaleId(pendingSaleId);
  };

  const handleConfirmRenewal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTargetStoreId) return;
    const raw = renewAmount.trim();
    const amt = raw === '' ? 0 : parseFloat(raw);
    if (!Number.isFinite(amt) || amt < 0) {
      flash('Enter a valid non-negative renewal amount (0 or more INR).');
      return;
    }
    const next = recordRenewalPayment(platformState, {
      storeId: renewTargetStoreId,
      amountInr: Math.round(amt),
      paymentMode: renewPayMode,
      reference: renewRef,
      changedBy: session.email,
      pendingSaleId: renewPendingSaleId,
    });
    onUpdatePlatformState(next);
    setRenewTargetStoreId(null);
    flash('Recorded payment and extended store licence.');
  };

  return (
    <div data-testid="company-console-shell" className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      {/* Separate Company Console Header */}
      <header className="sticky top-0 z-30 bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-[1600px] mx-auto px-2.5 sm:px-5 min-h-14 py-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-extrabold text-xs shrink-0">
              KS
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs sm:text-sm font-extrabold tracking-tight truncate">
                KS Billing · Company Console
              </div>
              <div className="text-[10.5px] sm:text-[11px] text-slate-300 font-mono truncate">
                Super Admin: {session.email}
              </div>
            </div>
          </div>

          {/* Super Admin Console | Billing Top-Bar Toggle */}
          <div
            data-testid="super-admin-mode-toggle"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-800 border border-slate-700 shrink-0"
          >
            <button
              type="button"
              data-testid="toggle-console-active"
              aria-pressed={true}
              className="h-7 px-2 sm:px-3 rounded-md bg-blue-600 text-white text-[11px] sm:text-xs font-bold cursor-default whitespace-nowrap"
            >
              Console
            </button>
            <button
              type="button"
              data-testid="toggle-billing-btn"
              aria-pressed={false}
              onClick={onSwitchToBilling}
              className="h-7 px-2 sm:px-3 rounded-md text-slate-300 hover:text-white text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Billing
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap justify-end">
            {session.authSource === 'test_email' && (
              <span
                data-testid="test-session-badge"
                className="inline-flex items-center h-6 px-2 rounded-md bg-amber-400 text-slate-950 text-[10px] font-extrabold tracking-wide uppercase whitespace-nowrap"
              >
                TEST SESSION
              </span>
            )}
            <div className="hidden md:block">
              <PrototypeLoginSwitcher
                currentEmail={session.email}
                onSelectEmail={onPrototypeLogin}
                compact
              />
            </div>
            <button
              type="button"
              data-testid="console-new-shop-btn"
              onClick={() => setWizardOpen(true)}
              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New Shop</span>
            </button>
            <button
              type="button"
              data-testid="console-signout-btn"
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="shrink-0 h-8 px-2 sm:px-2.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>

        {/* Console Navigation */}
        <div className="bg-slate-950/60 border-t border-slate-800">
          <div className="max-w-[1600px] mx-auto px-3 sm:px-5 py-1.5 flex items-center gap-1 overflow-x-auto">
            {(
              [
                { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
                { id: 'customers', label: `Customers (${customerStores.length})`, icon: Store },
                { id: 'owner_groups', label: `Owner Groups (${platformState.ownerGroups.length})`, icon: Users },
                { id: 'sales', label: 'Sales & Renewals', icon: CreditCard },
                { id: 'addons', label: 'Add-ons & Fields', icon: PackageCheck },
              ] as { id: ConsoleTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id && !selectedStore;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`console-nav-${t.id}`}
                  onClick={() => {
                    setSelectedStoreId(null);
                    setActiveTab(t.id);
                  }}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-5 py-4 space-y-4">
        {notice && (
          <div
            role="status"
            className="rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-medium flex items-center justify-between"
          >
            <span>{notice}</span>
          </div>
        )}

        {selectedStore ? (
          <StoreDetailView
            store={selectedStore}
            platformState={platformState}
            adminSettings={adminSettings}
            actorEmail={session.email}
            hybridState={hybridState}
            onSetHybridCondition={onSetHybridCondition}
            onRunHybridSync={onRunHybridSync}
            onToggleDeviceAuth={onToggleDeviceAuth}
            onResolveConflict={onResolveConflict}
            onRunFailureScenario={onRunFailureScenario}
            onResetHybridDemo={onResetHybridDemo}
            onUpdatePlatformState={onUpdatePlatformState}
            onUpdateAdminSettings={onUpdateAdminSettings}
            onBack={() => setSelectedStoreId(null)}
            onNotify={flash}
          />
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <div data-testid="console-dashboard-view" className="space-y-4">
                {/* KPI Cards */}
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                  <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">Active Licences</div>
                    <div className="mt-1 text-2xl font-extrabold text-emerald-700 font-mono">
                      {metrics.activeLicences}
                    </div>
                  </div>
                  <div className="bg-white border border-blue-200 rounded-xl p-3.5">
                    <div className="text-[11px] font-semibold text-blue-700">
                      Trials Ending in 7 Days
                    </div>
                    <div className="mt-1 text-2xl font-extrabold text-blue-900 font-mono">
                      {metrics.trialsEndingIn7Days}
                    </div>
                  </div>
                  <div className="bg-white border border-amber-200 rounded-xl p-3.5">
                    <div className="text-[11px] font-semibold text-amber-800">
                      Expiring in 30 Days
                    </div>
                    <div className="mt-1 text-2xl font-extrabold text-amber-900 font-mono">
                      {metrics.expiringIn30Days}
                    </div>
                  </div>
                  <div className="bg-white border border-rose-200 rounded-xl p-3.5">
                    <div className="text-[11px] font-semibold text-rose-700">Expired Stores</div>
                    <div className="mt-1 text-2xl font-extrabold text-rose-800 font-mono">
                      {metrics.expiredCount}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">
                      This-Month Sales (INR)
                    </div>
                    <div className="mt-1 text-2xl font-extrabold text-slate-900 font-mono">
                      ₹{metrics.thisMonthSalesInr.toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div className="bg-white border border-amber-200 rounded-xl p-3.5">
                    <div className="text-[11px] font-semibold text-amber-800">Pending Payments</div>
                    <div className="mt-1 text-xl font-extrabold text-amber-900 font-mono">
                      {metrics.pendingPaymentsCount} · ₹
                      {metrics.pendingPaymentsInr.toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>

                {/* Internal Company Billing + Linked Super Admin Emails */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <ReceiptText className="w-4 h-4 text-blue-700" />
                          <span>KS Billing Company · Own Billing Licence</span>
                        </h2>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Internal store ({internalStore?.companyName ?? 'KS Billing Company'}),
                          never expires, strictly isolated from customer stores.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onSwitchToBilling}
                        className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer shrink-0"
                      >
                        Open Internal Billing
                      </button>
                    </div>
                    {internalStore && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex items-center justify-between">
                        <span className="font-mono text-slate-700">
                          {internalStore.businessUnits[0]?.businessId}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                          Complimentary · No Expiry
                        </span>
                      </div>
                    )}
                  </section>

                  <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-700" />
                      <span>Super Admin Linked Gmail IDs (1 or 2)</span>
                    </h2>
                    <form onSubmit={handleSaveSuperAdminEmails} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="email"
                        value={superEmail1}
                        onChange={(e) => setSuperEmail1(e.target.value)}
                        placeholder="Primary Super Admin Gmail *"
                        className="sm:col-span-5 h-8 px-2.5 rounded-lg border border-slate-300"
                      />
                      <input
                        type="email"
                        value={superEmail2}
                        onChange={(e) => setSuperEmail2(e.target.value)}
                        placeholder="Secondary Super Admin Gmail (optional)"
                        className="sm:col-span-5 h-8 px-2.5 rounded-lg border border-slate-300"
                      />
                      <button
                        type="submit"
                        className="sm:col-span-2 h-8 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer"
                      >
                        Save
                      </button>
                    </form>
                  </section>
                </div>

                {/* Renewal-Due / Expiring Attention Table */}
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      <span>Trials Ending &amp; Renewals Due ({renewalDueRows.length})</span>
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {renewalDueRows.map((row) => (
                      <div
                        key={row.store.id}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{row.store.companyName}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {row.store.ownerEmail} · {row.store.licence.mode} · Exp:{' '}
                            {row.store.licence.endDate ?? 'None'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                              row.status === 'Expired'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {row.status} ({row.daysLeft ?? 0}d)
                          </span>
                          <button
                            type="button"
                            onClick={() => openRenewModal(row.store)}
                            className="h-7 px-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold cursor-pointer"
                          >
                            Renew
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedStoreId(row.store.id)}
                            className="h-7 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
                          >
                            Open
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'customers' && (
              <div data-testid="console-customers-view" className="space-y-3">
                <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      data-testid="console-customers-search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search company name, owner Gmail, field pack, or business name..."
                      className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      data-testid="console-customers-status-filter"
                      value={statusFilter}
                      onChange={(e) =>
                        setStatusFilter(e.target.value as 'All' | DerivedLicenceStatus)
                      }
                      className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="All">All Statuses</option>
                      <option value="Trial">Trial</option>
                      <option value="Active">Active</option>
                      <option value="Expiring">Expiring</option>
                      <option value="Expired">Expired</option>
                      <option value="Suspended">Suspended</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setWizardOpen(true)}
                      className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Shop Wizard</span>
                    </button>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                          <th className="py-2.5 px-4">Company Name</th>
                          <th className="py-2.5 px-3">Owner Gmail</th>
                          <th className="py-2.5 px-3">Field Pack</th>
                          <th className="py-2.5 px-3">Start</th>
                          <th className="py-2.5 px-3">Expiry</th>
                          <th className="py-2.5 px-3 text-right">DAYS LEFT</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3 text-right">Users</th>
                          <th className="py-2.5 px-4">Business Names</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredStores.map((store) => {
                          const status = deriveLicenceStatus(store.licence);
                          const daysLeft = computeDaysLeft(store.licence.endDate);
                          const activeUsers = store.users.filter((u) => u.active).length;
                          const seatCap = 2 + store.extraUserLimit;
                          return (
                            <tr
                              key={store.id}
                              data-testid={`console-store-row-${store.id}`}
                              onClick={() => setSelectedStoreId(store.id)}
                              className="hover:bg-blue-50/50 cursor-pointer"
                            >
                              <td className="py-3 px-4 font-bold text-slate-900">
                                {store.companyName}
                              </td>
                              <td className="py-3 px-3 font-mono text-slate-600">
                                {store.ownerEmail}
                              </td>
                              <td className="py-3 px-3 text-slate-700">{store.fieldPack}</td>
                              <td className="py-3 px-3 font-mono">{store.licence.startDate}</td>
                              <td className="py-3 px-3 font-mono">
                                {store.licence.noExpiry ? 'No Expiry' : store.licence.endDate ?? '—'}
                              </td>
                              <td className="py-3 px-3 text-right font-mono font-bold">
                                {store.licence.noExpiry ? '∞' : daysLeft ?? '—'}
                              </td>
                              <td className="py-3 px-3">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                    status === 'Expired' || status === 'Suspended'
                                      ? 'bg-rose-100 text-rose-800'
                                      : status === 'Expiring'
                                        ? 'bg-amber-100 text-amber-900'
                                        : status === 'Trial'
                                          ? 'bg-blue-100 text-blue-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {status}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-right font-mono">
                                {activeUsers} / {seatCap}
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex flex-wrap gap-1">
                                  {store.businessUnits.map((b) => (
                                    <span
                                      key={b.businessId}
                                      className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10.5px]"
                                    >
                                      {b.name} ({b.gstType === 'with_gst' ? 'GST' : 'Non-GST'})
                                    </span>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'sales' && (
              <div data-testid="console-sales-view" className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs">
                <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-sm text-slate-900">
                    Sales &amp; Payment Log ({platformState.sales.length})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                          <th className="py-2 px-4">Customer</th>
                          <th className="py-2 px-3">Plan</th>
                          <th className="py-2 px-3 text-right">Amount</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Mode</th>
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-4">Reference</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {platformState.sales.map((sale) => (
                          <tr key={sale.id}>
                            <td className="py-2.5 px-4 font-bold text-slate-900">
                              {sale.companyName}
                            </td>
                            <td className="py-2.5 px-3">
                              {sale.itemKind === 'addon' ? (
                                <span className="inline-flex items-center gap-1">
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                                    Add-on
                                  </span>
                                  <span className="text-slate-800 font-semibold">
                                    {sale.note || sale.addOnId || 'Add-on'}
                                  </span>
                                </span>
                              ) : (
                                <span className="capitalize">{sale.planMode}</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold">
                              ₹{sale.amountInr.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                                  sale.status === 'Paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {sale.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">{sale.paymentMode}</td>
                            <td className="py-2.5 px-3 font-mono">{sale.date}</td>
                            <td className="py-2.5 px-4 font-mono text-slate-600">
                              {sale.reference}
                              {sale.status === 'Pending' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const st = platformState.stores.find(
                                      (x) => x.id === sale.storeId,
                                    );
                                    if (st) openRenewModal(st, sale.id, sale.amountInr);
                                  }}
                                  className="ml-2 px-2 py-0.5 rounded bg-blue-700 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Mark Paid &amp; Renew
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-sm text-slate-900">
                    Renewal-Due Stores ({renewalDueRows.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {renewalDueRows.map((row) => (
                      <div
                        key={row.store.id}
                        className="px-4 py-3 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{row.store.companyName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {row.status} · Exp {row.store.licence.endDate ?? 'None'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openRenewModal(row.store)}
                          className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                        >
                          Record Renewal
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'addons' && (
              <div data-testid="console-addons-view" className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Add-ons &amp; Fields Catalogue
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Only <strong>Completed</strong> add-ons can be assigned to stores.{' '}
                    <strong>Build on process</strong> items stay disabled in the Console and are
                    never rendered in the Shop App. Add-on prices are entered manually per store
                    when enabling/renewing (no fixed catalogue prices). Enabling{' '}
                    <strong>Partner + Money Flow</strong> auto-includes <strong>Money Flow</strong>.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {ADDONS_CATALOG.map((addon) => {
                    const isBuild = addon.status === 'build_on_process';
                    return (
                      <div
                        key={addon.id}
                        className={`rounded-xl border p-3.5 space-y-1.5 ${
                          isBuild
                            ? 'border-slate-200 bg-slate-50/80'
                            : 'border-emerald-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{addon.name}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              isBuild
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {isBuild ? 'Build on process' : 'Completed'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">{addon.description}</div>
                        <div className="text-[10.5px] font-mono text-slate-400">
                          {addon.category} · id: {addon.id}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {activeTab === 'owner_groups' && (
              <OwnerGroupsTab
                platformState={platformState}
                onUpdatePlatformState={onUpdatePlatformState}
                onOpenStoreDetail={(storeId) => setSelectedStoreId(storeId)}
                onNotify={flash}
              />
            )}
          </>
        )}
      </main>

      <NewShopWizardModal
        isOpen={wizardOpen}
        platformState={platformState}
        actorEmail={session.email}
        onClose={() => setWizardOpen(false)}
        onCreated={(nextState, createdStore) => {
          onUpdatePlatformState(nextState);
          onUpdateAdminSettings({
            ...adminSettings,
            businesses: buildBusinessConfigsForStore(createdStore, adminSettings),
          });
          flash(
            `Created ${createdStore.companyName} (${createdStore.ownerEmail} can now sign in).`,
          );
        }}
      />

      {renewTargetStoreId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmRenewal}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">Record Payment &amp; Renew Licence</h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Amount (INR · Any Manual Value / 0)
              </label>
              <input
                type="number"
                min={0}
                value={renewAmount}
                onChange={(e) => setRenewAmount(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Payment Mode</label>
              <select
                value={renewPayMode}
                onChange={(e) => setRenewPayMode(e.target.value as SaleRecord['paymentMode'])}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Card">Card</option>
                <option value="Cash">Cash</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Payment Reference</label>
              <input
                type="text"
                value={renewRef}
                onChange={(e) => setRenewRef(e.target.value)}
                placeholder="UPI / NEFT Ref"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRenewTargetStoreId(null)}
                className="h-8 px-3 rounded-lg border border-slate-300 bg-white font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-1 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Confirm Renewal</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
