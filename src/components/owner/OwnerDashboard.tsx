import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Building2,
  Eye,
  Lock,
  LogOut,
  Package,
  PieChart,
  ReceiptText,
  Store,
  Wallet,
} from 'lucide-react';
import { ksBillingRepository } from '../../repositories/localBillingRepository';
import { loadMoneyFlowBucket } from '../../services/moneyFlowStore';
import { loadPartnerBucket } from '../../services/partnerStore';
import { AuthSession, StoreRecord } from '../../types/platform';
import { formatCurrency } from '../../utils/billing';
import { buildOwnerMultiStoreSummary } from '../../utils/ownerReports';
import { PrototypeLoginSwitcher } from '../auth/LoginScreen';

interface OwnerDashboardProps {
  session: AuthSession;
  ownerStores: StoreRecord[];
  onSwitchToShop?: () => void;
  onPrototypeLogin?: (email: string, displayName?: string) => void;
  onSignOut: () => void;
}

export const OwnerDashboard: React.FC<OwnerDashboardProps> = ({
  session,
  ownerStores,
  onSwitchToShop,
  onPrototypeLogin,
  onSignOut,
}) => {
  const summary = useMemo(
    () =>
      buildOwnerMultiStoreSummary(ownerStores, {
        getInvoices: (bizId) => ksBillingRepository.listInvoices(bizId),
        getItems: (bizId) => ksBillingRepository.listItems(bizId),
        getPurchaseBills: (bizId) => ksBillingRepository.listPurchaseBills(bizId),
        getMoneyFlowBucket: (bizId) => loadMoneyFlowBucket(bizId),
        getPartnerBucket: (bizId) => loadPartnerBucket(bizId),
      }),
    [ownerStores],
  );

  const [selectedBusinessId, setSelectedBusinessId] = useState<string>(
    () => summary.allBusinessReports[0]?.businessId ?? '',
  );
  const [drillTab, setDrillTab] = useState<'bills' | 'stock' | 'money_flow' | 'partner'>('bills');

  const selectedBiz =
    summary.allBusinessReports.find((b) => b.businessId === selectedBusinessId) ??
    summary.allBusinessReports[0] ??
    null;

  return (
    <div data-testid="owner-view-shell" className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1600px] mx-auto px-2.5 sm:px-5 min-h-14 py-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-extrabold text-xs shrink-0">
              KS
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <h1 className="text-xs sm:text-base font-extrabold text-slate-900 truncate">
                  Owner Multi-Store Reports
                </h1>
                <span
                  data-testid="owner-readonly-badge"
                  className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10.5px] font-bold text-slate-700 shrink-0"
                >
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  <span>Read-Only</span>
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono truncate">
                {session.displayName} ({session.email}) · {ownerStores.length} stores
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap justify-end">
            {onSwitchToShop && (
              <div
                data-testid="owner-role-switcher"
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 shrink-0"
              >
                <button
                  type="button"
                  data-testid="toggle-owner-view-active"
                  className="h-7 px-2 sm:px-2.5 rounded-md bg-slate-900 text-white text-[11px] sm:text-xs font-bold cursor-default whitespace-nowrap"
                >
                  Owner
                </button>
                <button
                  type="button"
                  data-testid="toggle-shop-view-btn"
                  onClick={onSwitchToShop}
                  className="h-7 px-2 sm:px-2.5 rounded-md text-slate-600 hover:text-slate-900 text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Shop
                </button>
              </div>
            )}
            {session.authSource === 'test_email' && (
              <span
                data-testid="test-session-badge"
                className="inline-flex items-center h-6 px-2 rounded-md bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold tracking-wide uppercase whitespace-nowrap"
              >
                TEST SESSION
              </span>
            )}
            {onPrototypeLogin && (
              <div className="hidden md:block">
                <PrototypeLoginSwitcher
                  currentEmail={session.email}
                  onSelectEmail={onPrototypeLogin}
                  compact
                />
              </div>
            )}
            <button
              type="button"
              data-testid="owner-signout-btn"
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="shrink-0 h-8 px-2 sm:px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-5 py-4 space-y-5">
        {/* Strictly Separated GST vs Non-GST Summary Cards (NEVER merged into one combined grand total) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section
            data-testid="owner-with-gst-summary"
            className="bg-white border border-emerald-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-extrabold text-emerald-950">
                  With-GST Businesses Summary
                </h2>
                <p className="text-[11px] text-emerald-800">
                  {summary.withGstGrandSummary.businessCount} GST business unit(s) · Kept strictly
                  separate from Without-GST totals
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10.5px] font-bold">
                WITH GST
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg bg-emerald-50/60 p-2.5">
                <div className="text-[11px] text-emerald-800">Daily Sales</div>
                <div className="font-mono font-extrabold text-sm text-emerald-950 mt-0.5">
                  {formatCurrency(summary.withGstGrandSummary.dailySalesInr)}
                </div>
              </div>
              <div className="rounded-lg bg-emerald-50/60 p-2.5">
                <div className="text-[11px] text-emerald-800">Monthly Sales</div>
                <div className="font-mono font-extrabold text-sm text-emerald-950 mt-0.5">
                  {formatCurrency(summary.withGstGrandSummary.monthlySalesInr)}
                </div>
              </div>
              <div className="rounded-lg bg-emerald-50/60 p-2.5">
                <div className="text-[11px] text-emerald-800">GST Tax / Bills</div>
                <div className="font-mono font-bold text-sm text-emerald-950 mt-0.5">
                  {formatCurrency(summary.withGstGrandSummary.totalTaxInr)} ·{' '}
                  {summary.withGstGrandSummary.confirmedBillCount}
                </div>
              </div>
              <div className="rounded-lg bg-emerald-50/60 p-2.5">
                <div className="text-[11px] text-emerald-800">Stock Value</div>
                <div className="font-mono font-bold text-sm text-emerald-950 mt-0.5">
                  {formatCurrency(summary.withGstGrandSummary.stockValueInr)}
                </div>
              </div>
            </div>
          </section>

          <section
            data-testid="owner-without-gst-summary"
            className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  Without-GST Businesses Summary
                </h2>
                <p className="text-[11px] text-slate-500">
                  {summary.withoutGstGrandSummary.businessCount} Non-GST business unit(s) · Never
                  merged with With-GST totals
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10.5px] font-bold">
                WITHOUT GST
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-600">Daily Sales</div>
                <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                  {formatCurrency(summary.withoutGstGrandSummary.dailySalesInr)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-600">Monthly Sales</div>
                <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                  {formatCurrency(summary.withoutGstGrandSummary.monthlySalesInr)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-600">Total Bills</div>
                <div className="font-mono font-bold text-sm text-slate-900 mt-0.5">
                  {summary.withoutGstGrandSummary.confirmedBillCount} bills
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-600">Stock Value</div>
                <div className="font-mono font-bold text-sm text-slate-900 mt-0.5">
                  {formatCurrency(summary.withoutGstGrandSummary.stockValueInr)}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Store List */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Store className="w-4 h-4 text-blue-700" aria-hidden="true" />
            <span>Your Stores ({summary.stores.length})</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {summary.stores.map((st) => (
              <div
                key={st.store.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {st.store.companyName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {st.store.shopType} · {st.businessReports.length} business name(s)
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      st.licenceStatus === 'Expired' || st.licenceStatus === 'Suspended'
                        ? 'bg-rose-100 text-rose-800'
                        : st.licenceStatus === 'Expiring'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {st.licenceStatus}
                    {st.daysLeft !== null ? ` · ${st.daysLeft}d left` : ''}
                  </span>
                </div>

                <div className="space-y-2">
                  {st.businessReports.map((biz) => (
                    <div
                      key={biz.businessId}
                      className={`rounded-lg border p-2.5 flex flex-wrap items-center justify-between gap-2 ${
                        selectedBiz?.businessId === biz.businessId
                          ? 'border-blue-500 bg-blue-50/40'
                          : 'border-slate-200 bg-slate-50/50'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-slate-500" />
                          <span>{biz.businessName}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              biz.gstType === 'with_gst'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {biz.gstType === 'with_gst' ? 'With GST' : 'Without GST'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                          Today {formatCurrency(biz.dailySalesInr)} · Month{' '}
                          {formatCurrency(biz.monthlySalesInr)} · Stock{' '}
                          {formatCurrency(biz.stockValueInr)}
                        </div>
                        {biz.moneyFlow && (
                          <div
                            data-testid={`owner-money-flow-${biz.businessId}`}
                            className="text-[11px] text-teal-800 font-mono font-semibold mt-0.5"
                          >
                            Money Flow: Cash {formatCurrency(biz.moneyFlow.cashBalance)} · Bank{' '}
                            {formatCurrency(biz.moneyFlow.bankBalance)} · Today In{' '}
                            +{formatCurrency(biz.moneyFlow.todayInflow)} / Out{' '}
                            -{formatCurrency(biz.moneyFlow.todayOutflow)} · Mo Exp{' '}
                            {formatCurrency(biz.moneyFlow.monthlyExpense)}
                          </div>
                        )}
                        {biz.partnerTrack && (
                          <div
                            data-testid={`owner-partner-track-${biz.businessId}`}
                            className="text-[11px] text-indigo-800 font-mono font-semibold mt-0.5"
                          >
                            Partners: {biz.partnerTrack.activePartnerCount} · Capital{' '}
                            {formatCurrency(biz.partnerTrack.totalCapital)} · Net Profit (
                            {biz.partnerTrack.currentMonthKey}){' '}
                            {formatCurrency(biz.partnerTrack.currentMonthNetProfit)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        data-testid={`owner-inspect-${biz.businessId}`}
                        onClick={() => setSelectedBusinessId(biz.businessId)}
                        className="h-7 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>View Report</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Side-by-Side Comparison Table */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">
              Side-by-Side Business Name Comparison (Daily · Monthly · Payments · Stock)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Store / Business Name</th>
                  <th className="py-2.5 px-3">GST Type</th>
                  <th className="py-2.5 px-3 text-right">Daily Sales</th>
                  <th className="py-2.5 px-3 text-right">Monthly Sales</th>
                  <th className="py-2.5 px-3 text-right">Cash / UPI / Card</th>
                  <th className="py-2.5 px-3 text-right">Confirmed / Cancelled</th>
                  <th className="py-2.5 px-4 text-right">Stock Value (Low)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.allBusinessReports.map((biz) => (
                  <tr
                    key={biz.businessId}
                    onClick={() => setSelectedBusinessId(biz.businessId)}
                    className={`cursor-pointer ${
                      selectedBiz?.businessId === biz.businessId
                        ? 'bg-blue-50/60'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-bold text-slate-900">{biz.businessName}</div>
                      <div className="text-[11px] text-slate-500">{biz.storeName}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10.5px] font-bold ${
                          biz.gstType === 'with_gst'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {biz.gstType === 'with_gst' ? 'With GST' : 'Without GST'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold">
                      {formatCurrency(biz.dailySalesInr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold">
                      {formatCurrency(biz.monthlySalesInr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[11px]">
                      {formatCurrency(biz.paymentsByMethod.Cash)} /{' '}
                      {formatCurrency(biz.paymentsByMethod.UPI)} /{' '}
                      {formatCurrency(biz.paymentsByMethod.Card)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {biz.confirmedBillCount} / {biz.cancelledBillCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono">
                      {formatCurrency(biz.stockValueInr)} ({biz.lowOrOutStockCount} low)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Read-Only Drill-Down */}
        {selectedBiz && (
          <section
            data-testid="owner-drilldown-panel"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden text-xs"
          >
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Read-Only Drill-Down · {selectedBiz.businessName} ({selectedBiz.storeName})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Owner view cannot create, edit, or cancel bills.
                </p>
              </div>
              <div className="inline-flex gap-1 p-0.5 rounded-lg bg-slate-200/70">
                <button
                  type="button"
                  onClick={() => setDrillTab('bills')}
                  className={`h-7 px-3 rounded-md font-semibold flex items-center gap-1 cursor-pointer ${
                    drillTab === 'bills' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <ReceiptText className="w-3.5 h-3.5" />
                  <span>Bills ({selectedBiz.bills.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrillTab('stock')}
                  className={`h-7 px-3 rounded-md font-semibold flex items-center gap-1 cursor-pointer ${
                    drillTab === 'stock' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>Stock ({selectedBiz.items.length})</span>
                </button>
                <button
                  type="button"
                  data-testid="owner-drill-money-flow"
                  onClick={() => setDrillTab('money_flow')}
                  className={`h-7 px-3 rounded-md font-semibold flex items-center gap-1 cursor-pointer ${
                    drillTab === 'money_flow'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Money Flow</span>
                </button>
                <button
                  type="button"
                  data-testid="owner-drill-partner"
                  onClick={() => setDrillTab('partner')}
                  className={`h-7 px-3 rounded-md font-semibold flex items-center gap-1 cursor-pointer ${
                    drillTab === 'partner'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  <PieChart className="w-3.5 h-3.5" />
                  <span>Partner Track</span>
                </button>
              </div>
            </div>

            {drillTab === 'partner' ? (
              <div data-testid="owner-partner-panel" className="p-4 space-y-3">
                {!selectedBiz.partnerTrack ? (
                  <div className="py-6 text-center text-slate-500">
                    Partner + Money Flow add-on is not enabled for {selectedBiz.storeName}.
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-[11px] text-slate-500">Active Partners</div>
                        <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                          {selectedBiz.partnerTrack.activePartnerCount}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-[11px] text-slate-500">Total Capital</div>
                        <div className="font-mono font-extrabold text-sm text-indigo-700 mt-0.5">
                          {formatCurrency(selectedBiz.partnerTrack.totalCapital)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-[11px] text-slate-500">Capital In (Total)</div>
                        <div className="font-mono font-extrabold text-sm text-emerald-700 mt-0.5">
                          +{formatCurrency(selectedBiz.partnerTrack.totalCapitalIn)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-[11px] text-slate-500">
                          Payouts / Salary / Share Paid
                        </div>
                        <div className="font-mono font-extrabold text-sm text-rose-700 mt-0.5">
                          -
                          {formatCurrency(
                            selectedBiz.partnerTrack.totalWithdrawalsAndDrawings +
                              selectedBiz.partnerTrack.totalSalaryAndSharePaid,
                          )}
                        </div>
                      </div>
                      <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
                        <div className="text-[11px] text-indigo-800">
                          Net Profit ({selectedBiz.partnerTrack.currentMonthKey})
                        </div>
                        <div className="font-mono font-extrabold text-sm text-indigo-950 mt-0.5">
                          {formatCurrency(selectedBiz.partnerTrack.currentMonthNetProfit)}
                        </div>
                      </div>
                    </div>
                    {selectedBiz.partnerTrack.statementLines.length > 0 && (
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                              <th className="py-2 px-3">Partner</th>
                              <th className="py-2 px-3 text-right">Share %</th>
                              <th className="py-2 px-3 text-right">Capital</th>
                              <th className="py-2 px-3 text-right">Salary Due</th>
                              <th className="py-2 px-3 text-right">Share Due</th>
                              <th className="py-2 px-3 text-right">Payable</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedBiz.partnerTrack.statementLines.map((line) => (
                              <tr key={line.partnerId}>
                                <td className="py-2 px-3 font-semibold text-slate-900">
                                  {line.partnerName}
                                </td>
                                <td className="py-2 px-3 text-right font-mono">
                                  {line.sharePercent.toFixed(1)}%
                                </td>
                                <td className="py-2 px-3 text-right font-mono">
                                  {formatCurrency(line.capitalContributed)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono">
                                  {formatCurrency(line.salaryDue)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-emerald-700">
                                  {formatCurrency(line.shareDue)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-bold">
                                  {formatCurrency(line.balancePayable)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : drillTab === 'money_flow' ? (
              <div data-testid="owner-money-flow-panel" className="p-4">
                {!selectedBiz.moneyFlow ? (
                  <div className="py-6 text-center text-slate-500">
                    Money Flow add-on is not enabled for {selectedBiz.storeName}.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] text-slate-500">Cash Balance</div>
                      <div className="font-mono font-extrabold text-sm text-emerald-700 mt-0.5">
                        {formatCurrency(selectedBiz.moneyFlow.cashBalance)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] text-slate-500">Bank Balance</div>
                      <div className="font-mono font-extrabold text-sm text-blue-700 mt-0.5">
                        {formatCurrency(selectedBiz.moneyFlow.bankBalance)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] text-slate-500">Liquid Total</div>
                      <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                        {formatCurrency(selectedBiz.moneyFlow.liquidBalance)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                      <div className="text-[11px] text-emerald-800">Today Inflow</div>
                      <div className="font-mono font-extrabold text-sm text-emerald-800 mt-0.5">
                        +{formatCurrency(selectedBiz.moneyFlow.todayInflow)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3">
                      <div className="text-[11px] text-rose-800">Today Outflow</div>
                      <div className="font-mono font-extrabold text-sm text-rose-800 mt-0.5">
                        -{formatCurrency(selectedBiz.moneyFlow.todayOutflow)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] text-slate-500">Monthly Expense</div>
                      <div className="font-mono font-extrabold text-sm text-rose-700 mt-0.5">
                        {formatCurrency(selectedBiz.moneyFlow.monthlyExpense)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] text-slate-500">Monthly Net Flow</div>
                      <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5">
                        {formatCurrency(selectedBiz.moneyFlow.monthlyNetFlow)}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : drillTab === 'bills' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                      <th className="py-2 px-4">Invoice #</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Customer</th>
                      <th className="py-2 px-3">Payment</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedBiz.bills.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          No bills recorded yet for this business unit.
                        </td>
                      </tr>
                    ) : (
                      selectedBiz.bills.map((bill) => (
                        <tr key={bill.id || bill.invoiceNumber}>
                          <td className="py-2 px-4 font-mono font-bold text-slate-900">
                            {bill.invoiceNumber}
                          </td>
                          <td className="py-2 px-3 text-slate-600">{bill.createdAt}</td>
                          <td className="py-2 px-3">{bill.customer.name}</td>
                          <td className="py-2 px-3">{bill.paymentMethod}</td>
                          <td className="py-2 px-3">{bill.status ?? 'Confirmed'}</td>
                          <td className="py-2 px-4 text-right font-mono font-bold">
                            {formatCurrency(bill.summary.grandTotal)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                      <th className="py-2 px-4">Item</th>
                      <th className="py-2 px-3">Category</th>
                      <th className="py-2 px-3 text-right">Sale Price</th>
                      <th className="py-2 px-3 text-right">Stock</th>
                      <th className="py-2 px-4 text-right">Min Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedBiz.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 px-4 font-semibold text-slate-900">{item.name}</td>
                        <td className="py-2 px-3 text-slate-600">{item.categoryId}</td>
                        <td className="py-2 px-3 text-right font-mono">
                          {formatCurrency(item.price)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          {item.stock} {item.unit}
                        </td>
                        <td className="py-2 px-4 text-right font-mono text-slate-500">
                          {item.minStock}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
