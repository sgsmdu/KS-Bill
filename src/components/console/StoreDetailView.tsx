import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  KeyRound,
  MonitorSmartphone,
  PackageCheck,
  PauseCircle,
  PlayCircle,
  Plus,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  Users,
} from 'lucide-react';
import { ADDONS_CATALOG, isAddonCompleted } from '../../data/platformSeed';
import {
  AdminSettingsStore,
  BusinessInvoiceConfig,
  BusinessPresetType,
  InvoiceFormat,
  InvoiceLanguage,
} from '../../types/adminSettings';
import { BillingMode } from '../../types/billing';
import {
  FailureScenarioId,
  HybridOperatingCondition,
  HybridState,
  SyncConflictRecord,
} from '../../types/hybrid';
import {
  AddonId,
  BusinessAccessScope,
  LicenceMode,
  PlatformState,
  SaleRecord,
  StoreRecord,
  StoreUser,
} from '../../types/platform';
import {
  AddOnDurationPreset,
  computeAddOnEndDate,
  computeAddOnRenewalBaseDate,
  deriveAddOnStatus,
} from '../../utils/addOnLogic';
import { ROLE_PERMISSIONS } from '../../utils/directoryLogic';
import { detectDeviceCapabilities } from '../../utils/adminSettings';
import { deriveHybridStatus } from '../../utils/hybridLogic';
import {
  EXTRA_BUSINESS_UPSELL_MESSAGE,
  addDaysToDateStr,
  addMonthsToDateStr,
  addYearsToDateStr,
  canAddBusinessUnitForStore,
  canAssignStoreUser,
  computeDaysLeft,
  deriveLicenceStatus,
  getStoreBusinessLimitSummary,
  getStoreUserSeatSummary,
  normalizeEmail,
  toIsoDateOnly,
} from '../../utils/licenceLogic';
import {
  applyStoreAddOnInState,
  buildBusinessConfigsForStore,
  changeStoreLicenceInState,
  removeStoreAddOnInState,
} from '../../services/platformStore';
import { generateUuid } from '../../utils/money';
import { ALL_BILLING_MODES, getAllowedBillingModesForUser } from '../../utils/shopGating';
import { DeviceSettingsPage } from '../admin/DeviceSettingsPage';
import { HybridSyncWorkspace } from '../hybrid/HybridSyncWorkspace';

interface StoreDetailViewProps {
  store: StoreRecord;
  platformState: PlatformState;
  adminSettings: AdminSettingsStore;
  actorEmail: string;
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
  onBack: () => void;
  onNotify: (msg: string) => void;
}

type StoreDetailTab = 'general' | 'addons' | 'template' | 'users' | 'licence' | 'devices_sync';

export const StoreDetailView: React.FC<StoreDetailViewProps> = ({
  store,
  platformState,
  adminSettings,
  actorEmail,
  hybridState,
  onSetHybridCondition,
  onRunHybridSync,
  onToggleDeviceAuth,
  onResolveConflict,
  onRunFailureScenario,
  onResetHybridDemo,
  onUpdatePlatformState,
  onUpdateAdminSettings,
  onBack,
  onNotify,
}) => {
  const [tab, setTab] = useState<StoreDetailTab>('general');
  const [draft, setDraft] = useState<StoreRecord>(() => JSON.parse(JSON.stringify(store)));
  const [draftBizConfigs, setDraftBizConfigs] = useState<Record<string, BusinessInvoiceConfig>>(() =>
    buildBusinessConfigsForStore(store, adminSettings),
  );
  const [previewFormat, setPreviewFormat] = useState<InvoiceFormat>(store.templateSelection.format);
  const [previewLang, setPreviewLang] = useState<InvoiceLanguage>(store.templateSelection.language);

  // Add user form
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'cashier'>('cashier');
  const [newUserAccess, setNewUserAccess] = useState<BusinessAccessScope>('both');
  const [newUserModes, setNewUserModes] = useState<BillingMode[]>([
    'normal',
    'scan',
    'touch',
    'machine',
  ]);
  const [userError, setUserError] = useState<string | null>(null);

  // Licence change form
  const today = useMemo(() => toIsoDateOnly(new Date()), []);
  const [licMode, setLicMode] = useState<LicenceMode>(store.licence.mode);
  const [licStart, setLicStart] = useState<string>(today);
  const [licAmount, setLicAmount] = useState<string>(
    store.licence.mode === 'monthly'
      ? String(store.licence.amountInr || '')
      : store.licence.mode === 'yearly'
        ? String(store.licence.amountInr || 3000)
        : '3000',
  );
  const [licCompReason, setLicCompReason] = useState<string>(
    store.licence.complimentaryReason || 'partner',
  );
  const [licNoExpiry, setLicNoExpiry] = useState<boolean>(store.licence.noExpiry);
  const [licCompEnd, setLicCompEnd] = useState<string>(addMonthsToDateStr(today, 3));
  const [licRef, setLicRef] = useState<string>('');
  const [licNote, setLicNote] = useState<string>('');
  const [licError, setLicError] = useState<string | null>(null);

  // Per-Store Add-on Enable / Renew Form
  const [editingAddOnId, setEditingAddOnId] = useState<AddonId | null>(null);
  const [addonAmount, setAddonAmount] = useState<string>('0');
  const [addonStartDate, setAddonStartDate] = useState<string>(today);
  const [addonPreset, setAddonPreset] = useState<AddOnDurationPreset>('+30d');
  const [addonCustomEnd, setAddonCustomEnd] = useState<string>(addDaysToDateStr(today, 30));
  const [addonPayMode, setAddonPayMode] = useState<SaleRecord['paymentMode']>('UPI');
  const [addonRef, setAddonRef] = useState<string>('');
  const [addonError, setAddonError] = useState<string | null>(null);

  const capabilities = useMemo(() => detectDeviceCapabilities(), []);
  const liveHybridStatus = useMemo(() => deriveHybridStatus(hybridState), [hybridState]);
  const pendingOfflineCount = useMemo(
    () => hybridState.pendingQueue.filter((q) => q.status === 'Pending Sync').length,
    [hybridState.pendingQueue],
  );
  const unresolvedConflictCount = useMemo(
    () => hybridState.conflicts.filter((c) => c.status === 'Needs Review').length,
    [hybridState.conflicts],
  );

  const status = deriveLicenceStatus(store.licence);
  const daysLeft = computeDaysLeft(store.licence.endDate);
  const seatSummary = getStoreUserSeatSummary(draft);
  const bizLimitSummary = getStoreBusinessLimitSummary(draft);
  const canAddAnotherBiz = canAddBusinessUnitForStore(draft, 'super_admin');

  const primaryBizId = draft.businessUnits[0]?.businessId;
  const primaryBizConfig =
    (primaryBizId && draftBizConfigs[primaryBizId]) ||
    Object.values(adminSettings.businesses)[0];

  const handleSaveStoreDetails = () => {
    const extraBizLimit = Math.max(0, draft.extraBusinessLimit ?? 0);
    const mergedAddons =
      extraBizLimit > 0
        ? Array.from(new Set<AddonId>([...draft.enabledAddons, 'extra_businesses']))
        : draft.enabledAddons;
    const sanitizedAddons = mergedAddons.filter(isAddonCompleted);
    const updatedStore: StoreRecord = {
      ...draft,
      extraBusinessLimit: extraBizLimit,
      ownerEmail: normalizeEmail(draft.ownerEmail),
      enabledAddons: sanitizedAddons,
      updatedAt: toIsoDateOnly(new Date()),
    };
    const nextStores = platformState.stores.map((s) =>
      s.id === store.id ? updatedStore : s,
    );
    const nextAdminStore: AdminSettingsStore = {
      ...adminSettings,
      businesses: buildBusinessConfigsForStore(updatedStore, {
        ...adminSettings,
        businesses: draftBizConfigs,
      }),
    };
    onUpdatePlatformState({ ...platformState, stores: nextStores });
    onUpdateAdminSettings(nextAdminStore);
    onNotify(`Saved console settings for ${updatedStore.companyName}.`);
  };

  const handleAddUser = () => {
    setUserError(null);
    const email = normalizeEmail(newUserEmail);
    if (!email || !email.includes('@')) {
      setUserError('Enter a valid Gmail ID.');
      return;
    }
    if (draft.users.some((u) => normalizeEmail(u.email) === email)) {
      setUserError('That Gmail is already assigned in this store.');
      return;
    }
    const candidate: StoreUser = {
      id: `usr-${generateUuid().slice(0, 8)}`,
      name: newUserName.trim() || email.split('@')[0],
      email,
      role: newUserRole,
      businessAccess: draft.businessUnits.length < 2 ? 'business_1' : newUserAccess,
      allowedBillingModes: newUserModes,
      defaultBillingMode: newUserModes[0] ?? 'normal',
      isExtraAddon: false,
      active: true,
    };
    const check = canAssignStoreUser(draft, candidate);
    if (!check.allowed) {
      setUserError(check.reason || 'Seat limit reached.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      users: [...prev.users, { ...candidate, isExtraAddon: check.isExtraAddon }],
    }));
    setNewUserName('');
    setNewUserEmail('');
  };

  const handleApplyLicenceChange = () => {
    setLicError(null);
    try {
      const next = changeStoreLicenceInState(platformState, {
        storeId: store.id,
        mode: licMode,
        startDate: licStart,
        endDate:
          licMode === 'trial'
            ? addDaysToDateStr(licStart, 7)
            : licMode === 'monthly'
              ? addMonthsToDateStr(licStart, 1)
              : licMode === 'yearly'
                ? addYearsToDateStr(licStart, 1)
                : licNoExpiry
                  ? null
                  : licCompEnd,
        noExpiry: licMode === 'complimentary' ? licNoExpiry : false,
        amountInr:
          licMode === 'trial' || licMode === 'complimentary'
            ? 0
            : licAmount.trim() === ''
              ? licMode === 'yearly'
                ? 3000
                : 0
              : parseFloat(licAmount),
        complimentaryReason: licMode === 'complimentary' ? licCompReason : undefined,
        paymentReference: licRef,
        changedBy: actorEmail,
        note: licNote || `Licence updated to ${licMode}`,
      });
      onUpdatePlatformState(next);
      const updated = next.stores.find((s) => s.id === store.id);
      if (updated) setDraft((prev) => ({ ...prev, licence: updated.licence }));
      onNotify(`Licence updated (${licMode}) and history row recorded.`);
    } catch (err) {
      setLicError(err instanceof Error ? err.message : 'Unable to update licence.');
    }
  };

  const handleToggleSuspend = () => {
    const nextSuspended = !store.licence.suspended;
    const nextState: PlatformState = {
      ...platformState,
      stores: platformState.stores.map((s) =>
        s.id === store.id
          ? {
              ...s,
              licence: {
                ...s.licence,
                suspended: nextSuspended,
                suspendedReason: nextSuspended ? 'Suspended by Super Admin' : undefined,
              },
              updatedAt: today,
            }
          : s,
      ),
    };
    onUpdatePlatformState(nextState);
    setDraft((prev) => ({
      ...prev,
      licence: { ...prev.licence, suspended: nextSuspended },
    }));
    onNotify(nextSuspended ? 'Store licence suspended.' : 'Store licence reactivated.');
  };

  return (
    <div data-testid="console-store-detail" className="space-y-4">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Stores</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-extrabold text-slate-900 truncate">
                {draft.companyName}
              </h2>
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
                {daysLeft !== null && !store.licence.noExpiry ? ` · ${daysLeft}d left` : ''}
              </span>
            </div>
            <div className="text-xs text-slate-500 font-mono truncate">
              {draft.ownerEmail} · {draft.businessUnits.length} business name(s)
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="store-detail-save-btn"
          onClick={handleSaveStoreDetails}
          className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save Store Changes</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 bg-white border border-slate-200 rounded-xl p-1.5">
        {(
          [
            { id: 'general', label: 'Profile & Modes', icon: Store },
            { id: 'addons', label: `Add-ons (${store.addOns.length})`, icon: PackageCheck },
            { id: 'template', label: 'Store Invoice Template (1 per store)', icon: ShieldCheck },
            { id: 'users', label: `Users & Roles (${draft.users.filter((u) => u.active).length})`, icon: Users },
            { id: 'licence', label: 'Licence & History', icon: KeyRound },
            { id: 'devices_sync', label: 'Devices & Sync', icon: MonitorSmartphone },
          ] as { id: StoreDetailTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              data-testid={`store-tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'general' && (
        <div className="space-y-4">
          <section className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Company Name</label>
              <input
                type="text"
                value={draft.companyName}
                onChange={(e) => setDraft({ ...draft, companyName: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Owner Gmail</label>
              <input
                type="email"
                value={draft.ownerEmail}
                onChange={(e) => setDraft({ ...draft, ownerEmail: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Owner Phone</label>
              <input
                type="tel"
                value={draft.ownerPhone}
                onChange={(e) => setDraft({ ...draft, ownerPhone: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Shop Type</label>
              <input
                type="text"
                value={draft.shopType}
                onChange={(e) => setDraft({ ...draft, shopType: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Field Pack</label>
              <input
                type="text"
                value={draft.fieldPack}
                onChange={(e) => setDraft({ ...draft, fieldPack: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Business Type Preset</label>
              <select
                value={draft.presetType}
                onChange={(e) =>
                  setDraft({ ...draft, presetType: e.target.value as BusinessPresetType })
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="computer_shop">Computer Shop / Electronics</option>
                <option value="retail">Retail / Supermart</option>
                <option value="restaurant">Restaurant / Hotel</option>
              </select>
            </div>
          </section>

          {/* Business Names (With / Without GST + 3rd+ Paid Add-On Limit) */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Business Names ({bizLimitSummary.used} / {bizLimitSummary.totalAllowed} active)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Base store includes 2 business names. Each unit keeps isolated items, bills,
                  stock, customers, Money Flow &amp; Partner ledgers.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label
                  data-testid="store-extra-business-limit-control"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50/70 text-indigo-950 font-semibold"
                >
                  <span>3rd+ Extra Limit (Paid Add-On):</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    data-testid="extra-business-limit-input"
                    value={draft.extraBusinessLimit ?? 0}
                    onChange={(e) => {
                      const val = Math.max(0, parseInt(e.target.value || '0', 10) || 0);
                      setDraft((prev) => ({
                        ...prev,
                        extraBusinessLimit: val,
                        enabledAddons:
                          val > 0
                            ? Array.from(new Set<AddonId>([...prev.enabledAddons, 'extra_businesses']))
                            : prev.enabledAddons,
                      }));
                    }}
                    className="w-16 h-7 px-2 rounded border border-indigo-300 bg-white font-mono text-center"
                  />
                </label>

                {canAddAnotherBiz.allowed && (
                  <button
                    type="button"
                    data-testid="store-add-business-unit-btn"
                    onClick={() =>
                      setDraft((prev) => {
                        const nextSlot =
                          prev.businessUnits.reduce((max, b) => Math.max(max, b.slot), 0) + 1;
                        return {
                          ...prev,
                          businessUnits: [
                            ...prev.businessUnits,
                            {
                              slot: nextSlot,
                              businessId: `biz-${prev.id}-${nextSlot}`,
                              name: `${prev.companyName} (Business ${nextSlot})`,
                              gstType: 'without_gst',
                            },
                          ],
                        };
                      })
                    }
                    className="h-8 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Business Name #{draft.businessUnits.length + 1}</span>
                  </button>
                )}
              </div>
            </div>

            {!canAddAnotherBiz.allowed && (
              <div
                data-testid="extra-business-upsell-notice"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 font-medium"
              >
                {canAddAnotherBiz.reason || EXTRA_BUSINESS_UPSELL_MESSAGE} (Increase Extra Limit
                above to assign a 3rd+ business name.)
              </div>
            )}

            {draft.businessUnits.map((unit, idx) => (
              <div
                key={unit.businessId}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl border border-slate-200 bg-slate-50/50"
              >
                <div className="sm:col-span-2 font-mono text-[11px] text-slate-500">
                  Name #{unit.slot} ({unit.businessId})
                </div>
                <input
                  type="text"
                  value={unit.name}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      businessUnits: prev.businessUnits.map((b, i) =>
                        i === idx ? { ...b, name: e.target.value } : b,
                      ),
                    }))
                  }
                  className="sm:col-span-4 h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                />
                <select
                  value={unit.gstType}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      businessUnits: prev.businessUnits.map((b, i) =>
                        i === idx
                          ? { ...b, gstType: e.target.value as 'with_gst' | 'without_gst' }
                          : b,
                      ),
                    }))
                  }
                  className="sm:col-span-3 h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="with_gst">With GST</option>
                  <option value="without_gst">Without GST</option>
                </select>
                <input
                  type="text"
                  disabled={unit.gstType !== 'with_gst'}
                  value={unit.gstType === 'with_gst' ? unit.gstin ?? '' : ''}
                  placeholder={unit.gstType === 'with_gst' ? 'GSTIN' : 'Non-GST'}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      businessUnits: prev.businessUnits.map((b, i) =>
                        i === idx ? { ...b, gstin: e.target.value.toUpperCase() } : b,
                      ),
                    }))
                  }
                  className="sm:col-span-3 h-8 px-2.5 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 font-mono"
                />
              </div>
            ))}
          </section>

          {/* Allowed Billing Modes & Add-ons */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
            <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">Allowed Billing Modes</h3>
              <p className="text-[11px] text-slate-500">
                Shop app only renders modes selected here by Super Admin.
              </p>
              {(['touch', 'machine', 'normal', 'scan'] as BillingMode[]).map((m) => (
                <label
                  key={m}
                  className="flex items-center justify-between p-2 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50"
                >
                  <span className="font-semibold capitalize">{m} Billing</span>
                  <input
                    type="checkbox"
                    checked={draft.allowedBillingModes.includes(m)}
                    onChange={() => {
                      setDraft((prev) => {
                        const has = prev.allowedBillingModes.includes(m);
                        if (has && prev.allowedBillingModes.length <= 1) return prev;
                        return {
                          ...prev,
                          allowedBillingModes: has
                            ? prev.allowedBillingModes.filter((x) => x !== m)
                            : [...prev.allowedBillingModes, m],
                        };
                      });
                    }}
                  />
                </label>
              ))}
            </section>

            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Active Store Add-ons ({store.addOns.length})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Per-store add-ons track manual INR amounts, validity dates, history, and Sales
                    &amp; Renewals line items.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('addons')}
                  className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
                >
                  Manage Add-ons
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {store.addOns.map((a) => {
                  const cat = ADDONS_CATALOG.find((c) => c.id === a.addOnId);
                  const st = deriveAddOnStatus(a.endDate);
                  return (
                    <span
                      key={a.addOnId}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold ${
                        st === 'Expired'
                          ? 'border-rose-200 bg-rose-50 text-rose-800'
                          : st === 'Expiring'
                            ? 'border-amber-200 bg-amber-50 text-amber-900'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      {cat?.name ?? a.addOnId} · {st} (exp {a.endDate})
                    </span>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === 'addons' && (
        <div data-testid="store-addons-panel" className="space-y-4 text-xs">
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Per-Store Add-ons (Manual Amount · +30 days / +1 year / Custom Date)
              </h3>
              <p className="text-[11px] text-slate-500">
                Enabling or renewing writes a history row and records a line item in Sales &amp;
                Renewals. Expired add-ons turn their module Read-Only without deleting data.
                Partner + Money Flow auto-enables and extends Money Flow.
              </p>
            </div>

            {addonError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-semibold"
              >
                {addonError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {ADDONS_CATALOG.map((cat) => {
                const isBuild = cat.status === 'build_on_process';
                const current = store.addOns.find((a) => a.addOnId === cat.id);
                const derivedStatus = current ? deriveAddOnStatus(current.endDate) : null;
                const dLeft = current ? computeDaysLeft(current.endDate) : null;
                const isEditingThis = editingAddOnId === cat.id;

                return (
                  <div
                    key={cat.id}
                    data-testid={`store-addon-${cat.id}`}
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      isBuild
                        ? 'border-slate-200 bg-slate-50 opacity-70'
                        : current
                          ? 'border-blue-200 bg-white'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">{cat.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{cat.description}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          isBuild
                            ? 'bg-amber-100 text-amber-900'
                            : derivedStatus === 'Expired'
                              ? 'bg-rose-100 text-rose-800'
                              : derivedStatus === 'Expiring'
                                ? 'bg-amber-100 text-amber-900'
                                : derivedStatus === 'Active'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isBuild
                          ? 'Build on process'
                          : derivedStatus
                            ? `${derivedStatus}${dLeft !== null ? ` (${dLeft}d)` : ''}`
                            : 'Not enabled'}
                      </span>
                    </div>

                    {current && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                        <span>
                          {current.startDate} → {current.endDate}
                        </span>
                        <span className="font-bold text-slate-900">
                          ₹{current.amountInr.toLocaleString('en-IN')}
                        </span>
                      </div>
                    )}

                    {!isBuild && !isEditingThis && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid={`addon-open-form-${cat.id}`}
                          onClick={() => {
                            setAddonError(null);
                            setEditingAddOnId(cat.id);
                            setAddonAmount(String(current?.amountInr ?? 0));
                            setAddonStartDate(today);
                            setAddonPreset('+30d');
                            const base = current
                              ? computeAddOnRenewalBaseDate(current.endDate, today)
                              : today;
                            setAddonCustomEnd(addDaysToDateStr(base, 30));
                            setAddonRef('');
                          }}
                          className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer"
                        >
                          {current ? 'Renew / Extend' : 'Enable Add-on'}
                        </button>
                        {current && (
                          <button
                            type="button"
                            data-testid={`addon-disable-${cat.id}`}
                            onClick={() => {
                              const next = removeStoreAddOnInState(
                                platformState,
                                store.id,
                                cat.id,
                              );
                              onUpdatePlatformState(next);
                              const updated = next.stores.find((s) => s.id === store.id);
                              if (updated) {
                                setDraft((prev) => ({
                                  ...prev,
                                  addOns: updated.addOns,
                                  enabledAddons: updated.enabledAddons,
                                }));
                              }
                              onNotify(`Disabled ${cat.name} for ${store.companyName}.`);
                            }}
                            className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 font-semibold cursor-pointer"
                          >
                            Disable
                          </button>
                        )}
                      </div>
                    )}

                    {!isBuild && isEditingThis && (
                      <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">
                              Amount (INR) *
                            </label>
                            <input
                              type="number"
                              min={0}
                              data-testid={`addon-amount-input-${cat.id}`}
                              value={addonAmount}
                              onChange={(e) => setAddonAmount(e.target.value)}
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">
                              Start Date
                            </label>
                            <input
                              type="date"
                              data-testid={`addon-start-input-${cat.id}`}
                              value={addonStartDate}
                              onChange={(e) => setAddonStartDate(e.target.value)}
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="font-semibold text-slate-700">
                            End Date ({current ? 'extends from active end date' : 'from start date'})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                { id: '+30d', label: '+30 days' },
                                { id: '+1y', label: '+1 year' },
                                { id: 'custom', label: 'Custom date' },
                              ] as { id: AddOnDurationPreset; label: string }[]
                            ).map((btn) => (
                              <button
                                key={btn.id}
                                type="button"
                                data-testid={`addon-preset-${cat.id}-${btn.id}`}
                                onClick={() => {
                                  setAddonPreset(btn.id);
                                  if (btn.id !== 'custom') {
                                    const base = current
                                      ? computeAddOnRenewalBaseDate(current.endDate, today)
                                      : addonStartDate;
                                    setAddonCustomEnd(computeAddOnEndDate(base, btn.id));
                                  }
                                }}
                                className={`h-7 px-2.5 rounded-md border font-semibold cursor-pointer ${
                                  addonPreset === btn.id
                                    ? 'border-blue-600 bg-blue-700 text-white'
                                    : 'border-slate-300 bg-white text-slate-700'
                                }`}
                              >
                                {btn.label}
                              </button>
                            ))}
                          </div>
                          {addonPreset === 'custom' && (
                            <input
                              type="date"
                              data-testid={`addon-custom-end-${cat.id}`}
                              value={addonCustomEnd}
                              onChange={(e) => setAddonCustomEnd(e.target.value)}
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                            />
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={addonPayMode}
                            onChange={(e) =>
                              setAddonPayMode(e.target.value as SaleRecord['paymentMode'])
                            }
                            className="h-8 px-2 rounded-lg border border-slate-300 bg-white"
                          >
                            <option value="UPI">UPI</option>
                            <option value="Bank Transfer">Bank Transfer</option>
                            <option value="Card">Card</option>
                            <option value="Cash">Cash</option>
                          </select>
                          <input
                            type="text"
                            value={addonRef}
                            onChange={(e) => setAddonRef(e.target.value)}
                            placeholder="Payment Reference"
                            className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingAddOnId(null)}
                            className="h-8 px-3 rounded-lg border border-slate-300 bg-white font-semibold cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            data-testid={`addon-save-btn-${cat.id}`}
                            onClick={() => {
                              setAddonError(null);
                              try {
                                const raw = addonAmount.trim();
                                const amt = raw === '' ? 0 : parseFloat(raw);
                                const next = applyStoreAddOnInState(platformState, {
                                  storeId: store.id,
                                  addOnId: cat.id,
                                  amountInr: Number.isFinite(amt) ? amt : -1,
                                  startDate: addonStartDate,
                                  preset: addonPreset,
                                  customEndDate:
                                    addonPreset === 'custom' ? addonCustomEnd : undefined,
                                  changedBy: actorEmail,
                                  paymentMode: addonPayMode,
                                  reference: addonRef,
                                });
                                onUpdatePlatformState(next);
                                const updated = next.stores.find((s) => s.id === store.id);
                                if (updated) {
                                  setDraft((prev) => ({
                                    ...prev,
                                    addOns: updated.addOns,
                                    enabledAddons: updated.enabledAddons,
                                  }));
                                }
                                setEditingAddOnId(null);
                                onNotify(
                                  `${current ? 'Renewed' : 'Enabled'} ${cat.name} and recorded Sales & Renewals line item.`,
                                );
                              } catch (err) {
                                setAddonError(
                                  err instanceof Error ? err.message : 'Could not save add-on.',
                                );
                              }
                            }}
                            className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                          >
                            Save &amp; Record Sale
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Per-Store Add-on History */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-sm text-slate-900">
              Add-on History ({store.addOns.flatMap((a) => a.history).length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Add-on</th>
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 px-3">Period</th>
                    <th className="py-2 px-3">By</th>
                    <th className="py-2 px-4">At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {store.addOns
                    .flatMap((a) => a.history)
                    .sort((a, b) => b.changedAt.localeCompare(a.changedAt))
                    .map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 px-4 font-semibold">
                          {ADDONS_CATALOG.find((c) => c.id === h.addOnId)?.name ?? h.addOnId}
                        </td>
                        <td className="py-2 px-3 capitalize">{h.action.replace('_', ' ')}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{h.amountInr.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2 px-3 font-mono">
                          {h.startDate} → {h.endDate}
                        </td>
                        <td className="py-2 px-3">{h.changedBy}</td>
                        <td className="py-2 px-4 font-mono text-slate-500">
                          {h.changedAt.slice(0, 16).replace('T', ' ')}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'template' && primaryBizConfig && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Default Store Format (1 per store)
              </label>
              <select
                value={draft.templateSelection.format}
                onChange={(e) => {
                  const fmt = e.target.value as InvoiceFormat;
                  setDraft((prev) => ({
                    ...prev,
                    templateSelection: {
                      ...prev.templateSelection,
                      format: fmt,
                      sharePdfStyle: fmt === 'a4' ? 'a4' : 'thermal',
                    },
                  }));
                  setPreviewFormat(fmt);
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="a4">A4 Invoice</option>
                <option value="thermal80">Thermal 80mm</option>
                <option value="thermal58">Thermal 58mm</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Default Language</label>
              <select
                value={draft.templateSelection.language}
                onChange={(e) => {
                  const lang = e.target.value as InvoiceLanguage;
                  setDraft((prev) => ({
                    ...prev,
                    templateSelection: { ...prev.templateSelection, language: lang },
                  }));
                  setPreviewLang(lang);
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="en">English</option>
                <option value="ta">Tamil (தமிழ்)</option>
              </select>
            </div>
            <div className="flex items-end text-[11px] text-slate-600">
              Printer queues, A4 colour themes &amp; alignment, Thermal header/title/footer, and
              Billing vs Quotation headers/footers/QR are configured by Shop Admin under Shop
              Settings → Printer Settings.
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Store Users &amp; Business Name Access
              </h3>
              <p className="text-[11px] text-slate-500">
                Included free: <strong>1 Admin + 1 Cashier</strong> ({seatSummary.activeAdmins} Admin,{' '}
                {seatSummary.activeCashiers} Cashier active). Extra seats used:{' '}
                <strong>
                  {seatSummary.extraUsersUsed} / {seatSummary.extraUserLimit}
                </strong>
                .
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label className="font-semibold text-slate-700">Extra User Limit:</label>
              <input
                type="number"
                min={0}
                max={25}
                value={draft.extraUserLimit}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    extraUserLimit: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                  }))
                }
                className="w-20 h-8 px-2 rounded-lg border border-slate-300 font-mono"
              />
            </div>
          </div>

          {userError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-medium">
              {userError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50">
            <input
              type="text"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              placeholder="Staff Name"
              className="sm:col-span-3 h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
            <input
              type="email"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              placeholder="Gmail ID"
              className="sm:col-span-4 h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
            />
            <select
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as 'admin' | 'cashier')}
              className="sm:col-span-2 h-8 px-2 rounded-lg border border-slate-300 bg-white"
            >
              <option value="admin">Admin</option>
              <option value="cashier">Cashier</option>
            </select>
            <select
              value={draft.businessUnits.length < 2 ? 'business_1' : newUserAccess}
              disabled={draft.businessUnits.length < 2}
              onChange={(e) => setNewUserAccess(e.target.value as BusinessAccessScope)}
              className="sm:col-span-2 h-8 px-2 rounded-lg border border-slate-300 bg-white"
            >
              <option value="business_1">Business 1</option>
              {draft.businessUnits.length >= 2 && <option value="business_2">Business 2</option>}
              {draft.businessUnits.length >= 3 && <option value="business_3">Business 3</option>}
              {draft.businessUnits.length >= 2 && (
                <option value="both">All ({draft.businessUnits.length})</option>
              )}
            </select>
            <button
              type="button"
              onClick={handleAddUser}
              className="sm:col-span-1 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
            <div className="sm:col-span-12 flex flex-wrap items-center gap-3 pt-1">
              <span className="text-[11px] font-semibold text-slate-600">
                User Billing Modes (All 4 free, no licence gate):
              </span>
              {ALL_BILLING_MODES.map((m) => {
                const checked = newUserModes.includes(m);
                return (
                  <label
                    key={m}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setNewUserModes((prev) =>
                          prev.includes(m)
                            ? prev.length > 1
                              ? prev.filter((x) => x !== m)
                              : prev
                            : [...prev, m],
                        )
                      }
                    />
                    <span className="capitalize">
                      {m === 'machine' ? 'Numeric/Machine' : m}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {draft.users.map((u) => {
              const userModes = getAllowedBillingModesForUser(u);
              return (
                <div
                  key={u.id}
                  className="px-4 py-2.5 space-y-2 bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>{u.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] uppercase font-mono">
                          {u.role}
                        </span>
                        {u.isExtraAddon && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-semibold">
                            Extra Add-on Seat
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">{u.email}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={u.businessAccess}
                        disabled={draft.businessUnits.length < 2}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            users: prev.users.map((row) =>
                              row.id === u.id
                                ? { ...row, businessAccess: e.target.value as BusinessAccessScope }
                                : row,
                            ),
                          }))
                        }
                        className="h-8 px-2 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="business_1">Business 1</option>
                        {draft.businessUnits.length >= 2 && (
                          <option value="business_2">Business 2</option>
                        )}
                        {draft.businessUnits.length >= 3 && (
                          <option value="business_3">Business 3</option>
                        )}
                        {draft.businessUnits.length >= 2 && (
                          <option value="both">All ({draft.businessUnits.length})</option>
                        )}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            users: prev.users.map((row) =>
                              row.id === u.id ? { ...row, active: !row.active } : row,
                            ),
                          }))
                        }
                        className={`h-8 px-2.5 rounded-lg border font-semibold cursor-pointer ${
                          u.active
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-slate-100 text-slate-500'
                        }`}
                      >
                        {u.active ? 'Active' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            users: prev.users.filter((row) => row.id !== u.id),
                          }))
                        }
                        className="h-8 w-8 rounded-lg hover:bg-rose-50 text-rose-600 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                    <span className="font-semibold text-slate-500">Billing Modes:</span>
                    {ALL_BILLING_MODES.map((m) => {
                      const hasMode = userModes.includes(m);
                      return (
                        <label
                          key={m}
                          className="inline-flex items-center gap-1 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={hasMode}
                            onChange={() =>
                              setDraft((prev) => ({
                                ...prev,
                                users: prev.users.map((row) => {
                                  if (row.id !== u.id) return row;
                                  const curr = getAllowedBillingModesForUser(row);
                                  if (hasMode && curr.length <= 1) return row;
                                  const nextModes = hasMode
                                    ? curr.filter((x) => x !== m)
                                    : [...curr, m];
                                  return {
                                    ...row,
                                    allowedBillingModes: nextModes,
                                    defaultBillingMode:
                                      row.defaultBillingMode && nextModes.includes(row.defaultBillingMode)
                                        ? row.defaultBillingMode
                                        : nextModes[0],
                                  };
                                }),
                              }))
                            }
                          />
                          <span className="capitalize">
                            {m === 'machine' ? 'Numeric/Machine' : m}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'licence' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Manage Licence (Change Mode, Extend, Suspend / Reactivate)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Every mode change or extension records an immutable Licence History row.
                </p>
              </div>
              <button
                type="button"
                data-testid="store-suspend-toggle-btn"
                onClick={handleToggleSuspend}
                className={`h-8 px-3 rounded-lg border font-bold flex items-center gap-1.5 cursor-pointer ${
                  store.licence.suspended
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-rose-300 bg-rose-50 text-rose-800'
                }`}
              >
                {store.licence.suspended ? (
                  <>
                    <PlayCircle className="w-3.5 h-3.5" />
                    <span>Reactivate Licence</span>
                  </>
                ) : (
                  <>
                    <PauseCircle className="w-3.5 h-3.5" />
                    <span>Suspend Licence</span>
                  </>
                )}
              </button>
            </div>

            {licError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-medium">
                {licError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mode</label>
                <select
                  value={licMode}
                  onChange={(e) => {
                    const m = e.target.value as LicenceMode;
                    setLicMode(m);
                    if (m === 'yearly') setLicAmount('3000');
                    else if (m === 'monthly') setLicAmount('');
                    else setLicAmount('0');
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="trial">Trial (7 days, free)</option>
                  <option value="monthly">Monthly (1 month)</option>
                  <option value="yearly">Yearly (1 year, default ₹3,000)</option>
                  <option value="complimentary">Complimentary</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Start Date</label>
                <input
                  type="date"
                  value={licStart}
                  onChange={(e) => setLicStart(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
                />
              </div>
              {(licMode === 'monthly' || licMode === 'yearly') && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Amount (INR · Any Manual Value / 0)
                  </label>
                  <input
                    type="number"
                    min={0}
                    data-testid="licence-manual-amount-input"
                    value={licAmount}
                    onChange={(e) => setLicAmount(e.target.value)}
                    placeholder={licMode === 'monthly' ? 'Enter INR (0+)' : '3000'}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              )}
              {licMode === 'complimentary' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Reason *</label>
                  <select
                    value={licCompReason}
                    onChange={(e) => setLicCompReason(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="demo">demo</option>
                    <option value="internal">internal</option>
                    <option value="partner">partner</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Reference</label>
                <input
                  type="text"
                  value={licRef}
                  onChange={(e) => setLicRef(e.target.value)}
                  placeholder="UPI / NEFT Ref"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            {licMode === 'complimentary' && (
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={licNoExpiry}
                    onChange={(e) => setLicNoExpiry(e.target.checked)}
                  />
                  <span className="font-semibold">No expiry</span>
                </label>
                {!licNoExpiry && (
                  <input
                    type="date"
                    value={licCompEnd}
                    onChange={(e) => setLicCompEnd(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-slate-300"
                  />
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <input
                type="text"
                value={licNote}
                onChange={(e) => setLicNote(e.target.value)}
                placeholder="Note (optional)"
                className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-300"
              />
              <button
                type="button"
                data-testid="apply-licence-change-btn"
                onClick={handleApplyLicenceChange}
                className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Apply &amp; Record History</span>
              </button>
            </div>
          </div>

          {/* Licence History Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-sm text-slate-900">
              Licence History ({store.licence.history.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Mode</th>
                    <th className="py-2 px-3">Start</th>
                    <th className="py-2 px-3">End</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 px-3">Reference</th>
                    <th className="py-2 px-3">Changed By</th>
                    <th className="py-2 px-4">Changed At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {store.licence.history.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 px-4 font-semibold capitalize">{row.mode}</td>
                      <td className="py-2 px-3 font-mono">{row.startDate}</td>
                      <td className="py-2 px-3 font-mono">
                        {row.noExpiry ? 'No Expiry' : row.endDate ?? '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        ₹{row.amountInr.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-600">{row.paymentReference}</td>
                      <td className="py-2 px-3 text-slate-700">{row.changedBy}</td>
                      <td className="py-2 px-4 font-mono text-slate-500">
                        {row.changedAt.slice(0, 16).replace('T', ' ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'devices_sync' && primaryBizConfig && (
        <div data-testid="console-devices-sync-tab" className="space-y-4">
          <HybridSyncWorkspace
            hybridState={hybridState}
            permissions={ROLE_PERMISSIONS.admin}
            onSetCondition={onSetHybridCondition}
            onRunSync={onRunHybridSync}
            onToggleDeviceAuth={onToggleDeviceAuth}
            onResolveConflict={onResolveConflict}
            onRunFailureScenario={onRunFailureScenario}
            onResetHybridDemo={onResetHybridDemo}
          />
          <DeviceSettingsPage
            config={primaryBizConfig}
            capabilities={capabilities}
            hybridStatus={liveHybridStatus}
            pendingSyncCount={pendingOfflineCount}
            unresolvedConflictCount={unresolvedConflictCount}
            onUpdateConfig={(updater) => {
              setDraftBizConfigs((prev) => ({
                ...prev,
                [primaryBizConfig.businessId]: updater(
                  prev[primaryBizConfig.businessId] ?? primaryBizConfig,
                ),
              }));
            }}
          />
        </div>
      )}
    </div>
  );
};
