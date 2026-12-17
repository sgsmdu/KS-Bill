import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  KeyRound,
  MonitorSmartphone,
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
  StoreRecord,
  StoreUser,
} from '../../types/platform';
import { ROLE_PERMISSIONS } from '../../utils/directoryLogic';
import { detectDeviceCapabilities } from '../../utils/adminSettings';
import { deriveHybridStatus } from '../../utils/hybridLogic';
import {
  addDaysToDateStr,
  addMonthsToDateStr,
  addYearsToDateStr,
  canAssignStoreUser,
  computeDaysLeft,
  deriveLicenceStatus,
  getStoreUserSeatSummary,
  normalizeEmail,
  toIsoDateOnly,
} from '../../utils/licenceLogic';
import {
  buildBusinessConfigsForStore,
  changeStoreLicenceInState,
} from '../../services/platformStore';
import { generateUuid } from '../../utils/money';
import { DeviceSettingsPage } from '../admin/DeviceSettingsPage';
import { InvoiceTemplateSettings } from '../admin/InvoiceTemplateSettings';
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

type StoreDetailTab = 'general' | 'template' | 'users' | 'licence' | 'devices_sync';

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

  const primaryBizId = draft.businessUnits[0]?.businessId;
  const primaryBizConfig =
    (primaryBizId && draftBizConfigs[primaryBizId]) ||
    Object.values(adminSettings.businesses)[0];

  const handleSaveStoreDetails = () => {
    const sanitizedAddons = draft.enabledAddons.filter(isAddonCompleted);
    const updatedStore: StoreRecord = {
      ...draft,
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
            { id: 'general', label: 'Profile, Add-ons & Modes', icon: Store },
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

          {/* Business Names (With / Without GST) */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Business Names (With / Without GST)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Each business name keeps completely isolated items, bills, stock, and ledgers.
                </p>
              </div>
              {draft.businessUnits.length < 2 && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      businessUnits: [
                        ...prev.businessUnits,
                        {
                          slot: 2,
                          businessId: `biz-${prev.id}-2`,
                          name: `${prev.companyName} (Counter 2)`,
                          gstType: 'without_gst',
                        },
                      ],
                    }))
                  }
                  className="h-8 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Business Name 2</span>
                </button>
              )}
            </div>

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

            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">
                Feature Flags &amp; Add-ons (Completed only · Build on process disabled)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ADDONS_CATALOG.map((addon) => {
                  const isBuild = addon.status === 'build_on_process';
                  const checked = !isBuild && draft.enabledAddons.includes(addon.id);
                  return (
                    <label
                      key={addon.id}
                      data-testid={`store-addon-${addon.id}`}
                      className={`flex items-start gap-2 p-2.5 rounded-lg border ${
                        isBuild
                          ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                          : 'border-slate-200 hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={isBuild}
                        checked={checked}
                        onChange={() => {
                          if (isBuild) return;
                          setDraft((prev) => ({
                            ...prev,
                            enabledAddons: prev.enabledAddons.includes(addon.id)
                              ? prev.enabledAddons.filter((x) => x !== addon.id)
                              : [...prev.enabledAddons, addon.id],
                          }));
                        }}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-slate-900">{addon.name}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                              isBuild
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {isBuild ? 'Build on process' : 'Completed'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">{addon.description}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === 'template' && primaryBizConfig && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Fixed Store Invoice Format (1 per store)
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
            <div className="flex items-end text-[11px] text-slate-500">
              Shop app admins &amp; cashiers cannot change templates; edits here lock the store&apos;s
              invoice template.
            </div>
          </div>

          <InvoiceTemplateSettings
            config={primaryBizConfig}
            previewFormat={previewFormat}
            previewLanguage={previewLang}
            onPreviewFormatChange={setPreviewFormat}
            onPreviewLanguageChange={setPreviewLang}
            onUpdateConfig={(updater) => {
              setDraftBizConfigs((prev) => {
                const next = { ...prev };
                for (const unit of draft.businessUnits) {
                  const curr = next[unit.businessId] ?? primaryBizConfig;
                  next[unit.businessId] = updater(curr);
                }
                return next;
              });
            }}
            onRequestReset={() => {}}
          />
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
              {draft.businessUnits.length >= 2 && <option value="both">Both</option>}
            </select>
            <button
              type="button"
              onClick={handleAddUser}
              className="sm:col-span-1 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {draft.users.map((u) => (
              <div
                key={u.id}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white"
              >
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
                    {draft.businessUnits.length >= 2 && <option value="business_2">Business 2</option>}
                    {draft.businessUnits.length >= 2 && <option value="both">Both</option>}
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
            ))}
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
                  <label className="block font-semibold text-slate-700 mb-1">Amount (INR)</label>
                  <input
                    type="number"
                    min={1}
                    value={licAmount}
                    onChange={(e) => setLicAmount(e.target.value)}
                    placeholder={licMode === 'monthly' ? 'Required' : '3000'}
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
