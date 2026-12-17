import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  Edit3,
  History,
  Lock,
  Percent,
  PieChart,
  Plus,
  Receipt,
  Users,
} from 'lucide-react';
import { CompletedBill } from '../../types/billing';
import { ManagedProduct } from '../../types/inventory';
import { MoneyFlowBusinessBucket } from '../../types/moneyFlow';
import {
  DistributionPeriodType,
  PartnerBusinessBucket,
  PartnerLedgerEntryType,
  PartnerLedgerPaymentMode,
  PartnerProfile,
  PartnerType,
} from '../../types/partner';
import { formatCurrency } from '../../utils/billing';
import { toIsoDateOnly } from '../../utils/licenceLogic';
import {
  PARTNER_LEDGER_TYPE_LABELS,
  PARTNER_PAYMENT_MODES,
  addPartnerToBucket,
  cancelPartnerLedgerEntry,
  computeEffectivePartnerShares,
  computePartnerPeriodProfitSharing,
  exportPartnerStatementPdf,
  markPeriodAsDistributed,
  recordPartnerLedgerEntry,
  setPartnerShareModeInBucket,
  updatePartnerInBucket,
} from '../../utils/partnerLogic';

type PartnerTab = 'partners' | 'ledger' | 'profit_sharing' | 'history';

interface PartnerModuleProps {
  businessId: string;
  businessName: string;
  isWithGst: boolean;
  partnerBucket: PartnerBusinessBucket;
  moneyFlowBucket: MoneyFlowBusinessBucket;
  invoices: CompletedBill[];
  items: ManagedProduct[];
  writable: boolean;
  readOnlyReason?: string;
  actorName: string;
  onUpdateBuckets: (
    nextPartnerBucket: PartnerBusinessBucket,
    nextMoneyFlowBucket?: MoneyFlowBusinessBucket,
    message?: string,
  ) => void;
}

export const PartnerModule: React.FC<PartnerModuleProps> = ({
  businessId,
  businessName,
  isWithGst,
  partnerBucket,
  moneyFlowBucket,
  invoices,
  items,
  writable,
  readOnlyReason,
  actorName,
  onUpdateBuckets,
}) => {
  const today = toIsoDateOnly(new Date());
  const currentMonth = today.slice(0, 7);
  const currentYear = today.slice(0, 4);

  const [activeTab, setActiveTab] = useState<PartnerTab>('partners');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const shareInfo = useMemo(
    () =>
      computeEffectivePartnerShares(
        partnerBucket.partners,
        partnerBucket.shareMode,
      ),
    [partnerBucket.partners, partnerBucket.shareMode],
  );

  // Add Partner state
  const [pName, setPName] = useState<string>('');
  const [pPhone, setPPhone] = useState<string>('');
  const [pType, setPType] = useState<PartnerType>('investor');
  const [pCapital, setPCapital] = useState<string>('0');
  const [pManualShare, setPManualShare] = useState<string>('50');
  const [pMonthlySalary, setPMonthlySalary] = useState<string>('0');
  const [pEffectiveDate, setPEffectiveDate] = useState<string>(today);

  // Edit Partner Modal
  const [editTarget, setEditTarget] = useState<PartnerProfile | null>(null);
  const [eName, setEName] = useState<string>('');
  const [ePhone, setEPhone] = useState<string>('');
  const [eType, setEType] = useState<PartnerType>('investor');
  const [eCapital, setECapital] = useState<string>('0');
  const [eManualShare, setEManualShare] = useState<string>('0');
  const [eSalary, setESalary] = useState<string>('0');
  const [eActive, setEActive] = useState<boolean>(true);
  const [eEffectiveDate, setEEffectiveDate] = useState<string>(today);
  const [eReason, setEReason] = useState<string>('');

  // Partner Ledger Entry Form
  const activePartners = useMemo(
    () => partnerBucket.partners.filter((p) => p.active),
    [partnerBucket.partners],
  );
  const activeMfAccounts = useMemo(
    () => moneyFlowBucket.accounts.filter((a) => a.active),
    [moneyFlowBucket.accounts],
  );
  const cashAccounts = useMemo(
    () => activeMfAccounts.filter((a) => a.type === 'cash'),
    [activeMfAccounts],
  );
  const bankAccounts = useMemo(
    () => activeMfAccounts.filter((a) => a.type === 'bank'),
    [activeMfAccounts],
  );

  const [leDate, setLeDate] = useState<string>(today);
  const [lePartnerId, setLePartnerId] = useState<string>(
    () => activePartners[0]?.id ?? '',
  );
  const [leType, setLeType] = useState<PartnerLedgerEntryType>('capital_in');
  const [leAmount, setLeAmount] = useState<string>('');
  const [leMode, setLeMode] = useState<PartnerLedgerPaymentMode>(
    'Transfer to company account',
  );
  const [leAccountId, setLeAccountId] = useState<string>(
    () => bankAccounts[0]?.id ?? activeMfAccounts[0]?.id ?? '',
  );
  const [leReference, setLeReference] = useState<string>('');
  const [lePurpose, setLePurpose] = useState<string>('');
  const [leNote, setLeNote] = useState<string>('');

  // Cancel Ledger Entry modal
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');

  // Profit Sharing period selector
  const [periodType, setPeriodType] = useState<DistributionPeriodType>('monthly');
  const [monthKey, setMonthKey] = useState<string>(currentMonth);
  const [yearKey, setYearKey] = useState<string>(currentYear);
  const [distNote, setDistNote] = useState<string>('');

  const periodKey = periodType === 'monthly' ? monthKey : yearKey;
  const periodCalc = useMemo(
    () =>
      computePartnerPeriodProfitSharing({
        partnerBucket,
        moneyFlowBucket,
        invoices,
        items,
        periodType,
        periodKey,
      }),
    [invoices, items, moneyFlowBucket, partnerBucket, periodKey, periodType],
  );

  const effectiveLedgerPartnerId = activePartners.some((p) => p.id === lePartnerId)
    ? lePartnerId
    : activePartners[0]?.id ?? '';

  const filteredAccountsForMode = leMode === 'Cash' ? cashAccounts : bankAccounts;
  const effectiveLedgerAccountId = filteredAccountsForMode.some((a) => a.id === leAccountId)
    ? leAccountId
    : filteredAccountsForMode[0]?.id ?? '';

  const runPartnerMutation = (
    fn: () => {
      partnerBucket: PartnerBusinessBucket;
      moneyFlowBucket?: MoneyFlowBusinessBucket;
    },
    msg: string,
  ) => {
    if (!writable) {
      setErrorMsg(readOnlyReason || 'Partner module is read-only.');
      return false;
    }
    setErrorMsg('');
    try {
      const res = fn();
      onUpdateBuckets(res.partnerBucket, res.moneyFlowBucket, msg);
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save Partner update.');
      return false;
    }
  };

  return (
    <div
      data-testid="partner-module"
      className="max-w-[1600px] mx-auto px-3 sm:px-5 py-4 space-y-4"
    >
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-indigo-700" aria-hidden="true" />
              <span>Partners &amp; Profit Sharing</span>
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-bold">
              {businessName} ({isWithGst ? 'With GST' : 'Without GST'})
            </span>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold">
              Admin Only · No Partner Logins
            </span>
            {!writable && (
              <span
                data-testid="partner-readonly-pill"
                className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-bold"
              >
                Read-Only Mode
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Track Investor &amp; Working partners, capital &amp; share % ratios, Money Flow-linked
            ledger entries, and closed monthly/yearly profit distributions.
          </p>
        </div>

        {/* Switchable Share Mode */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div
            data-testid="partner-share-mode-switch"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200"
          >
            <button
              type="button"
              data-testid="share-mode-capital-btn"
              disabled={!writable}
              onClick={() =>
                runPartnerMutation(
                  () => ({
                    partnerBucket: setPartnerShareModeInBucket(
                      partnerBucket,
                      'capital_ratio',
                      actorName,
                    ),
                  }),
                  'Switched share mode to Capital Ratio.',
                )
              }
              className={`h-7 px-2.5 rounded-md font-semibold cursor-pointer ${
                partnerBucket.shareMode === 'capital_ratio'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Capital Ratio %
            </button>
            <button
              type="button"
              data-testid="share-mode-manual-btn"
              disabled={!writable}
              onClick={() =>
                runPartnerMutation(
                  () => ({
                    partnerBucket: setPartnerShareModeInBucket(
                      partnerBucket,
                      'manual',
                      actorName,
                    ),
                  }),
                  'Switched share mode to Manual %.',
                )
              }
              className={`h-7 px-2.5 rounded-md font-semibold cursor-pointer ${
                partnerBucket.shareMode === 'manual'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Manual %
            </button>
          </div>

          <span
            data-testid="partner-share-total-badge"
            className={`h-8 px-2.5 rounded-lg border font-mono font-bold inline-flex items-center gap-1 ${
              shareInfo.valid
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <Percent className="w-3.5 h-3.5" />
            <span>Total: {shareInfo.totalPercent.toFixed(2)}%</span>
          </span>
        </div>
      </div>

      {!writable && (
        <div
          data-testid="partner-readonly-banner"
          className="px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            {readOnlyReason || 'Partner + Money Flow add-on expired.'} Statements and reports remain
            viewable and PDF-exportable; edits and new entries are disabled.
          </span>
        </div>
      )}

      {!shareInfo.valid && partnerBucket.partners.length > 0 && (
        <div
          data-testid="partner-share-warning"
          className="px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>{shareInfo.warning}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold"
        >
          {errorMsg}
        </div>
      )}

      {/* Sub-navigation */}
      <nav
        aria-label="Partner module sections"
        className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1.5 text-xs"
      >
        {(
          [
            { id: 'partners', label: `Partners (${partnerBucket.partners.length})`, icon: Users },
            { id: 'ledger', label: `Partner Ledger (${partnerBucket.ledger.length})`, icon: Receipt },
            { id: 'profit_sharing', label: 'Profit Sharing & Statements', icon: PieChart },
            { id: 'history', label: `Capital & Share History (${partnerBucket.history.length})`, icon: History },
          ] as {
            id: PartnerTab;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
          }[]
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              data-testid={`partner-tab-${t.id}`}
              onClick={() => {
                setErrorMsg('');
                setActiveTab(t.id);
              }}
              className={`h-8 px-3 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* 1. PARTNERS TAB */}
      {activeTab === 'partners' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = runPartnerMutation(() => {
                const { nextBucket } = addPartnerToBucket(partnerBucket, {
                  name: pName,
                  phone: pPhone,
                  type: pType,
                  capitalContributed: Number(pCapital || 0),
                  manualSharePercent: Number(pManualShare || 0),
                  monthlySalary: pType === 'working' ? Number(pMonthlySalary || 0) : 0,
                  effectiveDate: pEffectiveDate,
                  actor: actorName,
                });
                return { partnerBucket: nextBucket };
              }, `Added partner "${pName.trim()}".`);
              if (ok) {
                setPName('');
                setPPhone('');
                setPCapital('0');
                setPMonthlySalary('0');
              }
            }}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-indigo-700" />
              <span>Add Partner</span>
            </h2>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Partner Name *</label>
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                disabled={!writable}
                placeholder="e.g. Karthikeyan R."
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone *</label>
                <input
                  type="tel"
                  required
                  value={pPhone}
                  onChange={(e) => setPPhone(e.target.value)}
                  disabled={!writable}
                  placeholder="98400xxxxx"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Type</label>
                <select
                  value={pType}
                  onChange={(e) => setPType(e.target.value as PartnerType)}
                  disabled={!writable}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="investor">Investor-only</option>
                  <option value="working">Working partner</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Capital Contributed (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={pCapital}
                  onChange={(e) => setPCapital(e.target.value)}
                  disabled={!writable}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Manual Share %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={pManualShare}
                  onChange={(e) => setPManualShare(e.target.value)}
                  disabled={!writable}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Monthly Salary {pType === 'investor' ? '(Working only)' : '(INR)'}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={pType === 'working' ? pMonthlySalary : '0'}
                  onChange={(e) => setPMonthlySalary(e.target.value)}
                  disabled={!writable || pType === 'investor'}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Effective Date</label>
                <input
                  type="date"
                  value={pEffectiveDate}
                  onChange={(e) => setPEffectiveDate(e.target.value)}
                  disabled={!writable}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={!writable}
              className="w-full h-9 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 text-white font-bold cursor-pointer"
            >
              Add Partner
            </button>
          </form>

          <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Partners ({partnerBucket.partners.length})
              </h2>
              <span className="text-[11px] text-slate-500">
                Mode:{' '}
                <strong>
                  {partnerBucket.shareMode === 'capital_ratio'
                    ? 'Amount-based (Capital ratio)'
                    : 'Manual %'}
                </strong>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Partner</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3 text-right">Capital</th>
                    <th className="py-2 px-3 text-right">Share %</th>
                    <th className="py-2 px-3 text-right">Monthly Salary</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {partnerBucket.partners.map((p) => {
                    const effectiveShare = shareInfo.shareByPartnerId[p.id] ?? 0;
                    return (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4">
                          <div className="font-bold text-slate-900">{p.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">{p.phone}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                              p.type === 'working'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {p.type === 'working' ? 'Working' : 'Investor-only'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {formatCurrency(p.capitalContributed)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-700">
                          {effectiveShare.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {p.type === 'working' ? formatCurrency(p.monthlySalary) : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              p.active
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {p.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {writable && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditTarget(p);
                                setEName(p.name);
                                setEPhone(p.phone);
                                setEType(p.type);
                                setECapital(String(p.capitalContributed));
                                setEManualShare(String(p.manualSharePercent));
                                setESalary(String(p.monthlySalary));
                                setEActive(p.active);
                                setEEffectiveDate(today);
                                setEReason('');
                              }}
                              className="h-7 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {partnerBucket.partners.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No partners configured yet for {businessName}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* 2. PARTNER LEDGER TAB (auto-posts into Money Flow) */}
      {activeTab === 'ledger' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = runPartnerMutation(() => {
                const res = recordPartnerLedgerEntry(partnerBucket, moneyFlowBucket, {
                  date: leDate,
                  partnerId: effectiveLedgerPartnerId,
                  type: leType,
                  amount: Number(leAmount),
                  mode: leMode,
                  accountId: effectiveLedgerAccountId,
                  reference: leReference,
                  purpose: lePurpose,
                  note: leNote,
                  actor: actorName,
                });
                return {
                  partnerBucket: res.nextPartnerBucket,
                  moneyFlowBucket: res.nextMoneyFlowBucket,
                };
              }, 'Partner ledger entry saved & posted to Money Flow.');
              if (ok) {
                setLeAmount('');
                setLeReference('');
                setLePurpose('');
                setLeNote('');
              }
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900">
              Record Partner Entry (Auto-Posts to Money Flow)
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date *</label>
                <input
                  type="date"
                  required
                  value={leDate}
                  onChange={(e) => setLeDate(e.target.value)}
                  disabled={!writable}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Partner *</label>
                <select
                  value={effectiveLedgerPartnerId}
                  onChange={(e) => setLePartnerId(e.target.value)}
                  disabled={!writable || activePartners.length === 0}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {activePartners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.type === 'working' ? 'Working' : 'Investor'})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Entry Type *</label>
                <select
                  value={leType}
                  onChange={(e) => setLeType(e.target.value as PartnerLedgerEntryType)}
                  disabled={!writable}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {(
                    Object.keys(PARTNER_LEDGER_TYPE_LABELS) as PartnerLedgerEntryType[]
                  ).map((k) => (
                    <option key={k} value={k}>
                      {PARTNER_LEDGER_TYPE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Amount (INR) *</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={leAmount}
                  onChange={(e) => setLeAmount(e.target.value)}
                  disabled={!writable}
                  placeholder="0.00"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Mode *</label>
                <select
                  value={leMode}
                  onChange={(e) => {
                    const nextMode = e.target.value as PartnerLedgerPaymentMode;
                    setLeMode(nextMode);
                    setLeAccountId(
                      nextMode === 'Cash'
                        ? cashAccounts[0]?.id ?? ''
                        : bankAccounts[0]?.id ?? '',
                    );
                  }}
                  disabled={!writable}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {PARTNER_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Money Flow Account *
                </label>
                <select
                  value={effectiveLedgerAccountId}
                  onChange={(e) => setLeAccountId(e.target.value)}
                  disabled={!writable}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {filteredAccountsForMode.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.type.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Reference</label>
                <input
                  type="text"
                  value={leReference}
                  onChange={(e) => setLeReference(e.target.value)}
                  disabled={!writable}
                  placeholder="UTR / Cheque / Voucher #"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Purpose / Used For *
                </label>
                <input
                  type="text"
                  required
                  value={lePurpose}
                  onChange={(e) => setLePurpose(e.target.value)}
                  disabled={!writable}
                  placeholder="e.g. Store renovation / Monthly salary"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Note</label>
              <input
                type="text"
                value={leNote}
                onChange={(e) => setLeNote(e.target.value)}
                disabled={!writable}
                placeholder="Additional details"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <button
              type="submit"
              disabled={!writable || activePartners.length === 0}
              className="w-full h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white font-bold cursor-pointer"
            >
              Post Entry &amp; Update Money Flow
            </button>
          </form>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-sm text-slate-900">
              Partner Ledger ({partnerBucket.ledger.length})
            </div>
            <div className="divide-y divide-slate-100">
              {partnerBucket.ledger.map((le) => (
                <div
                  key={le.id}
                  className={`p-3 flex flex-wrap items-center justify-between gap-2 ${
                    le.status === 'Cancelled' ? 'bg-slate-50/70 text-slate-400' : ''
                  }`}
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {le.partnerName} · {PARTNER_LEDGER_TYPE_LABELS[le.type]}
                      {le.status === 'Cancelled' && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px]">
                          Cancelled
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {le.date} · {le.mode} -&gt; {le.accountName}
                      {le.reference ? ` · Ref: ${le.reference}` : ''}
                      {le.purpose ? ` · Purpose: ${le.purpose}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono font-bold ${
                        le.status === 'Cancelled'
                          ? 'line-through text-slate-400'
                          : le.type === 'capital_in'
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                      }`}
                    >
                      {le.type === 'capital_in' ? '+' : '-'}
                      {formatCurrency(le.amount)}
                    </span>
                    {le.status === 'Active' && writable && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTargetId(le.id);
                          setCancelReason('');
                        }}
                        className="h-7 px-2 rounded border border-rose-300 bg-rose-50 text-rose-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Ban className="w-3 h-3" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {partnerBucket.ledger.length === 0 && (
                <div className="p-8 text-center text-slate-500">
                  No partner ledger entries recorded yet.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* 3. PROFIT SHARING & STATEMENTS TAB */}
      {activeTab === 'profit_sharing' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Period Type</label>
              <select
                value={periodType}
                onChange={(e) => setPeriodType(e.target.value as DistributionPeriodType)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            {periodType === 'monthly' ? (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Month</label>
                <input
                  type="month"
                  value={monthKey}
                  onChange={(e) => setMonthKey(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            ) : (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Year</label>
                <input
                  type="number"
                  min={2020}
                  max={2099}
                  value={yearKey}
                  onChange={(e) => setYearKey(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-300 font-mono w-28"
                />
              </div>
            )}

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="export-partner-statement-pdf-btn"
                onClick={() =>
                  exportPartnerStatementPdf({
                    businessName,
                    calculation: periodCalc,
                    ledgerEntries: partnerBucket.ledger.filter(
                      (l) => l.date >= periodCalc.fromDate && l.date <= periodCalc.toDate,
                    ),
                    fileName: `partner-statement-${businessId}-${periodCalc.periodKey}.pdf`,
                  })
                }
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-rose-700" />
                <span>Partner Statement PDF</span>
              </button>

              {periodCalc.isClosedSnapshot ? (
                <span
                  data-testid="period-distributed-badge"
                  className="h-9 px-3 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold inline-flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    Distributed &amp; Closed ({periodCalc.closedSnapshot?.distributedAt.slice(0, 10)})
                  </span>
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="mark-period-distributed-btn"
                  disabled={!writable || !periodCalc.shareTotalValid}
                  onClick={() =>
                    runPartnerMutation(
                      () => ({
                        partnerBucket: markPeriodAsDistributed(partnerBucket, periodCalc, {
                          actor: actorName,
                          note: distNote,
                        }),
                      }),
                      `Marked period ${periodCalc.periodKey} as distributed & closed.`,
                    )
                  }
                  className="h-9 px-3.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark as Distributed</span>
                </button>
              )}
            </div>
          </div>

          {!periodCalc.isClosedSnapshot && writable && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex items-center gap-2">
              <span className="font-semibold text-slate-600">Distribution note (optional):</span>
              <input
                type="text"
                value={distNote}
                onChange={(e) => setDistNote(e.target.value)}
                placeholder="e.g. Approved in monthly partner review"
                className="flex-1 h-8 px-2.5 rounded border border-slate-300"
              />
            </div>
          )}

          {/* Net Profit Formula Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Sales Profit (from Sales Report)</div>
              <div className="text-base font-mono font-extrabold text-emerald-700 mt-0.5">
                {formatCurrency(periodCalc.salesProfit)}
              </div>
              <div className="text-[10.5px] text-slate-400 font-mono">
                Rev {formatCurrency(periodCalc.salesRevenue)} - COGS{' '}
                {formatCurrency(periodCalc.salesCogs)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Money Flow Expenses</div>
              <div className="text-base font-mono font-extrabold text-rose-700 mt-0.5">
                -{formatCurrency(periodCalc.expenses)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Partner Salaries</div>
              <div className="text-base font-mono font-extrabold text-rose-700 mt-0.5">
                -{formatCurrency(periodCalc.partnerSalaries)}
              </div>
            </div>
            <div className="bg-white border border-indigo-200 rounded-xl p-3 col-span-2 lg:col-span-2">
              <div className="text-[11px] text-indigo-800 font-semibold">
                Net Profit = Sales Profit - Expenses - Partner Salaries
              </div>
              <div
                className={`text-lg font-mono font-extrabold mt-0.5 ${
                  periodCalc.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatCurrency(periodCalc.netProfit)}
              </div>
            </div>
          </div>

          {/* Per-Partner Statement Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-sm text-slate-900">
              Per-Partner Statement ({periodCalc.periodKey})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Partner</th>
                    <th className="py-2 px-3 text-right">Capital</th>
                    <th className="py-2 px-3 text-right">Share %</th>
                    <th className="py-2 px-3 text-right">Salary Due</th>
                    <th className="py-2 px-3 text-right">Share Due</th>
                    <th className="py-2 px-3 text-right">Paid (Period)</th>
                    <th className="py-2 px-4 text-right">Balance Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {periodCalc.lines.map((l) => (
                    <tr key={l.partnerId}>
                      <td className="py-2.5 px-4 font-bold text-slate-900">
                        {l.partnerName}{' '}
                        <span className="text-[10.5px] font-normal text-slate-500">
                          ({l.partnerType === 'working' ? 'Working' : 'Investor'})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {formatCurrency(l.capitalContributed)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-700">
                        {l.sharePercent.toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {formatCurrency(l.salaryDue)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                        {formatCurrency(l.shareDue)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {formatCurrency(l.totalPaidOut)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-extrabold ${
                          l.balancePayable >= 0 ? 'text-slate-900' : 'text-rose-700'
                        }`}
                      >
                        {formatCurrency(l.balancePayable)}
                      </td>
                    </tr>
                  ))}
                  {periodCalc.lines.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        Add active partners to view profit-sharing statement.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Closed / Past Distributions */}
          {partnerBucket.distributions.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <h3 className="text-sm font-bold text-slate-900">
                Closed Distributions (Immutable Snapshots)
              </h3>
              <div className="divide-y divide-slate-100">
                {partnerBucket.distributions.map((d) => (
                  <div key={d.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{d.periodKey}</span>{' '}
                      <span className="text-slate-500">
                        ({d.periodType}) · Closed {d.distributedAt.slice(0, 10)} by {d.distributedBy}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-emerald-700">
                      Net Profit: {formatCurrency(d.netProfit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. CAPITAL & SHARE HISTORY TAB */}
      {activeTab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
          <h2 className="text-sm font-bold text-slate-900">
            Effective-Dated Capital &amp; Share % History ({partnerBucket.history.length})
          </h2>
          <p className="text-[11px] text-slate-500">
            All capital, share %, salary, and mode changes keep an effective date; closed past
            distributions never recalculate.
          </p>
          <div className="divide-y divide-slate-100">
            {partnerBucket.history.map((h) => (
              <div key={h.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-indigo-700 mr-2">
                    Eff: {h.effectiveDate}
                  </span>
                  <span className="font-bold text-slate-900">{h.partnerName}</span> ·{' '}
                  <span className="uppercase text-[10.5px] font-semibold text-slate-500">
                    {h.field}
                  </span>
                  : {h.previousValue} -&gt; <strong>{h.nextValue}</strong>
                  {h.reason && <span className="text-slate-500"> · {h.reason}</span>}
                </div>
                <span className="font-mono text-[10.5px] text-slate-400">
                  {h.changedBy} · {h.changedAt.slice(0, 10)}
                </span>
              </div>
            ))}
            {partnerBucket.history.length === 0 && (
              <div className="py-6 text-center text-slate-500">No history entries yet.</div>
            )}
          </div>
        </div>
      )}

      {/* EDIT PARTNER MODAL */}
      {editTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = runPartnerMutation(
                () => ({
                  partnerBucket: updatePartnerInBucket(partnerBucket, {
                    partnerId: editTarget.id,
                    name: eName,
                    phone: ePhone,
                    type: eType,
                    capitalContributed: Number(eCapital || 0),
                    manualSharePercent: Number(eManualShare || 0),
                    monthlySalary: eType === 'working' ? Number(eSalary || 0) : 0,
                    active: eActive,
                    effectiveDate: eEffectiveDate,
                    reason: eReason,
                    actor: actorName,
                  }),
                }),
                'Partner profile updated (history recorded).',
              );
              if (ok) setEditTarget(null);
            }}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">Edit Partner: {editTarget.name}</h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={eName}
                onChange={(e) => setEName(e.target.value)}
                placeholder="Name"
                className="h-9 px-3 rounded-lg border border-slate-300"
              />
              <input
                type="tel"
                required
                value={ePhone}
                onChange={(e) => setEPhone(e.target.value)}
                placeholder="Phone"
                className="h-9 px-3 rounded-lg border border-slate-300 font-mono"
              />
              <select
                value={eType}
                onChange={(e) => setEType(e.target.value as PartnerType)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="investor">Investor-only</option>
                <option value="working">Working partner</option>
              </select>
              <label className="inline-flex items-center gap-2 px-2">
                <input
                  type="checkbox"
                  checked={eActive}
                  onChange={(e) => setEActive(e.target.checked)}
                />
                <span className="font-semibold">Active</span>
              </label>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Capital Contributed
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={eCapital}
                  onChange={(e) => setECapital(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Manual Share %
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={eManualShare}
                  onChange={(e) => setEManualShare(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Monthly Salary
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={eType === 'working' ? eSalary : '0'}
                  onChange={(e) => setESalary(e.target.value)}
                  disabled={eType === 'investor'}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  Effective Date *
                </label>
                <input
                  type="date"
                  required
                  value={eEffectiveDate}
                  onChange={(e) => setEEffectiveDate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                Reason for Change *
              </label>
              <input
                type="text"
                required
                value={eReason}
                onChange={(e) => setEReason(e.target.value)}
                placeholder="e.g. Revised capital agreement"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
              >
                Save Update
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CANCEL PARTNER LEDGER ENTRY MODAL */}
      {cancelTargetId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = runPartnerMutation(() => {
                const res = cancelPartnerLedgerEntry(partnerBucket, moneyFlowBucket, {
                  entryId: cancelTargetId,
                  actor: actorName,
                  reason: cancelReason,
                });
                return {
                  partnerBucket: res.nextPartnerBucket,
                  moneyFlowBucket: res.nextMoneyFlowBucket,
                };
              }, 'Cancelled partner entry & linked Money Flow movement.');
              if (ok) setCancelTargetId(null);
            }}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-bold text-rose-900">
              Cancel Partner Ledger Entry
            </h3>
            <p className="text-slate-600">
              Cancelling reverses any capital balance impact and cancels the linked Money Flow
              cash/bank entry while preserving audit history.
            </p>
            <input
              type="text"
              required
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Cancellation reason *"
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelTargetId(null)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white cursor-pointer"
              >
                Keep Active
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-rose-700 text-white font-bold cursor-pointer"
              >
                Confirm Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
