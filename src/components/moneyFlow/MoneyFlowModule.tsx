import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Ban,
  BarChart3,
  BookOpen,
  Building2,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderTree,
  Landmark,
  Paperclip,
  Plus,
  Receipt,
  Settings2,
  Wallet,
} from 'lucide-react';
import { CompletedBill } from '../../types/billing';
import { CustomerLedgerEntry } from '../../types/directory';
import { PurchaseBill } from '../../types/inventory';
import {
  ExpenseCategoryNode,
  ManualMoneyFlowEntry,
  MoneyFlowBusinessBucket,
  MoneyFlowPaymentMode,
} from '../../types/moneyFlow';
import { formatCurrency } from '../../utils/billing';
import { toIsoDateOnly } from '../../utils/licenceLogic';
import {
  MONEY_FLOW_PAYMENT_MODES,
  addBankAccountToBucket,
  addManualMoneyFlowEntry,
  addPaymentModeMappingRule,
  buildAccountStatement,
  buildMoneyFlowCsv,
  cancelManualMoneyFlowEntry,
  computeCashFlowPeriods,
  computeExpenseByCategory,
  computeMoneyFlowDashboard,
  createExpenseCategory,
  deriveMoneyFlowLedgerRows,
  downloadMoneyFlowCsv,
  exportMoneyFlowReportPdf,
  getCategoryBreadcrumb,
  resolveAccountForPaymentMode,
  updateAccountInBucket,
  updateExpenseCategory,
  updateManualMoneyFlowEntry,
} from '../../utils/moneyFlowLogic';

type MoneyFlowTab =
  | 'dashboard'
  | 'daybook'
  | 'statement'
  | 'money_in_out'
  | 'add_expense'
  | 'transfer'
  | 'categories'
  | 'accounts'
  | 'reports';

interface MoneyFlowModuleProps {
  businessId: string;
  businessName: string;
  isWithGst: boolean;
  bucket: MoneyFlowBusinessBucket;
  invoices: CompletedBill[];
  purchaseBills: PurchaseBill[];
  customerLedger?: CustomerLedgerEntry[];
  writable: boolean;
  readOnlyReason?: string;
  actorName: string;
  onUpdateBucket: (next: MoneyFlowBusinessBucket, message?: string) => void;
}

export const MoneyFlowModule: React.FC<MoneyFlowModuleProps> = ({
  businessId,
  businessName,
  isWithGst,
  bucket,
  invoices,
  purchaseBills,
  customerLedger = [],
  writable,
  readOnlyReason,
  actorName,
  onUpdateBucket,
}) => {
  const today = toIsoDateOnly(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;

  const [activeTab, setActiveTab] = useState<MoneyFlowTab>('dashboard');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Derived ledger & dashboard
  const ledgerRows = useMemo(
    () =>
      deriveMoneyFlowLedgerRows({
        bucket,
        invoices,
        purchaseBills,
        customerLedger,
      }),
    [bucket, invoices, purchaseBills, customerLedger],
  );

  const dashboard = useMemo(
    () => computeMoneyFlowDashboard(bucket, ledgerRows, today),
    [bucket, ledgerRows, today],
  );

  const activeAccounts = useMemo(
    () => bucket.accounts.filter((a) => a.active),
    [bucket.accounts],
  );
  const cashAccounts = useMemo(
    () => activeAccounts.filter((a) => a.type === 'cash'),
    [activeAccounts],
  );
  const bankAccounts = useMemo(
    () => activeAccounts.filter((a) => a.type === 'bank'),
    [activeAccounts],
  );
  const activeCategories = useMemo(
    () => bucket.categories.filter((c) => c.active),
    [bucket.categories],
  );

  // Day Book filters
  const [dbFromDate, setDbFromDate] = useState<string>(monthStart);
  const [dbToDate, setDbToDate] = useState<string>(today);
  const [dbKindFilter, setDbKindFilter] = useState<string>('all');
  const [dbShowCancelled, setDbShowCancelled] = useState<boolean>(true);

  const filteredDayBook = useMemo(
    () =>
      ledgerRows.filter((r) => {
        if (!dbShowCancelled && r.status === 'Cancelled') return false;
        if (dbFromDate && r.date < dbFromDate) return false;
        if (dbToDate && r.date > dbToDate) return false;
        if (dbKindFilter !== 'all' && r.kind !== dbKindFilter) return false;
        return true;
      }),
    [dbFromDate, dbKindFilter, dbShowCancelled, dbToDate, ledgerRows],
  );

  // Account Statement controls
  const [stmtAccountId, setStmtAccountId] = useState<string>(
    () => bucket.accounts[0]?.id ?? '',
  );
  const [stmtFromDate, setStmtFromDate] = useState<string>(monthStart);
  const [stmtToDate, setStmtToDate] = useState<string>(today);

  const effectiveStmtAccountId = bucket.accounts.some((a) => a.id === stmtAccountId)
    ? stmtAccountId
    : bucket.accounts[0]?.id ?? '';

  const statement = useMemo(
    () =>
      effectiveStmtAccountId
        ? buildAccountStatement(
            bucket,
            ledgerRows,
            effectiveStmtAccountId,
            stmtFromDate,
            stmtToDate,
          )
        : null,
    [bucket, effectiveStmtAccountId, ledgerRows, stmtFromDate, stmtToDate],
  );

  // Add Money In/Out form state
  const [ioDirection, setIoDirection] = useState<'money_in' | 'money_out'>('money_in');
  const [ioDate, setIoDate] = useState<string>(today);
  const [ioAmount, setIoAmount] = useState<string>('');
  const [ioAccountId, setIoAccountId] = useState<string>(() => bucket.accounts[0]?.id ?? '');
  const [ioParty, setIoParty] = useState<string>('');
  const [ioNote, setIoNote] = useState<string>('');

  // Add Expense form state
  const [expDate, setExpDate] = useState<string>(today);
  const [expAmount, setExpAmount] = useState<string>('');
  const [expCategoryId, setExpCategoryId] = useState<string>(
    () => bucket.categories[0]?.id ?? '',
  );
  const [expAccountId, setExpAccountId] = useState<string>(() => bucket.accounts[0]?.id ?? '');
  const [expNote, setExpNote] = useState<string>('');
  const [expAttachmentName, setExpAttachmentName] = useState<string>('');
  const [expAttachmentDataUrl, setExpAttachmentDataUrl] = useState<string>('');

  // Transfer form state
  const [trDate, setTrDate] = useState<string>(today);
  const [trAmount, setTrAmount] = useState<string>('');
  const [trFromId, setTrFromId] = useState<string>(
    () => cashAccounts[0]?.id ?? bucket.accounts[0]?.id ?? '',
  );
  const [trToId, setTrToId] = useState<string>(
    () => bankAccounts[0]?.id ?? bucket.accounts[1]?.id ?? '',
  );
  const [trNote, setTrNote] = useState<string>('Cash deposit / bank transfer');

  // Category creation / edit
  const [catName, setCatName] = useState<string>('');
  const [catParentId, setCatParentId] = useState<string>('');
  const [editingCat, setEditingCat] = useState<ExpenseCategoryNode | null>(null);
  const [editCatName, setEditCatName] = useState<string>('');

  // Account & Mapping form state
  const [newBankName, setNewBankName] = useState<string>('');
  const [newBankInstitution, setNewBankInstitution] = useState<string>('');
  const [newBankLast4, setNewBankLast4] = useState<string>('');
  const [newBankOpening, setNewBankOpening] = useState<string>('0');

  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editAcctName, setEditAcctName] = useState<string>('');
  const [editAcctOpening, setEditAcctOpening] = useState<string>('0');
  const [editAcctReason, setEditAcctReason] = useState<string>('');

  const [mapMode, setMapMode] = useState<MoneyFlowPaymentMode>('UPI');
  const [mapAccountId, setMapAccountId] = useState<string>(
    () => bankAccounts[0]?.id ?? '',
  );
  const [mapEffectiveFrom, setMapEffectiveFrom] = useState<string>(today);
  const [mapNote, setMapNote] = useState<string>('');

  // Reports filters
  const [repGroupBy, setRepGroupBy] = useState<'daily' | 'monthly'>('daily');
  const [repFromDate, setRepFromDate] = useState<string>(monthStart);
  const [repToDate, setRepToDate] = useState<string>(today);

  const cashFlowPeriods = useMemo(
    () => computeCashFlowPeriods(ledgerRows, repGroupBy, repFromDate, repToDate),
    [ledgerRows, repFromDate, repGroupBy, repToDate],
  );
  const expenseSummary = useMemo(
    () => computeExpenseByCategory(ledgerRows, bucket.categories, repFromDate, repToDate),
    [bucket.categories, ledgerRows, repFromDate, repToDate],
  );

  // Manual Entry Edit & Cancel Modal
  const [editEntryTarget, setEditEntryTarget] = useState<ManualMoneyFlowEntry | null>(null);
  const [editEntryDate, setEditEntryDate] = useState<string>('');
  const [editEntryAmount, setEditEntryAmount] = useState<string>('');
  const [editEntryAccountId, setEditEntryAccountId] = useState<string>('');
  const [editEntryToAccountId, setEditEntryToAccountId] = useState<string>('');
  const [editEntryCategoryId, setEditEntryCategoryId] = useState<string>('');
  const [editEntryNote, setEditEntryNote] = useState<string>('');
  const [editEntryReason, setEditEntryReason] = useState<string>('');

  const [cancelEntryTarget, setCancelEntryTarget] = useState<ManualMoneyFlowEntry | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');

  const accountNameMap = useMemo(
    () => new Map(bucket.accounts.map((a) => [a.id, a.name])),
    [bucket.accounts],
  );

  const handleRunMutation = (fn: () => MoneyFlowBusinessBucket, msg: string) => {
    if (!writable) {
      setErrorMsg(readOnlyReason || 'Money Flow is currently read-only.');
      return false;
    }
    setErrorMsg('');
    try {
      const next = fn();
      onUpdateBucket(next, msg);
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save Money Flow change.');
      return false;
    }
  };

  const handleAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExpAttachmentName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setExpAttachmentDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const openEditEntry = (entryId: string) => {
    const found = bucket.entries.find((e) => e.id === entryId);
    if (!found || !writable) return;
    setEditEntryTarget(found);
    setEditEntryDate(found.date);
    setEditEntryAmount(String(found.amount));
    setEditEntryAccountId(found.accountId);
    setEditEntryToAccountId(found.toAccountId ?? '');
    setEditEntryCategoryId(found.categoryId ?? activeCategories[0]?.id ?? '');
    setEditEntryNote(found.note);
    setEditEntryReason('');
  };

  const openCancelEntry = (entryId: string) => {
    const found = bucket.entries.find((e) => e.id === entryId);
    if (!found || !writable) return;
    setCancelEntryTarget(found);
    setCancelReason('');
  };

  const renderCategoryOptions = () => {
    const level1 = activeCategories.filter((c) => c.level === 1);
    const ordered: { node: ExpenseCategoryNode; label: string }[] = [];
    for (const c1 of level1) {
      ordered.push({ node: c1, label: c1.name });
      const level2 = activeCategories.filter((c) => c.parentId === c1.id);
      for (const c2 of level2) {
        ordered.push({ node: c2, label: `${c1.name} > ${c2.name}` });
        const level3 = activeCategories.filter((c) => c.parentId === c2.id);
        for (const c3 of level3) {
          ordered.push({ node: c3, label: `${c1.name} > ${c2.name} > ${c3.name}` });
        }
      }
    }
    return ordered;
  };
  const categoryOptions = useMemo(renderCategoryOptions, [activeCategories]);

  return (
    <div data-testid="money-flow-module" className="max-w-[1600px] mx-auto px-3 sm:px-5 py-4 space-y-4">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Wallet className="w-5 h-5 text-blue-700" aria-hidden="true" />
              <span>Money Flow</span>
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-900 text-[11px] font-bold">
              {businessName} ({isWithGst ? 'With GST' : 'Without GST'})
            </span>
            {!writable && (
              <span
                data-testid="money-flow-readonly-pill"
                className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-bold"
              >
                Read-Only Mode
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Live derived sales receipts &amp; vendor payments plus manual expenses, transfers, and
            forward-only payment mapping. Data stays strictly separated per business name.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!writable}
            onClick={() => setActiveTab('money_in_out')}
            className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Money In/Out</span>
          </button>
          <button
            type="button"
            disabled={!writable}
            onClick={() => setActiveTab('add_expense')}
            className="h-8 px-3 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Add Expense</span>
          </button>
          <button
            type="button"
            disabled={!writable}
            onClick={() => setActiveTab('transfer')}
            className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Transfer</span>
          </button>
        </div>
      </div>

      {!writable && (
        <div
          data-testid="money-flow-readonly-banner"
          className="px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            {readOnlyReason || 'Money Flow add-on expired.'} All existing balances, statements, and
            CSV/PDF exports remain viewable; creating or editing entries is disabled.
          </span>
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
        aria-label="Money Flow sections"
        className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1.5 text-xs"
      >
        {(
          [
            { id: 'dashboard', label: 'Dashboard', icon: Wallet },
            { id: 'daybook', label: 'Day Book', icon: BookOpen },
            { id: 'statement', label: 'Account Statement', icon: Landmark },
            { id: 'money_in_out', label: 'Add Money In/Out', icon: ArrowDownLeft },
            { id: 'add_expense', label: 'Add Expense', icon: Receipt },
            { id: 'transfer', label: 'Transfer', icon: ArrowLeftRight },
            { id: 'categories', label: 'Categories', icon: FolderTree },
            { id: 'accounts', label: 'Accounts & Mapping', icon: Settings2 },
            { id: 'reports', label: 'Reports & Export', icon: BarChart3 },
          ] as {
            id: MoneyFlowTab;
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
              data-testid={`mf-tab-${t.id}`}
              onClick={() => {
                setErrorMsg('');
                setActiveTab(t.id);
              }}
              className={`h-8 px-2.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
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

      {/* 1. DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div data-testid="mf-dashboard-view" className="space-y-4 text-xs">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Cash Balance</div>
              <div className="text-lg font-mono font-extrabold text-emerald-700 mt-1">
                {formatCurrency(dashboard.totalCashBalance)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">All Bank Balances</div>
              <div className="text-lg font-mono font-extrabold text-blue-700 mt-1">
                {formatCurrency(dashboard.totalBankBalance)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Total Cash + Bank</div>
              <div className="text-lg font-mono font-extrabold text-slate-900 mt-1">
                {formatCurrency(dashboard.totalLiquidBalance)}
              </div>
            </div>
            <div className="bg-white border border-emerald-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-emerald-700">Today Inflow</div>
              <div className="text-lg font-mono font-extrabold text-emerald-800 mt-1">
                +{formatCurrency(dashboard.todayInflow)}
              </div>
            </div>
            <div className="bg-white border border-rose-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-rose-700">Today Outflow</div>
              <div className="text-lg font-mono font-extrabold text-rose-800 mt-1">
                -{formatCurrency(dashboard.todayOutflow)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">Today Net</div>
              <div
                className={`text-lg font-mono font-extrabold mt-1 ${
                  dashboard.todayNet >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatCurrency(dashboard.todayNet)}
              </div>
            </div>
          </div>

          {/* Account Balance Cards */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Accounts Overview ({dashboard.accountBalances.length})
              </h2>
              <span className="text-[11px] text-slate-500">
                Derived dynamically from Sales Receipts &amp; Vendor Payments + Manual Entries
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Account</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3 text-right">Opening</th>
                    <th className="py-2 px-3 text-right">Derived Sales (+)</th>
                    <th className="py-2 px-3 text-right">Derived Vendor (-)</th>
                    <th className="py-2 px-3 text-right">Manual In/Trf (+)</th>
                    <th className="py-2 px-3 text-right">Expenses/Out/Trf (-)</th>
                    <th className="py-2 px-4 text-right">Current Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dashboard.accountBalances.map((ab) => (
                    <tr key={ab.account.id}>
                      <td className="py-2.5 px-4 font-bold text-slate-900">
                        {ab.account.name}
                        {!ab.account.active && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px]">
                            Inactive
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 uppercase text-[11px] font-semibold text-slate-600">
                        {ab.account.type}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {formatCurrency(ab.account.openingBalance)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                        +{formatCurrency(ab.derivedInflow)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-rose-700">
                        -{formatCurrency(ab.derivedOutflow)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                        +{formatCurrency(ab.manualInflow + ab.transferIn)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-rose-700">
                        -{formatCurrency(ab.manualOutflow + ab.transferOut + ab.expenseOut)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-extrabold text-slate-900">
                        {formatCurrency(ab.currentBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Day Book preview */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Recent Transactions</h2>
              <button
                type="button"
                onClick={() => setActiveTab('daybook')}
                className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
              >
                Open Full Day Book
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {ledgerRows.slice(0, 8).map((row) => (
                <div key={row.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{row.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {row.date} · {row.subtitle} · {row.reference}
                    </div>
                  </div>
                  <div
                    className={`font-mono font-bold shrink-0 ${
                      row.status === 'Cancelled'
                        ? 'line-through text-slate-400'
                        : row.kind === 'transfer'
                          ? 'text-blue-700'
                          : row.inflow > 0
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                    }`}
                  >
                    {row.kind === 'transfer'
                      ? `⇄ ${formatCurrency(row.amount)}`
                      : row.inflow > 0
                        ? `+${formatCurrency(row.inflow)}`
                        : `-${formatCurrency(row.outflow)}`}
                  </div>
                </div>
              ))}
              {ledgerRows.length === 0 && (
                <div className="px-4 py-6 text-center text-slate-500">
                  No transactions recorded yet for {businessName}.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. DAY BOOK */}
      {activeTab === 'daybook' && (
        <div data-testid="mf-daybook-view" className="bg-white border border-slate-200 rounded-xl overflow-hidden text-xs">
          <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-end gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">From Date</label>
              <input
                type="date"
                value={dbFromDate}
                onChange={(e) => setDbFromDate(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">To Date</label>
              <input
                type="date"
                value={dbToDate}
                onChange={(e) => setDbToDate(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Type</label>
              <select
                value={dbKindFilter}
                onChange={(e) => setDbKindFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="all">All Transactions</option>
                <option value="sales_receipt">Sales Receipt (Derived)</option>
                <option value="purchase_payment">Purchase Payment (Derived)</option>
                <option value="customer_receipt">Customer Receipt (Derived)</option>
                <option value="money_in">Manual Money In</option>
                <option value="money_out">Manual Money Out</option>
                <option value="expense">Expense</option>
                <option value="transfer">Transfer</option>
              </select>
            </div>
            <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
              <input
                type="checkbox"
                checked={dbShowCancelled}
                onChange={(e) => setDbShowCancelled(e.target.checked)}
              />
              <span>Show Cancelled</span>
            </label>
            <div className="ml-auto text-[11px] font-semibold text-slate-500">
              {filteredDayBook.length} rows
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-2 px-4">Date</th>
                  <th className="py-2 px-3">Source</th>
                  <th className="py-2 px-3">Description</th>
                  <th className="py-2 px-3">Account</th>
                  <th className="py-2 px-3 text-right">Inflow</th>
                  <th className="py-2 px-3 text-right">Outflow</th>
                  <th className="py-2 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDayBook.map((row) => (
                  <tr
                    key={row.id}
                    className={row.status === 'Cancelled' ? 'bg-slate-50/70 text-slate-400' : ''}
                  >
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">{row.date}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          row.sourceType === 'manual'
                            ? 'bg-indigo-50 text-indigo-800'
                            : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {row.sourceType === 'manual' ? 'Manual' : 'Derived'}
                      </span>
                      {row.status === 'Cancelled' && (
                        <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                          Cancelled
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{row.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {row.reference}
                        {row.note ? ` · ${row.note}` : ''}
                        {row.attachmentName ? ` · 📎 ${row.attachmentName}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {row.kind === 'transfer'
                        ? `${accountNameMap.get(row.accountId) || row.accountId} -> ${accountNameMap.get(row.toAccountId || '') || row.toAccountId}`
                        : accountNameMap.get(row.accountId) || row.accountId}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                      {row.kind === 'transfer'
                        ? `⇄ ${formatCurrency(row.amount)}`
                        : row.inflow > 0
                          ? `+${formatCurrency(row.inflow)}`
                          : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700">
                      {row.outflow > 0 ? `-${formatCurrency(row.outflow)}` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {row.canEditCancel ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!writable}
                            onClick={() => openEditEntry(row.sourceId)}
                            className="h-7 px-2 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            disabled={!writable}
                            onClick={() => openCancelEntry(row.sourceId)}
                            className="h-7 px-2 rounded border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-45 text-rose-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {row.sourceType === 'manual' ? 'Cancelled' : 'Derived'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredDayBook.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No matching entries for selected date range.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. ACCOUNT STATEMENT */}
      {activeTab === 'statement' && statement && (
        <div data-testid="mf-statement-view" className="space-y-3 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Account</label>
              <select
                value={effectiveStmtAccountId}
                onChange={(e) => setStmtAccountId(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
              >
                {bucket.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.type.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">From Date</label>
              <input
                type="date"
                value={stmtFromDate}
                onChange={(e) => setStmtFromDate(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">To Date</label>
              <input
                type="date"
                value={stmtToDate}
                onChange={(e) => setStmtToDate(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono"
              />
            </div>

            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const csv = buildMoneyFlowCsv(
                    ['Date', 'Reference', 'Description', 'Mode/Category', 'Credit', 'Debit', 'Running Balance'],
                    statement.rows.map((r) => [
                      r.date,
                      r.reference,
                      r.description,
                      r.modeOrCategory,
                      r.credit,
                      r.debit,
                      r.runningBalance,
                    ]),
                  );
                  downloadMoneyFlowCsv(
                    `statement-${statement.account.name.replace(/\s+/g, '-')}-${stmtFromDate}.csv`,
                    csv,
                  );
                }}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportMoneyFlowReportPdf({
                    title: `Account Statement - ${statement.account.name}`,
                    businessName,
                    subtitle: `Period: ${stmtFromDate} to ${stmtToDate} | Opening: ₹${statement.openingBalanceAsOfFrom.toFixed(2)} | Closing: ₹${statement.closingBalance.toFixed(2)}`,
                    headers: ['Date', 'Reference', 'Description', 'Credit', 'Debit', 'Balance'],
                    rows: statement.rows.map((r) => [
                      r.date,
                      r.reference,
                      r.description,
                      r.credit.toFixed(2),
                      r.debit.toFixed(2),
                      r.runningBalance.toFixed(2),
                    ]),
                    fileName: `statement-${statement.account.name.replace(/\s+/g, '-')}.pdf`,
                  })
                }
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-rose-700" />
                <span>Export PDF</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Opening ({stmtFromDate})</div>
              <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                {formatCurrency(statement.openingBalanceAsOfFrom)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-emerald-700">Total Credits</div>
              <div className="font-mono font-extrabold text-sm text-emerald-700 mt-0.5">
                +{formatCurrency(statement.totalCredits)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-rose-700">Total Debits</div>
              <div className="font-mono font-extrabold text-sm text-rose-700 mt-0.5">
                -{formatCurrency(statement.totalDebits)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Closing Balance</div>
              <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                {formatCurrency(statement.closingBalance)}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Date</th>
                    <th className="py-2 px-3">Reference</th>
                    <th className="py-2 px-3">Description</th>
                    <th className="py-2 px-3">Mode / Category</th>
                    <th className="py-2 px-3 text-right">Credit (+)</th>
                    <th className="py-2 px-3 text-right">Debit (-)</th>
                    <th className="py-2 px-4 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {statement.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 px-4 font-mono">{r.date}</td>
                      <td className="py-2 px-3 font-mono text-slate-600">{r.reference}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900">{r.description}</td>
                      <td className="py-2 px-3 text-slate-600">{r.modeOrCategory}</td>
                      <td className="py-2 px-3 text-right font-mono text-emerald-700">
                        {r.credit > 0 ? `+${formatCurrency(r.credit)}` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-rose-700">
                        {r.debit > 0 ? `-${formatCurrency(r.debit)}` : '—'}
                      </td>
                      <td className="py-2 px-4 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(r.runningBalance)}
                      </td>
                    </tr>
                  ))}
                  {statement.rows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No transactions in this account for {stmtFromDate} to {stmtToDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. ADD MONEY IN / OUT */}
      {activeTab === 'money_in_out' && (
        <div data-testid="mf-money-in-out-view" className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = handleRunMutation(
                () =>
                  addManualMoneyFlowEntry(bucket, {
                    type: ioDirection,
                    date: ioDate,
                    amount: Number(ioAmount),
                    accountId: ioAccountId,
                    partyOrSource: ioParty,
                    note: ioNote || (ioDirection === 'money_in' ? 'Other Money In' : 'Other Money Out'),
                    actor: actorName,
                  }),
                `${ioDirection === 'money_in' ? 'Money In' : 'Money Out'} saved.`,
              );
              if (ok) {
                setIoAmount('');
                setIoParty('');
                setIoNote('');
              }
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              {ioDirection === 'money_in' ? (
                <ArrowDownLeft className="w-4 h-4 text-emerald-700" />
              ) : (
                <ArrowUpRight className="w-4 h-4 text-rose-700" />
              )}
              <span>Add Other Money In / Out</span>
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!writable}
                onClick={() => setIoDirection('money_in')}
                className={`h-9 rounded-lg border font-bold cursor-pointer ${
                  ioDirection === 'money_in'
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                + Money In (Receipt)
              </button>
              <button
                type="button"
                disabled={!writable}
                onClick={() => setIoDirection('money_out')}
                className={`h-9 rounded-lg border font-bold cursor-pointer ${
                  ioDirection === 'money_out'
                    ? 'bg-rose-700 border-rose-700 text-white'
                    : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                - Money Out (Payout)
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date *</label>
                <input
                  type="date"
                  value={ioDate}
                  onChange={(e) => setIoDate(e.target.value)}
                  disabled={!writable}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Amount (INR) *</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={ioAmount}
                  onChange={(e) => setIoAmount(e.target.value)}
                  disabled={!writable}
                  placeholder="0.00"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Account *</label>
              <select
                value={ioAccountId}
                onChange={(e) => setIoAccountId(e.target.value)}
                disabled={!writable}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.type.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {ioDirection === 'money_in' ? 'Received From / Source' : 'Paid To'}
              </label>
              <input
                type="text"
                value={ioParty}
                onChange={(e) => setIoParty(e.target.value)}
                disabled={!writable}
                placeholder="e.g. Owner capital, scrap sale, advance return"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Note</label>
              <input
                type="text"
                value={ioNote}
                onChange={(e) => setIoNote(e.target.value)}
                disabled={!writable}
                placeholder="Optional note"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <button
              type="submit"
              disabled={!writable}
              className="w-full h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white font-bold cursor-pointer"
            >
              Save {ioDirection === 'money_in' ? 'Money In' : 'Money Out'}
            </button>
          </form>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Recent Manual Money In / Out</h3>
            <div className="divide-y divide-slate-100">
              {bucket.entries
                .filter((e) => e.type === 'money_in' || e.type === 'money_out')
                .map((e) => (
                  <div key={e.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {e.type === 'money_in' ? 'Money In' : 'Money Out'}
                        {e.partyOrSource ? ` · ${e.partyOrSource}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {e.date} · {accountNameMap.get(e.accountId)} · {e.note}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-bold ${
                          e.status === 'Cancelled'
                            ? 'line-through text-slate-400'
                            : e.type === 'money_in'
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {e.type === 'money_in' ? '+' : '-'}
                        {formatCurrency(e.amount)}
                      </span>
                      {e.status === 'Active' && writable && (
                        <button
                          type="button"
                          onClick={() => openCancelEntry(e.id)}
                          className="h-6 px-2 rounded border border-rose-200 text-rose-700 text-[10px] font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </section>
        </div>
      )}

      {/* 5. ADD EXPENSE */}
      {activeTab === 'add_expense' && (
        <div data-testid="mf-add-expense-view" className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = handleRunMutation(
                () =>
                  addManualMoneyFlowEntry(bucket, {
                    type: 'expense',
                    date: expDate,
                    amount: Number(expAmount),
                    accountId: expAccountId,
                    categoryId: expCategoryId,
                    note: expNote || 'Shop expense',
                    attachmentName: expAttachmentName || undefined,
                    attachmentDataUrl: expAttachmentDataUrl || undefined,
                    actor: actorName,
                  }),
                'Expense recorded.',
              );
              if (ok) {
                setExpAmount('');
                setExpNote('');
                setExpAttachmentName('');
                setExpAttachmentDataUrl('');
              }
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900">Record Expense</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date *</label>
                <input
                  type="date"
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  disabled={!writable}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Amount (INR) *</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  disabled={!writable}
                  placeholder="0.00"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Expense Category * (up to Category &gt; Sub &gt; Sub-sub)
              </label>
              <select
                value={expCategoryId}
                onChange={(e) => setExpCategoryId(e.target.value)}
                disabled={!writable}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              >
                {categoryOptions.map((opt) => (
                  <option key={opt.node.id} value={opt.node.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Paid From Account *</label>
              <select
                value={expAccountId}
                onChange={(e) => setExpAccountId(e.target.value)}
                disabled={!writable}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.type.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Note *</label>
              <input
                type="text"
                required
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                disabled={!writable}
                placeholder="e.g. Tea & snacks for staff, courier charge"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Optional Receipt Attachment
              </label>
              <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer">
                <Paperclip className="w-3.5 h-3.5 text-slate-600" />
                <span>{expAttachmentName || 'Attach image or PDF receipt'}</span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleAttachmentChange}
                  disabled={!writable}
                  className="hidden"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={!writable}
              className="w-full h-9 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-45 text-white font-bold cursor-pointer"
            >
              Save Expense
            </button>
          </form>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Recorded Expenses</h3>
            <div className="divide-y divide-slate-100">
              {bucket.entries
                .filter((e) => e.type === 'expense')
                .map((e) => (
                  <div key={e.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {getCategoryBreadcrumb(bucket.categories, e.categoryId)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {e.date} · Paid from {accountNameMap.get(e.accountId)} · {e.note}
                        {e.attachmentName ? ` · 📎 ${e.attachmentName}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-bold ${
                          e.status === 'Cancelled' ? 'line-through text-slate-400' : 'text-rose-700'
                        }`}
                      >
                        -{formatCurrency(e.amount)}
                      </span>
                      {e.status === 'Active' && writable && (
                        <button
                          type="button"
                          onClick={() => openEditEntry(e.id)}
                          className="h-6 px-2 rounded border border-slate-300 text-[10px] font-bold cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </section>
        </div>
      )}

      {/* 6. TRANSFER */}
      {activeTab === 'transfer' && (
        <div data-testid="mf-transfer-view" className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = handleRunMutation(
                () =>
                  addManualMoneyFlowEntry(bucket, {
                    type: 'transfer',
                    date: trDate,
                    amount: Number(trAmount),
                    accountId: trFromId,
                    toAccountId: trToId,
                    note: trNote || 'Account transfer',
                    actor: actorName,
                  }),
                'Account transfer recorded.',
              );
              if (ok) {
                setTrAmount('');
              }
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900">
              Cash &lt;-&gt; Bank / Account Transfer
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date *</label>
                <input
                  type="date"
                  value={trDate}
                  onChange={(e) => setTrDate(e.target.value)}
                  disabled={!writable}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Amount (INR) *</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={trAmount}
                  onChange={(e) => setTrAmount(e.target.value)}
                  disabled={!writable}
                  placeholder="0.00"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">From Account *</label>
              <select
                value={trFromId}
                onChange={(e) => setTrFromId(e.target.value)}
                disabled={!writable}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.type.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">To Account *</label>
              <select
                value={trToId}
                onChange={(e) => setTrToId(e.target.value)}
                disabled={!writable}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.type.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Note</label>
              <input
                type="text"
                value={trNote}
                onChange={(e) => setTrNote(e.target.value)}
                disabled={!writable}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <button
              type="submit"
              disabled={!writable}
              className="w-full h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white font-bold cursor-pointer"
            >
              Confirm Transfer
            </button>
          </form>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Transfer History</h3>
            <div className="divide-y divide-slate-100">
              {bucket.entries
                .filter((e) => e.type === 'transfer')
                .map((e) => (
                  <div key={e.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {accountNameMap.get(e.accountId)} -&gt; {accountNameMap.get(e.toAccountId || '')}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {e.date} · {e.note}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-bold ${
                        e.status === 'Cancelled' ? 'line-through text-slate-400' : 'text-blue-700'
                      }`}
                    >
                      ⇄ {formatCurrency(e.amount)}
                    </span>
                  </div>
                ))}
            </div>
          </section>
        </div>
      )}

      {/* 7. CATEGORIES (3-level tree) */}
      {activeTab === 'categories' && (
        <div data-testid="mf-categories-view" className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = handleRunMutation(
                () =>
                  createExpenseCategory(bucket, {
                    name: catName,
                    parentId: catParentId || null,
                    actor: actorName,
                  }),
                `Created category "${catName.trim()}".`,
              );
              if (ok) {
                setCatName('');
              }
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900">Add Expense Category</h2>
            <p className="text-[11px] text-slate-500">
              Supports 3 nested levels: Category &gt; Subcategory &gt; Sub-subcategory (e.g.
              Food &gt; Tea &gt; Office).
            </p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Parent Category</label>
              <select
                value={catParentId}
                onChange={(e) => setCatParentId(e.target.value)}
                disabled={!writable}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              >
                <option value="">None (Top-Level Category)</option>
                {bucket.categories
                  .filter((c) => c.level < 3)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      L{c.level}: {getCategoryBreadcrumb(bucket.categories, c.id)}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Category Name *</label>
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                disabled={!writable}
                placeholder="e.g. Food, Tea, Office"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <button
              type="submit"
              disabled={!writable}
              className="w-full h-9 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white font-bold cursor-pointer"
            >
              Add Category Node
            </button>
          </form>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">
              Category Hierarchy ({bucket.categories.length})
            </h3>
            <div className="divide-y divide-slate-100">
              {bucket.categories.map((cat) => (
                <div key={cat.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] mr-2">
                      L{cat.level}
                    </span>
                    <span className={`font-semibold ${cat.active ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                      {getCategoryBreadcrumb(bucket.categories, cat.id)}
                    </span>
                    {cat.isDefault && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 text-[10px] font-bold">
                        Default
                      </span>
                    )}
                  </div>
                  {writable && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCat(cat);
                          setEditCatName(cat.name);
                        }}
                        className="h-7 px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold cursor-pointer"
                      >
                        Rename
                      </button>
                      {!cat.isDefault && (
                        <button
                          type="button"
                          onClick={() =>
                            handleRunMutation(
                              () =>
                                updateExpenseCategory(bucket, {
                                  categoryId: cat.id,
                                  name: cat.name,
                                  active: !cat.active,
                                  actor: actorName,
                                  reason: cat.active ? 'Deactivated category' : 'Reactivated category',
                                }),
                              `Category updated.`,
                            )
                          }
                          className="h-7 px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold cursor-pointer"
                        >
                          {cat.active ? 'Disable' : 'Enable'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {editingCat && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const ok = handleRunMutation(
                    () =>
                      updateExpenseCategory(bucket, {
                        categoryId: editingCat.id,
                        name: editCatName,
                        actor: actorName,
                        reason: 'Renamed category',
                      }),
                    'Category renamed.',
                  );
                  if (ok) setEditingCat(null);
                }}
                className="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2"
              >
                <input
                  type="text"
                  required
                  value={editCatName}
                  onChange={(e) => setEditCatName(e.target.value)}
                  className="flex-1 h-8 px-2.5 rounded border border-slate-300 bg-white"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded bg-slate-900 text-white font-bold cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCat(null)}
                  className="h-8 px-2.5 rounded border border-slate-300 bg-white cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            )}
          </section>
        </div>
      )}

      {/* 8. ACCOUNTS & PAYMENT MODE MAPPING */}
      {activeTab === 'accounts' && (
        <div data-testid="mf-accounts-view" className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs">
          {/* Accounts + Add Bank */}
          <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-blue-700" />
              <span>Cash &amp; Bank Accounts</span>
            </h2>
            <div className="divide-y divide-slate-100">
              {bucket.accounts.map((acc) => (
                <div key={acc.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">
                      {acc.name}{' '}
                      <span className="text-[10.5px] uppercase text-slate-500 font-semibold">
                        ({acc.type})
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      Opening: {formatCurrency(acc.openingBalance)}
                      {acc.bankName ? ` · ${acc.bankName}` : ''}
                      {acc.accountLast4 ? ` · ****${acc.accountLast4}` : ''}
                    </div>
                  </div>
                  {writable && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccountId(acc.id);
                        setEditAcctName(acc.name);
                        setEditAcctOpening(String(acc.openingBalance));
                        setEditAcctReason('');
                      }}
                      className="h-7 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
                    >
                      Edit Opening / Name
                    </button>
                  )}
                </div>
              ))}
            </div>

            {editingAccountId && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const ok = handleRunMutation(
                    () =>
                      updateAccountInBucket(bucket, {
                        accountId: editingAccountId,
                        name: editAcctName,
                        openingBalance: Number(editAcctOpening),
                        actor: actorName,
                        reason: editAcctReason,
                      }),
                    'Account updated with audit trail.',
                  );
                  if (ok) setEditingAccountId(null);
                }}
                className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 space-y-2"
              >
                <div className="font-bold text-amber-950">Edit Account (Audit Required)</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={editAcctName}
                    onChange={(e) => setEditAcctName(e.target.value)}
                    placeholder="Account name"
                    className="h-8 px-2.5 rounded border border-slate-300 bg-white"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={editAcctOpening}
                    onChange={(e) => setEditAcctOpening(e.target.value)}
                    placeholder="Opening balance"
                    className="h-8 px-2.5 rounded border border-slate-300 bg-white font-mono"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={editAcctReason}
                  onChange={(e) => setEditAcctReason(e.target.value)}
                  placeholder="Reason for edit / opening balance change *"
                  className="w-full h-8 px-2.5 rounded border border-slate-300 bg-white"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="h-8 px-3 rounded bg-slate-900 text-white font-bold cursor-pointer"
                  >
                    Save Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingAccountId(null)}
                    className="h-8 px-3 rounded border border-slate-300 bg-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const ok = handleRunMutation(
                  () =>
                    addBankAccountToBucket(bucket, {
                      name: newBankName,
                      bankName: newBankInstitution,
                      accountLast4: newBankLast4,
                      openingBalance: Number(newBankOpening || 0),
                      actor: actorName,
                    }),
                  `Added bank account "${newBankName.trim()}".`,
                );
                if (ok) {
                  setNewBankName('');
                  setNewBankInstitution('');
                  setNewBankLast4('');
                  setNewBankOpening('0');
                }
              }}
              className="pt-3 border-t border-slate-200 space-y-2.5"
            >
              <div className="font-bold text-slate-900">Add Bank Account</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={newBankName}
                  onChange={(e) => setNewBankName(e.target.value)}
                  disabled={!writable}
                  placeholder="Account label (e.g. HDFC Current)"
                  className="h-8 px-2.5 rounded border border-slate-300"
                />
                <input
                  type="text"
                  value={newBankInstitution}
                  onChange={(e) => setNewBankInstitution(e.target.value)}
                  disabled={!writable}
                  placeholder="Bank name (e.g. HDFC Bank)"
                  className="h-8 px-2.5 rounded border border-slate-300"
                />
                <input
                  type="text"
                  maxLength={4}
                  value={newBankLast4}
                  onChange={(e) => setNewBankLast4(e.target.value)}
                  disabled={!writable}
                  placeholder="Last 4 digits"
                  className="h-8 px-2.5 rounded border border-slate-300 font-mono"
                />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={newBankOpening}
                  onChange={(e) => setNewBankOpening(e.target.value)}
                  disabled={!writable}
                  placeholder="Opening balance"
                  className="h-8 px-2.5 rounded border border-slate-300 font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={!writable}
                className="h-8 px-3 rounded-lg bg-slate-900 disabled:opacity-45 text-white font-bold cursor-pointer"
              >
                + Add Bank Account
              </button>
            </form>
          </section>

          {/* Payment Mode Mapping (Forward-Only effectiveFrom) */}
          <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Payment-Mode Mapping (Forward-Only)
              </h2>
              <p className="text-[11px] text-slate-500">
                Map Cash to a Cash account and UPI/Card/Bank to a Bank account. Changing a rule
                applies only from <strong>effectiveFrom</strong> forward—past receipts &amp; vendor
                payments keep their original account mapping.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MONEY_FLOW_PAYMENT_MODES.map((m) => {
                const resolved = resolveAccountForPaymentMode(m, today, bucket);
                return (
                  <div key={m} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[10.5px] font-bold text-slate-500">{m} (Today)</div>
                    <div className="font-bold text-slate-900 truncate mt-0.5">{resolved.name}</div>
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const ok = handleRunMutation(
                  () =>
                    addPaymentModeMappingRule(bucket, {
                      mode: mapMode,
                      accountId: mapAccountId,
                      effectiveFrom: mapEffectiveFrom,
                      actor: actorName,
                      note: mapNote,
                    }),
                  `Mapped ${mapMode} effective from ${mapEffectiveFrom}.`,
                );
                if (ok) setMapNote('');
              }}
              className="space-y-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200"
            >
              <div className="font-bold text-slate-900">Set Forward Mapping Rule</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={mapMode}
                  onChange={(e) => {
                    const nextMode = e.target.value as MoneyFlowPaymentMode;
                    setMapMode(nextMode);
                    setMapAccountId(
                      nextMode === 'Cash'
                        ? cashAccounts[0]?.id ?? ''
                        : bankAccounts[0]?.id ?? '',
                    );
                  }}
                  disabled={!writable}
                  className="h-8 px-2.5 rounded border border-slate-300 bg-white"
                >
                  {MONEY_FLOW_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  value={mapAccountId}
                  onChange={(e) => setMapAccountId(e.target.value)}
                  disabled={!writable}
                  className="h-8 px-2.5 rounded border border-slate-300 bg-white"
                >
                  {(mapMode === 'Cash' ? cashAccounts : bankAccounts).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  required
                  value={mapEffectiveFrom}
                  onChange={(e) => setMapEffectiveFrom(e.target.value)}
                  disabled={!writable}
                  className="h-8 px-2.5 rounded border border-slate-300 bg-white font-mono"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={mapNote}
                  onChange={(e) => setMapNote(e.target.value)}
                  disabled={!writable}
                  placeholder="Optional note"
                  className="flex-1 h-8 px-2.5 rounded border border-slate-300 bg-white"
                />
                <button
                  type="submit"
                  disabled={!writable}
                  className="h-8 px-3 rounded bg-slate-900 disabled:opacity-45 text-white font-bold cursor-pointer"
                >
                  Apply Rule
                </button>
              </div>
            </form>

            <div>
              <div className="font-bold text-slate-900 mb-1.5">Mapping History &amp; Rules</div>
              <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {bucket.mappings
                  .slice()
                  .reverse()
                  .map((r) => (
                    <div key={r.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                      <span>
                        <strong>{r.mode}</strong> -&gt; {accountNameMap.get(r.accountId) || r.accountId}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        from {r.effectiveFrom}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </section>

          {/* Audit Log */}
          <section className="xl:col-span-12 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">
              Money Flow Audit Trail ({bucket.auditLogs.length})
            </h3>
            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
              {bucket.auditLogs.map((a) => (
                <div key={a.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 font-bold text-[10px] mr-2">
                      {a.action}
                    </span>
                    <span className="text-slate-900 font-medium">{a.summary}</span>
                    {a.reason && (
                      <span className="text-slate-500"> · Reason: {a.reason}</span>
                    )}
                  </div>
                  <span className="font-mono text-[10.5px] text-slate-500">
                    {a.actor} · {a.timestamp.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
              {bucket.auditLogs.length === 0 && (
                <div className="py-4 text-slate-500">No Money Flow audit events yet.</div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* 9. REPORTS & EXPORT */}
      {activeTab === 'reports' && (
        <div data-testid="mf-reports-view" className="space-y-4 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Period Grouping</label>
              <select
                value={repGroupBy}
                onChange={(e) => setRepGroupBy(e.target.value as 'daily' | 'monthly')}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
              >
                <option value="daily">Daily Cash Flow</option>
                <option value="monthly">Monthly Cash Flow</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">From Date</label>
              <input
                type="date"
                value={repFromDate}
                onChange={(e) => setRepFromDate(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">To Date</label>
              <input
                type="date"
                value={repToDate}
                onChange={(e) => setRepToDate(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const csv = buildMoneyFlowCsv(
                    [
                      'Period',
                      'Sales Receipts',
                      'Other Money In',
                      'Total Inflow',
                      'Purchase Payments',
                      'Expenses',
                      'Other Money Out',
                      'Total Outflow',
                      'Net Flow',
                      'Internal Transfers',
                    ],
                    cashFlowPeriods.map((p) => [
                      p.period,
                      p.salesReceipts,
                      p.otherMoneyIn,
                      p.totalInflow,
                      p.purchasePayments,
                      p.expenses,
                      p.otherMoneyOut,
                      p.totalOutflow,
                      p.netFlow,
                      p.transferVolume,
                    ]),
                  );
                  downloadMoneyFlowCsv(
                    `money-flow-${repGroupBy}-${businessId}.csv`,
                    csv,
                  );
                }}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Cash Flow CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportMoneyFlowReportPdf({
                    title: `${repGroupBy === 'daily' ? 'Daily' : 'Monthly'} Cash Flow Report`,
                    businessName,
                    subtitle: `Period: ${repFromDate} to ${repToDate}`,
                    headers: ['Period', 'Inflow', 'Purchase', 'Expense', 'Outflow', 'Net'],
                    rows: cashFlowPeriods.map((p) => [
                      p.period,
                      p.totalInflow.toFixed(2),
                      p.purchasePayments.toFixed(2),
                      p.expenses.toFixed(2),
                      p.totalOutflow.toFixed(2),
                      p.netFlow.toFixed(2),
                    ]),
                    fileName: `money-flow-${repGroupBy}-${businessId}.pdf`,
                  })
                }
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-rose-700" />
                <span>Cash Flow PDF</span>
              </button>
            </div>
          </div>

          {/* Cash Flow Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-sm text-slate-900">
              {repGroupBy === 'daily' ? 'Daily Cash Flow' : 'Monthly Cash Flow'}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Period</th>
                    <th className="py-2 px-3 text-right">Sales Receipts</th>
                    <th className="py-2 px-3 text-right">Other In</th>
                    <th className="py-2 px-3 text-right">Purchase Pay</th>
                    <th className="py-2 px-3 text-right">Expenses</th>
                    <th className="py-2 px-3 text-right">Other Out</th>
                    <th className="py-2 px-3 text-right">Net Flow</th>
                    <th className="py-2 px-4 text-right">Transfers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cashFlowPeriods.map((p) => (
                    <tr key={p.period}>
                      <td className="py-2 px-4 font-mono font-bold">{p.period}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatCurrency(p.salesReceipts)}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatCurrency(p.otherMoneyIn)}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatCurrency(p.purchasePayments)}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatCurrency(p.expenses)}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatCurrency(p.otherMoneyOut)}</td>
                      <td
                        className={`py-2 px-3 text-right font-mono font-bold ${
                          p.netFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatCurrency(p.netFlow)}
                      </td>
                      <td className="py-2 px-4 text-right font-mono text-slate-500">
                        {formatCurrency(p.transferVolume)}
                      </td>
                    </tr>
                  ))}
                  {cashFlowPeriods.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-slate-500">
                        No cash flow entries in selected date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Expense by Category Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="font-bold text-sm text-slate-900">Expense by Category</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const csv = buildMoneyFlowCsv(
                      ['Category Path', 'Top Category', 'Entries', 'Total Amount'],
                      expenseSummary.map((ex) => [
                        ex.categoryPath,
                        ex.topCategoryName,
                        ex.entryCount,
                        ex.totalAmount,
                      ]),
                    );
                    downloadMoneyFlowCsv(`expenses-by-category-${businessId}.csv`, csv);
                  }}
                  className="h-7 px-2.5 rounded border border-slate-300 bg-white font-semibold cursor-pointer"
                >
                  Expense CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportMoneyFlowReportPdf({
                      title: 'Expense by Category',
                      businessName,
                      subtitle: `Period: ${repFromDate} to ${repToDate}`,
                      headers: ['Category Path', 'Top Category', 'Count', 'Total'],
                      rows: expenseSummary.map((ex) => [
                        ex.categoryPath,
                        ex.topCategoryName,
                        ex.entryCount,
                        ex.totalAmount.toFixed(2),
                      ]),
                      fileName: `expenses-by-category-${businessId}.pdf`,
                    })
                  }
                  className="h-7 px-2.5 rounded border border-slate-300 bg-white font-semibold cursor-pointer"
                >
                  Expense PDF
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Category Path</th>
                    <th className="py-2 px-3">Top-Level Category</th>
                    <th className="py-2 px-3 text-right">Entries</th>
                    <th className="py-2 px-4 text-right">Total Expense</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenseSummary.map((ex) => (
                    <tr key={ex.categoryId}>
                      <td className="py-2 px-4 font-semibold text-slate-900">{ex.categoryPath}</td>
                      <td className="py-2 px-3 text-slate-600">{ex.topCategoryName}</td>
                      <td className="py-2 px-3 text-right font-mono">{ex.entryCount}</td>
                      <td className="py-2 px-4 text-right font-mono font-bold text-rose-700">
                        {formatCurrency(ex.totalAmount)}
                      </td>
                    </tr>
                  ))}
                  {expenseSummary.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        No expenses recorded in selected date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* EDIT MANUAL ENTRY MODAL */}
      {editEntryTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = handleRunMutation(
                () =>
                  updateManualMoneyFlowEntry(bucket, {
                    entryId: editEntryTarget.id,
                    date: editEntryDate,
                    amount: Number(editEntryAmount),
                    accountId: editEntryAccountId,
                    toAccountId:
                      editEntryTarget.type === 'transfer' ? editEntryToAccountId : undefined,
                    categoryId:
                      editEntryTarget.type === 'expense' ? editEntryCategoryId : undefined,
                    note: editEntryNote,
                    actor: actorName,
                    reason: editEntryReason,
                  }),
                'Entry updated with audit trail.',
              );
              if (ok) setEditEntryTarget(null);
            }}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Edit {editEntryTarget.type.replace('_', ' ')} Entry
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={editEntryDate}
                  onChange={(e) => setEditEntryDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Amount</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={editEntryAmount}
                  onChange={(e) => setEditEntryAmount(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Account</label>
              <select
                value={editEntryAccountId}
                onChange={(e) => setEditEntryAccountId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            {editEntryTarget.type === 'transfer' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">To Account</label>
                <select
                  value={editEntryToAccountId}
                  onChange={(e) => setEditEntryToAccountId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                >
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {editEntryTarget.type === 'expense' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category</label>
                <select
                  value={editEntryCategoryId}
                  onChange={(e) => setEditEntryCategoryId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                >
                  {categoryOptions.map((o) => (
                    <option key={o.node.id} value={o.node.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Note</label>
              <input
                type="text"
                value={editEntryNote}
                onChange={(e) => setEditEntryNote(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Audit Reason * (required)
              </label>
              <input
                type="text"
                required
                value={editEntryReason}
                onChange={(e) => setEditEntryReason(e.target.value)}
                placeholder="Explain why this entry is being changed"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditEntryTarget(null)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
              >
                Save Edit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CANCEL ENTRY MODAL (NO HARD DELETE) */}
      {cancelEntryTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ok = handleRunMutation(
                () =>
                  cancelManualMoneyFlowEntry(bucket, {
                    entryId: cancelEntryTarget.id,
                    actor: actorName,
                    reason: cancelReason,
                  }),
                'Entry cancelled (kept in audit log).',
              );
              if (ok) setCancelEntryTarget(null);
            }}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-bold text-rose-900">
              Cancel Entry (No Hard Delete)
            </h3>
            <p className="text-slate-600">
              Cancelling excludes{' '}
              <strong>{formatCurrency(cancelEntryTarget.amount)}</strong> ({cancelEntryTarget.date}
              ) from active balances while keeping an immutable audit log.
            </p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Cancellation Reason *
              </label>
              <input
                type="text"
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Duplicate entry / wrong amount"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelEntryTarget(null)}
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
