import React, { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Plus, Store, Trash2, X } from 'lucide-react';
import { ADDONS_CATALOG, DEFAULT_STORE_ADDONS } from '../../data/platformSeed';
import { BusinessPresetType, InvoiceFormat, InvoiceLanguage } from '../../types/adminSettings';
import { BillingMode } from '../../types/billing';
import {
  AddonId,
  BusinessAccessScope,
  LicenceMode,
  PlatformState,
  StoreRecord,
} from '../../types/platform';
import {
  addDaysToDateStr,
  addMonthsToDateStr,
  addYearsToDateStr,
  isTrialAllowedForOwner,
  toIsoDateOnly,
} from '../../utils/licenceLogic';
import { createStoreFromWizard } from '../../services/platformStore';

interface NewShopWizardModalProps {
  isOpen: boolean;
  platformState: PlatformState;
  actorEmail: string;
  onClose: () => void;
  onCreated: (nextState: PlatformState, createdStore: StoreRecord) => void;
}

const BILLING_MODE_OPTIONS: { id: BillingMode; label: string }[] = [
  { id: 'touch', label: 'Touch POS' },
  { id: 'machine', label: 'Machine Keypad' },
  { id: 'normal', label: 'Normal Search' },
  { id: 'scan', label: 'Barcode Scan' },
];

export const NewShopWizardModal: React.FC<NewShopWizardModalProps> = ({
  isOpen,
  platformState,
  actorEmail,
  onClose,
  onCreated,
}) => {
  const today = useMemo(() => toIsoDateOnly(new Date()), []);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Shop & Owner
  const [companyName, setCompanyName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [shopType, setShopType] = useState('Retail & POS');
  const [fieldPack, setFieldPack] = useState('Standard POS');
  const [presetType, setPresetType] = useState<BusinessPresetType>('retail');
  const [branchMode, setBranchMode] = useState<'new_group' | 'existing_group'>('new_group');
  const [selectedOwnerGroupId, setSelectedOwnerGroupId] = useState<string>(
    () => platformState.ownerGroups[0]?.id ?? '',
  );

  // Step 2: Plan & Dates
  const [planMode, setPlanMode] = useState<LicenceMode>('yearly');
  const [startDate, setStartDate] = useState(today);
  const [amountInput, setAmountInput] = useState('3000');
  const [compReason, setCompReason] = useState('demo');
  const [compNoExpiry, setCompNoExpiry] = useState(false);
  const [compEndDate, setCompEndDate] = useState(addMonthsToDateStr(today, 3));
  const [paymentRef, setPaymentRef] = useState('');

  // Step 3: Business Names, Add-ons, Modes & Template
  const [biz1Name, setBiz1Name] = useState('');
  const [biz1GstType, setBiz1GstType] = useState<'with_gst' | 'without_gst'>('with_gst');
  const [biz1Gstin, setBiz1Gstin] = useState('');
  const [hasBiz2, setHasBiz2] = useState(false);
  const [biz2Name, setBiz2Name] = useState('');
  const [biz2GstType, setBiz2GstType] = useState<'with_gst' | 'without_gst'>('without_gst');
  const [biz2Gstin, setBiz2Gstin] = useState('');
  const [enabledAddons, setEnabledAddons] = useState<AddonId[]>(DEFAULT_STORE_ADDONS);
  const [allowedModes, setAllowedModes] = useState<BillingMode[]>([
    'normal',
    'scan',
    'touch',
    'machine',
  ]);
  const [templateFormat, setTemplateFormat] = useState<InvoiceFormat>('thermal80');
  const [templateLanguage, setTemplateLanguage] = useState<InvoiceLanguage>('en');

  // Step 4: Users
  const [users, setUsers] = useState<
    {
      name: string;
      email: string;
      role: 'admin' | 'cashier';
      businessAccess: BusinessAccessScope;
      allowedBillingModes?: BillingMode[];
    }[]
  >([
    {
      name: '',
      email: '',
      role: 'admin',
      businessAccess: 'both',
      allowedBillingModes: ['normal', 'scan', 'touch', 'machine'],
    },
    {
      name: '',
      email: '',
      role: 'cashier',
      businessAccess: 'business_1',
      allowedBillingModes: ['normal', 'scan', 'touch', 'machine'],
    },
  ]);

  if (!isOpen) return null;

  const autoExpiryPreview = (() => {
    if (planMode === 'trial') return addDaysToDateStr(startDate, 7);
    if (planMode === 'monthly') return addMonthsToDateStr(startDate, 1);
    if (planMode === 'yearly') return addYearsToDateStr(startDate, 1);
    return compNoExpiry ? 'No Expiry' : compEndDate;
  })();

  const trialEligibility = isTrialAllowedForOwner(platformState.trialUsed, ownerEmail, ownerPhone);

  const toggleAddon = (id: AddonId) => {
    setEnabledAddons((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleBillingMode = (m: BillingMode) => {
    setAllowedModes((prev) =>
      prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m],
    );
  };

  const handleFinish = () => {
    setError(null);
    try {
      const units: { name: string; gstType: 'with_gst' | 'without_gst'; gstin?: string }[] = [
        {
          name: (biz1Name || companyName).trim(),
          gstType: biz1GstType,
          gstin: biz1GstType === 'with_gst' ? biz1Gstin.trim() : undefined,
        },
      ];
      if (hasBiz2 && biz2Name.trim()) {
        units.push({
          name: biz2Name.trim(),
          gstType: biz2GstType,
          gstin: biz2GstType === 'with_gst' ? biz2Gstin.trim() : undefined,
        });
      }

      const cleanedUsers = users
        .filter((u) => u.email.trim())
        .map((u) => ({
          ...u,
          name: u.name.trim() || u.email.split('@')[0],
          email: u.email.trim(),
        }));

      const { nextState, createdStore } = createStoreFromWizard(platformState, {
        companyName,
        ownerName: ownerName || companyName,
        ownerEmail,
        ownerPhone,
        shopType,
        fieldPack,
        presetType,
        planMode,
        startDate,
        amountInr:
          planMode === 'trial' || planMode === 'complimentary'
            ? 0
            : amountInput.trim() === ''
              ? planMode === 'yearly'
                ? 3000
                : 0
              : Math.max(0, parseFloat(amountInput) || 0),
        complimentaryReason: planMode === 'complimentary' ? compReason : undefined,
        complimentaryEndDate: planMode === 'complimentary' && !compNoExpiry ? compEndDate : null,
        complimentaryNoExpiry: planMode === 'complimentary' ? compNoExpiry : false,
        paymentReference: paymentRef,
        businessUnits: units,
        enabledAddons,
        allowedBillingModes: allowedModes,
        templateSelection: {
          format: templateFormat,
          language: templateLanguage,
          sharePdfStyle: templateFormat === 'a4' ? 'a4' : 'thermal',
        },
        users: cleanedUsers,
        extraUserLimit: enabledAddons.includes('extra_users') ? 3 : 0,
        existingOwnerGroupId:
          branchMode === 'existing_group' && selectedOwnerGroupId
            ? selectedOwnerGroupId
            : undefined,
        createdByEmail: actorEmail,
      });

      onCreated(nextState, createdStore);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create shop.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-shop-wizard-title"
      data-testid="new-shop-wizard-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center">
              <Store className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="new-shop-wizard-title" className="text-sm font-bold text-slate-900">
                New Shop Onboarding Wizard
              </h2>
              <p className="text-[11px] text-slate-500">
                Step {step} of 4 · Provision licence, business names, add-ons, and login access
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wizard"
            className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-5 py-2.5 border-b border-slate-100 grid grid-cols-4 gap-2 bg-white text-[11px] font-semibold">
          {[
            { n: 1, label: '1. Shop & Owner' },
            { n: 2, label: '2. Plan & Licence' },
            { n: 3, label: '3. Businesses & Add-ons' },
            { n: 4, label: '4. Users & Roles' },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={() => setStep(s.n as 1 | 2 | 3 | 4)}
              className={`px-2 py-1.5 rounded-lg text-center cursor-pointer ${
                step === s.n
                  ? 'bg-blue-700 text-white'
                  : step > s.n
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-slate-100 text-slate-500'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto ks-scroll-y flex-1 space-y-4 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800 font-medium"
            >
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              {platformState.ownerGroups.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <div className="font-bold text-slate-900">Owner Group Assignment</div>
                  <div className="flex flex-wrap gap-3">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="wizard-branch-mode"
                        checked={branchMode === 'new_group'}
                        onChange={() => setBranchMode('new_group')}
                      />
                      <span>New standalone shop / owner group</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="wizard-branch-mode"
                        data-testid="wizard-existing-group-radio"
                        checked={branchMode === 'existing_group'}
                        onChange={() => {
                          setBranchMode('existing_group');
                          const grp =
                            platformState.ownerGroups.find((g) => g.id === selectedOwnerGroupId) ??
                            platformState.ownerGroups[0];
                          if (grp) {
                            setSelectedOwnerGroupId(grp.id);
                            if (grp.ownerEmails[0]) setOwnerEmail(grp.ownerEmails[0]);
                          }
                        }}
                      />
                      <span className="font-semibold text-blue-900">
                        Add as a branch of an existing owner group
                      </span>
                    </label>
                  </div>

                  {branchMode === 'existing_group' && (
                    <select
                      data-testid="wizard-existing-group-select"
                      value={selectedOwnerGroupId}
                      onChange={(e) => {
                        setSelectedOwnerGroupId(e.target.value);
                        const grp = platformState.ownerGroups.find((g) => g.id === e.target.value);
                        if (grp?.ownerEmails[0]) setOwnerEmail(grp.ownerEmails[0]);
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-blue-200 bg-white"
                    >
                      {platformState.ownerGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.ownerEmails.join(', ')} · {g.storeIds.length} store(s))
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Company / Shop Name *</label>
                <input
                  type="text"
                  data-testid="wizard-company-name"
                  value={companyName}
                  onChange={(e) => {
                    setCompanyName(e.target.value);
                    if (!biz1Name) setBiz1Name(e.target.value);
                  }}
                  placeholder="e.g. Trichy Hardware Hub"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Owner Name</label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="e.g. Ramesh K."
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Owner Gmail *</label>
                <input
                  type="email"
                  data-testid="wizard-owner-email"
                  value={ownerEmail}
                  onChange={(e) => {
                    setOwnerEmail(e.target.value);
                    if (users[0] && !users[0].email) {
                      setUsers((prev) =>
                        prev.map((u, idx) =>
                          idx === 0 ? { ...u, email: e.target.value, name: ownerName || companyName } : u,
                        ),
                      );
                    }
                  }}
                  placeholder="owner@gmail.com"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone *</label>
                <input
                  type="tel"
                  data-testid="wizard-owner-phone"
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  placeholder="9840012345"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Shop Type</label>
                <input
                  type="text"
                  value={shopType}
                  onChange={(e) => setShopType(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Field Pack</label>
                <input
                  type="text"
                  value={fieldPack}
                  onChange={(e) => setFieldPack(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Business Type Preset</label>
                <select
                  value={presetType}
                  onChange={(e) => setPresetType(e.target.value as BusinessPresetType)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="computer_shop">Computer Shop / Electronics</option>
                  <option value="retail">Retail / Supermart</option>
                  <option value="restaurant">Restaurant / Hotel</option>
                </select>
              </div>
            </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'trial', title: '7-Day Trial', sub: 'Free (1x per owner)' },
                    { id: 'yearly', title: 'Yearly Plan', sub: 'Default ₹3,000' },
                    { id: 'monthly', title: 'Monthly Plan', sub: 'Custom INR price' },
                    { id: 'complimentary', title: 'Complimentary', sub: 'Demo / Partner' },
                  ] as { id: LicenceMode; title: string; sub: string }[]
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`wizard-plan-${p.id}`}
                    onClick={() => {
                      setPlanMode(p.id);
                      if (p.id === 'yearly') setAmountInput('3000');
                      else if (p.id === 'monthly') setAmountInput('');
                      else setAmountInput('0');
                    }}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      planMode === p.id
                        ? 'border-blue-600 bg-blue-50 text-blue-950'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold">{p.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{p.sub}</div>
                  </button>
                ))}
              </div>

              {planMode === 'trial' && !trialEligibility.allowed && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 font-medium">
                  {trialEligibility.reason} Choose Yearly or Monthly instead.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Auto Expiry Date
                  </label>
                  <div className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center font-mono font-bold text-slate-900">
                    {autoExpiryPreview}
                  </div>
                </div>
                {(planMode === 'yearly' || planMode === 'monthly') && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Amount (INR · Any Manual Value / 0)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder={planMode === 'monthly' ? 'Enter any INR (0+)' : '3000'}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>
                )}
              </div>

              {planMode === 'complimentary' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Reason *</label>
                    <select
                      value={compReason}
                      onChange={(e) => setCompReason(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="demo">demo</option>
                      <option value="internal">internal</option>
                      <option value="partner">partner</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 pt-5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={compNoExpiry}
                      onChange={(e) => setCompNoExpiry(e.target.checked)}
                    />
                    <span className="font-semibold">No expiry</span>
                  </label>
                  {!compNoExpiry && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">End Date</label>
                      <input
                        type="date"
                        value={compEndDate}
                        onChange={(e) => setCompEndDate(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-300"
                      />
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Reference</label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="UPI / NEFT Ref (optional)"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              {/* Business Names */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-slate-900">
                    Business Names (Base 2 included · 3rd+ via Store Detail Add-on)
                  </div>
                  <button
                    type="button"
                    onClick={() => setHasBiz2((v) => !v)}
                    className="h-7 px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{hasBiz2 ? 'Remove Business 2' : 'Add Business Name 2'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={biz1Name}
                    onChange={(e) => setBiz1Name(e.target.value)}
                    placeholder="Business Name 1 *"
                    className="h-9 px-2.5 rounded-lg border border-slate-300"
                  />
                  <select
                    value={biz1GstType}
                    onChange={(e) => setBiz1GstType(e.target.value as 'with_gst' | 'without_gst')}
                    className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="with_gst">With GST</option>
                    <option value="without_gst">Without GST</option>
                  </select>
                  {biz1GstType === 'with_gst' && (
                    <input
                      type="text"
                      value={biz1Gstin}
                      onChange={(e) => setBiz1Gstin(e.target.value)}
                      placeholder="GSTIN"
                      className="h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                    />
                  )}
                </div>

                {hasBiz2 && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={biz2Name}
                      onChange={(e) => setBiz2Name(e.target.value)}
                      placeholder="Business Name 2"
                      className="h-9 px-2.5 rounded-lg border border-slate-300"
                    />
                    <select
                      value={biz2GstType}
                      onChange={(e) => setBiz2GstType(e.target.value as 'with_gst' | 'without_gst')}
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="with_gst">With GST</option>
                      <option value="without_gst">Without GST</option>
                    </select>
                    {biz2GstType === 'with_gst' && (
                      <input
                        type="text"
                        value={biz2Gstin}
                        onChange={(e) => setBiz2Gstin(e.target.value)}
                        placeholder="GSTIN"
                        className="h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Add-ons (Build on process shown disabled) */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <div className="font-bold text-slate-900">
                  Add-ons / Fields (Completed selectable · Build on process disabled)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ADDONS_CATALOG.map((addon) => {
                    const isBuild = addon.status === 'build_on_process';
                    const checked = !isBuild && enabledAddons.includes(addon.id);
                    return (
                      <label
                        key={addon.id}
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
                          onChange={() => !isBuild && toggleAddon(addon.id)}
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
              </div>

              {/* Allowed Billing Modes & Single Store Template */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="font-bold text-slate-900">Allowed Billing Modes</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {BILLING_MODE_OPTIONS.map((m) => (
                      <label key={m.id} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowedModes.includes(m.id)}
                          onChange={() => toggleBillingMode(m.id)}
                        />
                        <span>{m.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="font-bold text-slate-900">
                    Fixed Store Invoice Template (1 per store)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={templateFormat}
                      onChange={(e) => setTemplateFormat(e.target.value as InvoiceFormat)}
                      className="h-8 px-2 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="a4">A4 Invoice</option>
                      <option value="thermal80">Thermal 80mm</option>
                      <option value="thermal58">Thermal 58mm</option>
                    </select>
                    <select
                      value={templateLanguage}
                      onChange={(e) => setTemplateLanguage(e.target.value as InvoiceLanguage)}
                      className="h-8 px-2 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="en">English</option>
                      <option value="ta">Tamil (தமிழ்)</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-blue-950">
                Each licence includes <strong>1 Admin + 1 Cashier free</strong>, shared across its
                business names. Assigning any Gmail below lets that Gmail sign in immediately.
              </div>

              {users.map((u, idx) => {
                const uModes = u.allowedBillingModes ?? ['normal', 'scan', 'touch', 'machine'];
                return (
                  <div
                    key={idx}
                    className="space-y-2 p-2.5 rounded-xl border border-slate-200"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={u.name}
                        onChange={(e) =>
                          setUsers((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                          )
                        }
                        placeholder="Staff Name"
                        className="sm:col-span-3 h-8 px-2.5 rounded-lg border border-slate-300"
                      />
                      <input
                        type="email"
                        value={u.email}
                        onChange={(e) =>
                          setUsers((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, email: e.target.value } : row)),
                          )
                        }
                        placeholder="Gmail ID"
                        className="sm:col-span-4 h-8 px-2.5 rounded-lg border border-slate-300"
                      />
                      <select
                        value={u.role}
                        onChange={(e) =>
                          setUsers((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, role: e.target.value as 'admin' | 'cashier' } : row,
                            ),
                          )
                        }
                        className="sm:col-span-2 h-8 px-2 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="admin">Admin</option>
                        <option value="cashier">Cashier</option>
                      </select>
                      <select
                        value={hasBiz2 ? u.businessAccess : 'business_1'}
                        disabled={!hasBiz2}
                        onChange={(e) =>
                          setUsers((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, businessAccess: e.target.value as BusinessAccessScope }
                                : row,
                            ),
                          )
                        }
                        className="sm:col-span-2 h-8 px-2 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="business_1">Business 1</option>
                        {hasBiz2 && <option value="business_2">Business 2</option>}
                        {hasBiz2 && <option value="both">Both</option>}
                      </select>
                      <button
                        type="button"
                        onClick={() => setUsers((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove user row"
                        className="sm:col-span-1 h-8 rounded-lg hover:bg-rose-50 text-rose-600 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                      <span className="font-semibold">Billing Modes (all 4 free):</span>
                      {(['normal', 'scan', 'touch', 'machine'] as BillingMode[]).map((m) => {
                        const checked = uModes.includes(m);
                        return (
                          <label key={m} className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setUsers((prev) =>
                                  prev.map((row, i) => {
                                    if (i !== idx) return row;
                                    const curr = row.allowedBillingModes ?? [
                                      'normal',
                                      'scan',
                                      'touch',
                                      'machine',
                                    ];
                                    if (checked && curr.length <= 1) return row;
                                    return {
                                      ...row,
                                      allowedBillingModes: checked
                                        ? curr.filter((x) => x !== m)
                                        : [...curr, m],
                                    };
                                  }),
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
                );
              })}

              <button
                type="button"
                onClick={() =>
                  setUsers((prev) => [
                    ...prev,
                    {
                      name: '',
                      email: '',
                      role: 'cashier',
                      businessAccess: 'business_1',
                      allowedBillingModes: ['normal', 'scan', 'touch', 'machine'],
                    },
                  ])
                }
                className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add User Row</span>
              </button>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          {step < 4 ? (
            <button
              type="button"
              data-testid="wizard-next-btn"
              onClick={() => setStep((s) => Math.min(4, s + 1) as 1 | 2 | 3 | 4)}
              className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="wizard-create-btn"
              onClick={handleFinish}
              className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Create Shop &amp; Activate Licence</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
