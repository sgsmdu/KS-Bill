import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  FlaskConical,
  HardDrive,
  Laptop,
  MonitorSmartphone,
  Network,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Wifi,
  WifiOff,
  ZapOff,
} from 'lucide-react';
import { RolePermissions } from '../../types/directory';
import {
  FailureScenarioId,
  HybridOperatingCondition,
  HybridState,
  HybridSyncStatus,
  SyncConflictRecord,
} from '../../types/hybrid';
import { formatCurrency } from '../../utils/billing';
import { deriveHybridStatus } from '../../utils/hybridLogic';

interface HybridSyncWorkspaceProps {
  hybridState: HybridState;
  permissions: RolePermissions;
  onSetCondition: (condition: HybridOperatingCondition, reason?: string) => void;
  onRunSync: () => void;
  onToggleDeviceAuth: (deviceId: string) => void;
  onResolveConflict: (
    conflictId: string,
    resolution: SyncConflictRecord['status'],
    note: string,
  ) => void;
  onRunFailureScenario: (scenarioId: FailureScenarioId) => void;
  onResetHybridDemo: () => void;
}

const CONDITION_CARDS: {
  id: HybridOperatingCondition;
  code: string;
  title: string;
  subtitle: string;
  authority: string;
  stockRule: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'MAIN_PC_ONLINE',
    code: 'Condition A',
    title: 'Main PC Available + Internet Online',
    subtitle: 'Main PC hosts shop LAN database; cloud backup & remote sync active.',
    authority: 'Primary Authority: Main PC Server (Cloud synced)',
    stockRule: 'Live shared stock across all LAN-connected terminals',
    icon: Wifi,
  },
  {
    id: 'LAN_ONLY',
    code: 'Condition B',
    title: 'Internet Unavailable — LAN Available',
    subtitle: 'Local billing continues across shop Wi-Fi/LAN; cloud sync queues automatically.',
    authority: 'Primary Authority: Main PC Server (LAN Only)',
    stockRule: 'Live shared local shop stock; cloud backup queued',
    icon: Network,
  },
  {
    id: 'OFFLINE_INDEPENDENT',
    code: 'Condition C',
    title: 'Main PC Unavailable — Independent Offline Billing',
    subtitle: 'Authorized devices bill independently via local storage & collision-free numbering.',
    authority: 'Local Device Queue (Reconciled when Main PC returns)',
    stockRule: 'Last-synchronized stock snapshot (no fake live stock claim)',
    icon: WifiOff,
  },
];

const FAILURE_SCENARIOS: {
  id: FailureScenarioId;
  title: string;
  description: string;
  expectedOutcome: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'internet_failure',
    title: '1. Internet Failure',
    description: 'Disconnects WAN internet while keeping shop LAN & Main PC online.',
    expectedOutcome: 'Status -> LOCAL SERVER CONNECTED. LAN billing continues; cloud sync queues.',
    icon: CloudOff,
  },
  {
    id: 'main_pc_failure',
    title: '2. Main PC Server Failure',
    description: 'Takes Main PC server offline and switches Counter 2 to independent local billing.',
    expectedOutcome: 'Status -> OFFLINE. Offline invoice format (KS-OFF-POS2-xxxx) activates.',
    icon: Server,
  },
  {
    id: 'router_wifi_failure',
    title: '3. Router / Wi-Fi Failure',
    description: 'Simulates shop Wi-Fi outage isolating mobile & tablet terminals from Main PC.',
    expectedOutcome: 'Disconnected tablet saves local sale to Pending Sync queue with snapshot stock.',
    icon: WifiOff,
  },
  {
    id: 'power_failure',
    title: '4. Sudden Power Failure',
    description: 'Simulates Main PC power outage while battery-backed tablet/mobile continues billing.',
    expectedOutcome: 'Local storage preserves queued bills safely with zero lost transactions.',
    icon: ZapOff,
  },
  {
    id: 'multi_device_offline',
    title: '5. Multiple Devices Billing Independently',
    description: 'Counter 2, Floor Tablet, and Mobile each create offline bills simultaneously.',
    expectedOutcome: 'Unique transaction IDs & device-scoped invoice numbers prevent collisions.',
    icon: MonitorSmartphone,
  },
  {
    id: 'duplicate_sync',
    title: '6. Duplicate Synchronization Retry',
    description: 'Re-submits an already-processed transaction ID to test idempotent sync guard.',
    expectedOutcome: 'Idempotent engine skips duplicate — zero duplicate invoices or stock drops.',
    icon: RefreshCw,
  },
  {
    id: 'last_stock_simultaneous',
    title: '7. Simultaneous Sales of Last Stock',
    description: 'Two disconnected devices both sell the last remaining units of HP Laptop i7.',
    expectedOutcome: 'Both sales preserved; CONFLICT NEEDS REVIEW stock warning flagged for Admin.',
    icon: AlertTriangle,
  },
  {
    id: 'main_server_recovery',
    title: '8. Main PC Server Recovery & Sync',
    description: 'Restores Main PC availability, reconnects authorized devices, and uploads queue.',
    expectedOutcome: 'Validates IDs, reconciles stock movements, updates status honestly.',
    icon: CheckCircle2,
  },
  {
    id: 'conflicting_offline_txns',
    title: '9. Conflicting Offline Transactions',
    description: 'Submits an invoice number collision + revoked device queue item.',
    expectedOutcome: 'Preserves full history without overwriting; flags critical conflicts for review.',
    icon: ShieldAlert,
  },
];

function getStatusTextClass(status: HybridSyncStatus): string {
  switch (status) {
    case 'ONLINE':
    case 'SYNC COMPLETED':
      return 'text-emerald-700';
    case 'LOCAL SERVER CONNECTED':
      return 'text-blue-700';
    case 'SYNCING':
      return 'text-indigo-700';
    case 'PENDING SYNC':
    case 'OFFLINE':
      return 'text-amber-700';
    case 'CONFLICT NEEDS REVIEW':
      return 'text-red-700';
  }
}

export const HybridSyncWorkspace: React.FC<HybridSyncWorkspaceProps> = ({
  hybridState,
  permissions,
  onSetCondition,
  onRunSync,
  onToggleDeviceAuth,
  onResolveConflict,
  onRunFailureScenario,
  onResetHybridDemo,
}) => {
  const [activeTab, setActiveTab] = useState<'devices' | 'queue' | 'conflicts' | 'testing'>(
    'devices',
  );
  const [lastScenarioFeedback, setLastScenarioFeedback] = useState<string | null>(null);

  const liveStatus = useMemo(() => deriveHybridStatus(hybridState), [hybridState]);
  const pendingCount = useMemo(
    () => hybridState.pendingQueue.filter((q) => q.status === 'Pending Sync').length,
    [hybridState.pendingQueue],
  );
  const unresolvedConflicts = useMemo(
    () => hybridState.conflicts.filter((c) => c.status === 'Needs Review'),
    [hybridState.conflicts],
  );

  const canSyncNow = hybridState.condition !== 'OFFLINE_INDEPENDENT';

  return (
    <div data-testid="hybrid-sync-workspace" className="space-y-4">
      {/* Top Honest Architecture Status Banner & KPI Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Hybrid Architecture</span>
              <span aria-hidden="true">·</span>
              <span>Main PC Authority + Independent Offline Billing</span>
            </div>
            <h1 className="text-lg font-bold text-slate-900 mt-0.5">
              Device Management, Sync &amp; Conflict Reconciliation
            </h1>
            <p className="text-xs text-slate-600 mt-1 max-w-2xl">
              Switch operating conditions to verify local LAN billing, independent offline queuing,
              idempotent synchronization, and stock conflict review. Sync never reports false
              completion while Main PC is unreachable.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="hybrid-run-sync-btn"
              onClick={onRunSync}
              disabled={hybridState.isSyncing}
              className={`h-9 px-4 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                canSyncNow
                  ? 'bg-blue-700 hover:bg-blue-800 text-white'
                  : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${hybridState.isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>
                {hybridState.isSyncing
                  ? 'SYNCING...'
                  : canSyncNow
                    ? 'Run Idempotent Sync'
                    : 'Attempt Sync (Main PC Offline)'}
              </span>
            </button>

            <button
              type="button"
              data-testid="hybrid-reset-demo-btn"
              onClick={() => {
                onResetHybridDemo();
                setLastScenarioFeedback(null);
              }}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
            >
              Reset Prototype State
            </button>
          </div>
        </div>

        {/* 4 Tabular Status KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500">Current Sync Status</div>
            <div
              data-testid="hybrid-live-status-label"
              className={`font-mono text-sm font-extrabold mt-1 ${getStatusTextClass(liveStatus)}`}
            >
              {liveStatus}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Snapshot: {hybridState.lastSnapshotTime}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500">Pending Offline Queue</div>
            <div
              data-testid="hybrid-pending-count"
              className="font-mono tabular-nums text-xl font-extrabold text-slate-900 mt-1"
            >
              {pendingCount}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Cloud queued: {hybridState.cloudSyncPendingCount}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500">Unresolved Conflicts</div>
            <div
              data-testid="hybrid-conflict-count"
              className={`font-mono tabular-nums text-xl font-extrabold mt-1 ${
                unresolvedConflicts.length > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {unresolvedConflicts.length}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {unresolvedConflicts.length > 0
                ? 'Requires administrator review'
                : 'No unresolved conflicts'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs text-slate-500">Authorized Terminals</div>
            <div className="font-mono tabular-nums text-xl font-extrabold text-slate-900 mt-1">
              {hybridState.devices.filter((d) => d.authStatus === 'Authorized').length} /{' '}
              {hybridState.devices.length}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Idempotent IDs tracked: {hybridState.processedTransactionIds.length}
            </div>
          </div>
        </div>

        {/* 3 Operating Conditions Selector */}
        <div>
          <div className="text-xs font-bold text-slate-800 mb-2">
            Operating Condition Selector (Live Prototype Control)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {CONDITION_CARDS.map((card) => {
              const Icon = card.icon;
              const selected = hybridState.condition === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  data-testid={`condition-btn-${card.id}`}
                  aria-pressed={selected}
                  onClick={() => onSetCondition(card.id)}
                  className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                    selected
                      ? card.id === 'OFFLINE_INDEPENDENT'
                        ? 'border-amber-500 bg-amber-50/70'
                        : 'border-blue-600 bg-blue-50/60'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-500">{card.code}</span>
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        selected
                          ? card.id === 'OFFLINE_INDEPENDENT'
                            ? 'text-amber-700'
                            : 'text-blue-700'
                          : 'text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="text-xs font-bold text-slate-900 mt-1">{card.title}</div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{card.subtitle}</p>
                  <div className="mt-2 pt-2 border-t border-slate-200/70 text-[11px] text-slate-500 space-y-0.5">
                    <div>{card.authority}</div>
                    <div className="font-medium text-slate-700">{card.stockRule}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {hybridState.lastSyncSummary && (
          <div
            data-testid="hybrid-sync-summary"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>{hybridState.lastSyncSummary}</span>
          </div>
        )}
      </div>

      {/* Section Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-auto">
          <button
            type="button"
            data-testid="hybrid-tab-devices"
            onClick={() => setActiveTab('devices')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
              activeTab === 'devices'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Registered Devices ({hybridState.devices.length})
          </button>
          <button
            type="button"
            data-testid="hybrid-tab-queue"
            onClick={() => setActiveTab('queue')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
              activeTab === 'queue'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Offline Queue ({hybridState.pendingQueue.length})
          </button>
          <button
            type="button"
            data-testid="hybrid-tab-conflicts"
            onClick={() => setActiveTab('conflicts')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
              activeTab === 'conflicts'
                ? 'bg-white text-red-700 shadow-xs'
                : unresolvedConflicts.length > 0
                  ? 'text-red-700 hover:bg-white/60'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Conflicts ({unresolvedConflicts.length})
          </button>
          <button
            type="button"
            data-testid="hybrid-tab-testing"
            onClick={() => setActiveTab('testing')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-1 cursor-pointer ${
              activeTab === 'testing'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Failure Test Lab (9)</span>
          </button>
        </div>

        <div className="text-xs text-slate-500">
          Offline Invoice Format:{' '}
          <span className="font-mono font-semibold text-slate-800">KS-OFF-[DEV]-XXXX</span>
        </div>
      </div>

      {/* TAB 1: ADMIN DEVICE MANAGEMENT TABLE */}
      {activeTab === 'devices' && (
        <div
          data-testid="hybrid-devices-panel"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Admin Device Management</h2>
              <p className="text-xs text-slate-500">
                Registered POS terminals, authorization status, pending local queues, and sync
                state.
              </p>
            </div>
            <div className="text-xs text-slate-500">
              Last Cloud Backup:{' '}
              <span className="font-mono font-semibold text-slate-800">
                {hybridState.lastCloudSync}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Device Name &amp; Role</th>
                  <th className="py-2.5 px-3">Device ID / Prefix</th>
                  <th className="py-2.5 px-3">Last Connection</th>
                  <th className="py-2.5 px-3">Last Sync</th>
                  <th className="py-2.5 px-3 text-right">Pending Txns</th>
                  <th className="py-2.5 px-3">Sync Status</th>
                  <th className="py-2.5 px-3">Authorization</th>
                  <th className="py-2.5 px-4 text-right">Admin Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {hybridState.devices.map((dev) => (
                  <tr key={dev.deviceId} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        {dev.role === 'Main PC Server' ? (
                          <Server className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                        ) : (
                          <Laptop className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                        )}
                        <span>{dev.deviceName}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {dev.role} · LAN {dev.lanIp || 'DHCP'}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700">
                      <div>{dev.deviceId}</div>
                      <div className="text-[11px] text-slate-400">KS-OFF-{dev.deviceCode}-xxxx</div>
                    </td>
                    <td className="py-3 px-3 text-slate-700">{dev.lastConnection}</td>
                    <td className="py-3 px-3 font-mono text-slate-600">{dev.lastSync}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                      {dev.pendingTransactions}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`font-mono text-[11px] font-bold ${getStatusTextClass(
                          dev.syncStatus,
                        )}`}
                      >
                        {dev.syncStatus}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`font-semibold ${
                          dev.authStatus === 'Authorized' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {dev.authStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {dev.role === 'Main PC Server' ? (
                        <span className="text-[11px] text-slate-400">Primary Host</span>
                      ) : (
                        <button
                          type="button"
                          data-testid={`toggle-auth-${dev.deviceId}`}
                          disabled={!permissions.canDeactivate}
                          onClick={() => onToggleDeviceAuth(dev.deviceId)}
                          className="h-7 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {dev.authStatus === 'Authorized' ? (
                            <>
                              <ShieldOff className="w-3 h-3 text-red-600" aria-hidden="true" />
                              <span>Revoke</span>
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                              <span>Authorize</span>
                            </>
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Honest Offline Stock & Authority Rule Note */}
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-600">
            <div className="flex items-start gap-2">
              <HardDrive className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-semibold text-slate-800">Offline Stock Snapshot Rule: </span>
                Disconnected devices bill from their last-synchronized stock snapshot and never
                claim live shared inventory until reconciled on Main PC.
              </div>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-semibold text-slate-800">Idempotent Sync Guarantee: </span>
                Every offline bill carries a unique Transaction ID and device-scoped invoice number
                so retries never create duplicate invoices, payments, or stock deductions.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: OFFLINE QUEUE & SYNC AUDIT LOG */}
      {activeTab === 'queue' && (
        <div data-testid="hybrid-queue-panel" className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Local Device Transaction Queue
                </h2>
                <p className="text-xs text-slate-500">
                  Offline invoices &amp; payments queued with collision-free numbering and
                  idempotency keys.
                </p>
              </div>
            </div>

            {hybridState.pendingQueue.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No offline transactions queued yet. Switch to <strong>Condition C (Offline)</strong>{' '}
                and complete a sale in Billing, or run a scenario in the{' '}
                <strong>Failure Test Lab</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                      <th className="py-2.5 px-4">Offline Invoice &amp; Txn ID</th>
                      <th className="py-2.5 px-3">Device</th>
                      <th className="py-2.5 px-3">Customer / Items</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-4">Sync Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {hybridState.pendingQueue.map((item, idx) => (
                      <tr key={`${item.transactionId}-${idx}`} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-bold text-slate-900">
                            {item.offlineInvoiceNumber}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {item.transactionId}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-800">{item.deviceName}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {item.deviceId}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{item.customer.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {item.items.map((i) => `${i.productName} ×${i.qty}`).join(', ')}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          {formatCurrency(item.grandTotal)}
                        </td>
                        <td className="py-2.5 px-4">
                          <div
                            className={`font-semibold ${
                              item.status === 'Synced'
                                ? 'text-emerald-700'
                                : item.status === 'Pending Sync'
                                  ? 'text-amber-700'
                                  : item.status === 'Duplicate Skipped'
                                    ? 'text-blue-700'
                                    : 'text-red-700'
                            }`}
                          >
                            {item.status}
                          </div>
                          {item.syncNotes && (
                            <div className="text-[11px] text-slate-500 mt-0.5 max-w-xs">
                              {item.syncNotes}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200">
              <h2 className="text-sm font-bold text-slate-900">Synchronization Event Log</h2>
              <p className="text-xs text-slate-500">Immutable local &amp; server sync trail.</p>
            </div>
            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto ks-scroll-y">
              {hybridState.syncLog.map((entry) => (
                <div key={entry.id} className="px-4 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-semibold ${
                        entry.outcome === 'success'
                          ? 'text-emerald-700'
                          : entry.outcome === 'warning'
                            ? 'text-amber-700'
                            : entry.outcome === 'error'
                              ? 'text-red-700'
                              : 'text-slate-900'
                      }`}
                    >
                      {entry.event}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {entry.timestamp}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                    {entry.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CONFLICT NEEDS REVIEW PANEL */}
      {activeTab === 'conflicts' && (
        <div
          data-testid="hybrid-conflicts-panel"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">
              Synchronization Conflict Review (CONFLICT NEEDS REVIEW)
            </h2>
            <p className="text-xs text-slate-500">
              Every sale and stock movement is preserved. Unresolved stock oversells, invoice
              collisions, or revoked device uploads require explicit administrator action.
            </p>
          </div>

          {hybridState.conflicts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No conflicts detected. Run <strong>Scenario 7 (Simultaneous Last Stock)</strong> or{' '}
              <strong>Scenario 9 (Conflicting Offline Transactions)</strong> in the Failure Test Lab
              to inspect conflict handling.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {hybridState.conflicts.map((conf) => (
                <div
                  key={conf.id}
                  data-testid={`conflict-row-${conf.id}`}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1 max-w-3xl">
                    <div className="flex items-center gap-2 text-xs">
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 ${
                          conf.status === 'Needs Review'
                            ? conf.severity === 'critical'
                              ? 'text-red-600'
                              : 'text-amber-600'
                            : 'text-emerald-600'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-bold text-slate-900">{conf.title}</span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`font-mono text-[11px] font-bold ${
                          conf.status === 'Needs Review' ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {conf.status === 'Needs Review' ? 'CONFLICT NEEDS REVIEW' : conf.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{conf.description}</p>
                    <div className="text-[11px] font-mono text-slate-500">
                      Invoices: {conf.affectedInvoiceNumbers.join(', ')} · Txns:{' '}
                      {conf.affectedTransactionIds.join(', ')} · Detected {conf.detectedAt}
                    </div>
                    {conf.resolutionNote && (
                      <div className="text-[11px] text-emerald-700 font-medium">
                        Admin Resolution: {conf.resolutionNote}
                      </div>
                    )}
                  </div>

                  {conf.status === 'Needs Review' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid={`resolve-keep-both-${conf.id}`}
                        onClick={() =>
                          onResolveConflict(
                            conf.id,
                            'Resolved — Kept Both & Flagged Audit',
                            'Preserved both sales and logged stock audit adjustment note without deleting history.',
                          )
                        }
                        className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Keep Both Sales &amp; Flag Audit
                      </button>
                      <button
                        type="button"
                        data-testid={`resolve-reconcile-${conf.id}`}
                        onClick={() =>
                          onResolveConflict(
                            conf.id,
                            'Resolved — Stock Reconciled',
                            'Physical stock verified and reconciled by Administrator.',
                          )
                        }
                        className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Mark Stock Reconciled
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ALL 9 FAILURE & RECOVERY SCENARIO TEST LAB */}
      {activeTab === 'testing' && (
        <div data-testid="hybrid-failure-lab" className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <h2 className="text-sm font-bold text-slate-900">
              Hybrid Failure &amp; Recovery Verification Scenarios (All 9 Confirmed Cases)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Trigger each real-world failure mode to inspect honest status transitions,
              collision-proof offline numbering, idempotent retry safety, and conflict preservation.
            </p>
            {lastScenarioFeedback && (
              <div
                data-testid="scenario-feedback-banner"
                className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-900"
              >
                {lastScenarioFeedback}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {FAILURE_SCENARIOS.map((sc) => {
              const Icon = sc.icon;
              return (
                <div
                  key={sc.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Icon className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                      <h3 className="text-xs font-bold text-slate-900">{sc.title}</h3>
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                      {sc.description}
                    </p>
                    <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">Expected: </span>
                      {sc.expectedOutcome}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`run-scenario-${sc.id}`}
                    onClick={() => {
                      onRunFailureScenario(sc.id);
                      setLastScenarioFeedback(`Executed "${sc.title}" — ${sc.expectedOutcome}`);
                    }}
                    className="h-8 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-blue-700 hover:border-blue-700 hover:text-white text-slate-800 text-xs font-semibold transition-colors cursor-pointer self-start"
                  >
                    Simulate Scenario
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
