import {
  HybridOperatingCondition,
  HybridState,
  HybridSyncStatus,
  QueuedOfflineTransaction,
  RegisteredDevice,
  SyncAuditEntry,
  SyncConflictRecord,
} from '../types/hybrid';
import { ManagedProduct, StockMovement } from '../types/inventory';
import { applyStockMovement } from './inventoryLogic';

export function formatHybridTimestamp(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * Generates a collision-proof device-scoped offline invoice number.
 * Example: KS-OFF-POS2-0001
 */
export function generateOfflineInvoiceNumber(deviceCode: string, seq: number): string {
  const cleanCode = deviceCode.replace(/[^A-Z0-9]/gi, '').toUpperCase() || 'DEV';
  return `KS-OFF-${cleanCode}-${String(seq).padStart(4, '0')}`;
}

/**
 * Generates a globally unique idempotency transaction ID scoped to device + sequence + entropy.
 */
export function generateUniqueTransactionId(deviceCode: string, seq: number): string {
  const cleanCode = deviceCode.replace(/[^A-Z0-9]/gi, '').toUpperCase() || 'DEV';
  const stamp = Date.now().toString(36).toUpperCase();
  return `TXN-${cleanCode}-${stamp}-${String(seq).padStart(3, '0')}`;
}

/**
 * Computes the honest top-level UI status from real hybrid state.
 * Never reports ONLINE or SYNC COMPLETED when Main PC is unavailable or unresolved conflicts exist.
 */
export function deriveHybridStatus(state: HybridState): HybridSyncStatus {
  if (state.isSyncing) return 'SYNCING';

  const unresolvedConflicts = state.conflicts.filter((c) => c.status === 'Needs Review').length;
  if (unresolvedConflicts > 0) return 'CONFLICT NEEDS REVIEW';

  const pendingOffline = state.pendingQueue.filter((q) => q.status === 'Pending Sync').length;

  if (state.condition === 'OFFLINE_INDEPENDENT') {
    return pendingOffline > 0 ? 'PENDING SYNC' : 'OFFLINE';
  }

  if (pendingOffline > 0) {
    return 'PENDING SYNC';
  }

  if (state.condition === 'LAN_ONLY') {
    return 'LOCAL SERVER CONNECTED';
  }

  if (state.lastSyncSummary && state.cloudSyncPendingCount === 0) {
    return 'SYNC COMPLETED';
  }

  return 'ONLINE';
}

export function createInitialHybridState(): HybridState {
  const devices: RegisteredDevice[] = [
    {
      deviceId: 'KS-MAIN-PC-01',
      deviceCode: 'MAIN',
      deviceName: 'Main Counter PC (Primary Server)',
      role: 'Main PC Server',
      isCurrentDevice: true,
      lastConnection: 'Connected now',
      lastSync: 'Today, 10:35 AM',
      pendingTransactions: 0,
      syncStatus: 'LOCAL SERVER CONNECTED',
      authStatus: 'Authorized',
      lanIp: '192.168.1.10',
    },
    {
      deviceId: 'KS-CTR-PC-02',
      deviceCode: 'POS2',
      deviceName: 'Billing Counter 2 (Windows POS)',
      role: 'Counter PC',
      lastConnection: 'Connected now (LAN)',
      lastSync: 'Today, 10:35 AM',
      pendingTransactions: 0,
      syncStatus: 'LOCAL SERVER CONNECTED',
      authStatus: 'Authorized',
      lanIp: '192.168.1.24',
    },
    {
      deviceId: 'KS-TAB-03',
      deviceCode: 'TAB3',
      deviceName: 'Floor Sales Tablet (iPad / PWA)',
      role: 'Tablet POS',
      lastConnection: 'Connected now (Wi-Fi LAN)',
      lastSync: 'Today, 10:34 AM',
      pendingTransactions: 0,
      syncStatus: 'LOCAL SERVER CONNECTED',
      authStatus: 'Authorized',
      lanIp: '192.168.1.41',
    },
    {
      deviceId: 'KS-MOB-04',
      deviceCode: 'MOB4',
      deviceName: 'Express Queue Mobile (Android)',
      role: 'Mobile Billing',
      lastConnection: '2 mins ago (Wi-Fi LAN)',
      lastSync: 'Today, 10:32 AM',
      pendingTransactions: 0,
      syncStatus: 'ONLINE',
      authStatus: 'Authorized',
      lanIp: '192.168.1.58',
    },
  ];

  return {
    condition: 'MAIN_PC_ONLINE',
    cloudSyncPendingCount: 0,
    lastCloudSync: 'Today, 10:35 AM',
    lastSnapshotTime: 'Today, 10:35 AM',
    currentDeviceId: 'KS-CTR-PC-02',
    offlineSeqByDevice: {
      MAIN: 1,
      POS2: 1,
      TAB3: 1,
      MOB4: 1,
    },
    devices,
    pendingQueue: [],
    processedTransactionIds: [],
    conflicts: [],
    syncLog: [
      {
        id: 'slog-init-1',
        timestamp: '10:35:00 AM',
        event: 'Main PC Server Ready',
        detail: 'Main Counter PC (192.168.1.10) active as local transaction authority; cloud sync healthy.',
        outcome: 'success',
      },
    ],
    isSyncing: false,
    lastSyncSummary: null,
  };
}

/**
 * Transitions the hybrid operating condition cleanly and updates honest device connection states.
 */
export function setHybridCondition(
  state: HybridState,
  nextCondition: HybridOperatingCondition,
  reason?: string,
): HybridState {
  const now = formatHybridTimestamp();
  const nextDevices: RegisteredDevice[] = state.devices.map((d) => {
    const devPending = state.pendingQueue.filter(
      (q) => q.deviceId === d.deviceId && q.status === 'Pending Sync',
    ).length;

    if (nextCondition === 'OFFLINE_INDEPENDENT') {
      if (d.role === 'Main PC Server') {
        return {
          ...d,
          lastConnection: `Unreachable since ${now}`,
          syncStatus: 'OFFLINE',
          pendingTransactions: devPending,
        };
      }
      return {
        ...d,
        lastConnection: 'Disconnected from Main PC',
        syncStatus: devPending > 0 ? 'PENDING SYNC' : 'OFFLINE',
        pendingTransactions: devPending,
      };
    }

    if (nextCondition === 'LAN_ONLY') {
      return {
        ...d,
        lastConnection: d.role === 'Main PC Server' ? 'Active (LAN Primary)' : 'Connected (LAN Only)',
        syncStatus: devPending > 0 ? 'PENDING SYNC' : 'LOCAL SERVER CONNECTED',
        pendingTransactions: devPending,
      };
    }

    return {
      ...d,
      lastConnection: 'Connected now',
      syncStatus: devPending > 0 ? 'PENDING SYNC' : 'ONLINE',
      pendingTransactions: devPending,
    };
  });

  const eventTitle =
    nextCondition === 'MAIN_PC_ONLINE'
      ? 'Main PC & Internet Online'
      : nextCondition === 'LAN_ONLY'
        ? 'Internet Unavailable — LAN Billing Active'
        : 'Main PC Unavailable — Independent Offline Billing';

  const logEntry: SyncAuditEntry = {
    id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    timestamp: now,
    event: eventTitle,
    detail:
      reason ||
      (nextCondition === 'MAIN_PC_ONLINE'
        ? 'Local LAN server and cloud sync both reachable.'
        : nextCondition === 'LAN_ONLY'
          ? 'Shop LAN continues billing on Main PC; cloud synchronization queued until internet returns.'
          : 'Authorized devices switched to secure local storage with collision-free offline invoice numbering.'),
    outcome:
      nextCondition === 'MAIN_PC_ONLINE'
        ? 'success'
        : nextCondition === 'LAN_ONLY'
          ? 'warning'
          : 'error',
  };

  return {
    ...state,
    condition: nextCondition,
    devices: nextDevices,
    lastSyncSummary: nextCondition === 'OFFLINE_INDEPENDENT' ? null : state.lastSyncSummary,
    syncLog: [logEntry, ...state.syncLog.slice(0, 29)],
  };
}

/**
 * Enqueues an offline transaction onto the local device queue without claiming live server sync.
 */
export function enqueueOfflineTransaction(
  state: HybridState,
  txn: Omit<QueuedOfflineTransaction, 'transactionId' | 'offlineInvoiceNumber' | 'status'>,
  explicitInvoiceNumber?: string,
  explicitTxnId?: string,
): { nextState: HybridState; transaction: QueuedOfflineTransaction } {
  const nextSeq = state.offlineSeqByDevice[txn.deviceCode] ?? 1;
  const offlineInvoiceNumber =
    explicitInvoiceNumber || generateOfflineInvoiceNumber(txn.deviceCode, nextSeq);
  const transactionId = explicitTxnId || generateUniqueTransactionId(txn.deviceCode, nextSeq);

  const fullTxn: QueuedOfflineTransaction = {
    ...txn,
    transactionId,
    offlineInvoiceNumber,
    status: 'Pending Sync',
  };

  const nextQueue = [fullTxn, ...state.pendingQueue];
  const nextDevices = state.devices.map((d) => {
    if (d.deviceId !== txn.deviceId) return d;
    const count = nextQueue.filter(
      (q) => q.deviceId === d.deviceId && q.status === 'Pending Sync',
    ).length;
    return {
      ...d,
      pendingTransactions: count,
      syncStatus: 'PENDING SYNC' as HybridSyncStatus,
    };
  });

  const logEntry: SyncAuditEntry = {
    id: `slog-q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: formatHybridTimestamp(),
    event: `Queued ${txn.type}`,
    detail: `${offlineInvoiceNumber} (${transactionId}) saved locally on ${txn.deviceName}. Awaiting Main PC reconnection.`,
    outcome: 'warning',
  };

  return {
    transaction: fullTxn,
    nextState: {
      ...state,
      offlineSeqByDevice: {
        ...state.offlineSeqByDevice,
        [txn.deviceCode]: nextSeq + 1,
      },
      devices: nextDevices,
      pendingQueue: nextQueue,
      lastSyncSummary: null,
      syncLog: [logEntry, ...state.syncLog.slice(0, 29)],
    },
  };
}

export interface ReconcileResult {
  nextHybridState: HybridState;
  nextProducts: ManagedProduct[];
  nextMovements: StockMovement[];
  processedCount: number;
  skippedDuplicates: number;
  newConflicts: SyncConflictRecord[];
  blockedReason?: string;
}

/**
 * Idempotent synchronization and conflict reconciliation engine.
 * - Refuses sync honestly when Main PC is unavailable (OFFLINE_INDEPENDENT).
 * - Never processes the same transactionId twice (idempotent guard).
 * - Preserves every sale and stock movement; never silently overwrites or deletes history.
 * - Flags stock oversell / last-stock simultaneous sales and unauthorized device queues for Admin review.
 */
export function reconcileOfflineQueue(params: {
  hybridState: HybridState;
  products: ManagedProduct[];
  movements: StockMovement[];
  existingInvoiceNumbers: string[];
}): ReconcileResult {
  const { hybridState, products, movements, existingInvoiceNumbers } = params;
  const now = formatHybridTimestamp();

  // Honest guard: Cannot synchronize with Main PC when Main PC is unavailable
  if (hybridState.condition === 'OFFLINE_INDEPENDENT') {
    const logEntry: SyncAuditEntry = {
      id: `slog-block-${Date.now()}`,
      timestamp: now,
      event: 'Sync Blocked — Main PC Unavailable',
      detail: 'Cannot synchronize pending transactions while Main PC server is unreachable. Local queue remains safely preserved.',
      outcome: 'error',
    };
    return {
      nextHybridState: {
        ...hybridState,
        isSyncing: false,
        syncLog: [logEntry, ...hybridState.syncLog.slice(0, 29)],
      },
      nextProducts: products,
      nextMovements: movements,
      processedCount: 0,
      skippedDuplicates: 0,
      newConflicts: [],
      blockedReason: 'Main PC server is currently unavailable. Reconnect Main PC first.',
    };
  }

  const processedSet = new Set(hybridState.processedTransactionIds);
  const seenInvoices = new Set(existingInvoiceNumbers.map((n) => n.toUpperCase()));

  let workingProducts = [...products];
  let workingMovements = [...movements];
  const newConflicts: SyncConflictRecord[] = [];
  let processedCount = 0;
  let skippedDuplicates = 0;

  // Process oldest pending transactions first (FIFO)
  const pendingChronological = [...hybridState.pendingQueue]
    .filter((t) => t.status === 'Pending Sync')
    .reverse();

  const updatedStatusMap = new Map<
    string,
    { status: QueuedOfflineTransaction['status']; syncNotes: string }
  >();

  // Track raw stock levels including potential negative overshoot for honest conflict detection
  const rawStockTracker = new Map<string, number>();
  for (const p of workingProducts) {
    rawStockTracker.set(p.id, p.stock);
  }

  for (const txn of pendingChronological) {
    const device = hybridState.devices.find((d) => d.deviceId === txn.deviceId);

    // 1. Idempotency check — NEVER process the same transaction ID twice
    if (processedSet.has(txn.transactionId)) {
      skippedDuplicates += 1;
      updatedStatusMap.set(txn.transactionId, {
        status: 'Duplicate Skipped',
        syncNotes: 'Idempotent sync guard: transaction ID already processed on Main PC (skipped without duplication).',
      });
      continue;
    }

    // 2. Device authorization check
    if (device && device.authStatus === 'Revoked') {
      const conflict: SyncConflictRecord = {
        id: `conf-auth-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind: 'UNAUTHORIZED_DEVICE_QUEUE',
        severity: 'critical',
        title: `Revoked Device Upload Flagged (${txn.deviceName})`,
        description: `Transaction ${txn.offlineInvoiceNumber} (${txn.transactionId}) arrived from revoked device ${txn.deviceId}. Sale preserved for administrator review.`,
        affectedTransactionIds: [txn.transactionId],
        affectedInvoiceNumbers: [txn.offlineInvoiceNumber],
        detectedAt: now,
        status: 'Needs Review',
      };
      newConflicts.push(conflict);
      updatedStatusMap.set(txn.transactionId, {
        status: 'Conflict Flagged',
        syncNotes: 'Device authorization revoked — held for Admin review without deleting transaction.',
      });
      continue;
    }

    // 3. Invoice number collision check
    const invUpper = txn.offlineInvoiceNumber.toUpperCase();
    let txnHasConflict = false;
    if (seenInvoices.has(invUpper)) {
      txnHasConflict = true;
      newConflicts.push({
        id: `conf-inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind: 'DUPLICATE_INVOICE_COLLISION',
        severity: 'critical',
        title: `Invoice Number Collision: ${txn.offlineInvoiceNumber}`,
        description: `Invoice ${txn.offlineInvoiceNumber} already exists on Main PC. Offline sale (${txn.transactionId}) was preserved under review rather than overwriting existing history.`,
        affectedTransactionIds: [txn.transactionId],
        affectedInvoiceNumbers: [txn.offlineInvoiceNumber],
        detectedAt: now,
        status: 'Needs Review',
      });
    } else {
      seenInvoices.add(invUpper);
    }

    // 4. Reconcile stock movements & detect last-stock oversell conflicts
    for (const item of txn.items) {
      const currentRaw = rawStockTracker.get(item.productId) ?? 0;
      const projectedAfter = currentRaw - item.qty;
      rawStockTracker.set(item.productId, projectedAfter);

      if (projectedAfter < 0) {
        txnHasConflict = true;
        newConflicts.push({
          id: `conf-stk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          kind: 'LAST_STOCK_OVERSOLD',
          severity: 'warning',
          title: `Stock Reconciliation Warning: ${item.productName}`,
          description: `Offline sale ${txn.offlineInvoiceNumber} on ${txn.deviceName} sold ${item.qty} unit(s) using snapshot stock (${item.snapshotStockAtSale}), but Main PC only had ${Math.max(0, currentRaw)} remaining (shortfall of ${Math.abs(projectedAfter)}). Both sales & movements preserved.`,
          affectedTransactionIds: [txn.transactionId],
          affectedInvoiceNumbers: [txn.offlineInvoiceNumber],
          productId: item.productId,
          productName: item.productName,
          expectedStock: currentRaw,
          resultingStock: projectedAfter,
          detectedAt: now,
          status: 'Needs Review',
        });
      }

      const applied = applyStockMovement(workingProducts, workingMovements, {
        productId: item.productId,
        type: 'Confirmed Sales Invoice',
        deltaQty: -item.qty,
        reference: txn.offlineInvoiceNumber,
        employee: `${txn.deviceName} (Synced)`,
        notes: `Synced offline txn ${txn.transactionId} from ${txn.deviceId}`,
        syncStatus: 'Synced',
      });
      workingProducts = applied.products;
      workingMovements = applied.movements;
    }

    processedSet.add(txn.transactionId);
    processedCount += 1;

    updatedStatusMap.set(txn.transactionId, {
      status: txnHasConflict ? 'Conflict Flagged' : 'Synced',
      syncNotes: txnHasConflict
        ? 'Sale preserved & stock movement logged; conflict flagged for Admin review.'
        : 'Validated & reconciled on Main PC (idempotent).',
    });
  }

  const nextQueue = hybridState.pendingQueue.map((q) => {
    if (q.status !== 'Pending Sync') return q;
    const upd = updatedStatusMap.get(q.transactionId);
    return upd ? { ...q, status: upd.status, syncNotes: upd.syncNotes } : q;
  });

  const nextConflicts = [...newConflicts, ...hybridState.conflicts];
  const hasUnresolved = nextConflicts.some((c) => c.status === 'Needs Review');

  const cloudSyncedNow = hybridState.condition === 'MAIN_PC_ONLINE';
  const nextCloudPending = cloudSyncedNow ? 0 : hybridState.cloudSyncPendingCount + processedCount;

  const nextDevices: RegisteredDevice[] = hybridState.devices.map((d) => {
    const devPending = nextQueue.filter(
      (q) => q.deviceId === d.deviceId && q.status === 'Pending Sync',
    ).length;
    const devHasConflict = nextConflicts.some(
      (c) =>
        c.status === 'Needs Review' &&
        c.affectedTransactionIds.some((id) =>
          nextQueue.some((q) => q.transactionId === id && q.deviceId === d.deviceId),
        ),
    );
    return {
      ...d,
      lastSync: `Today, ${now}`,
      pendingTransactions: devPending,
      syncStatus: devHasConflict
        ? 'CONFLICT NEEDS REVIEW'
        : devPending > 0
          ? 'PENDING SYNC'
          : cloudSyncedNow
            ? 'SYNC COMPLETED'
            : 'LOCAL SERVER CONNECTED',
    };
  });

  const summaryMsg =
    processedCount === 0 && skippedDuplicates === 0 && hybridState.cloudSyncPendingCount === 0
      ? 'All devices are already synchronized with Main PC.'
      : `Synced ${processedCount} transaction(s), skipped ${skippedDuplicates} duplicate(s), ${newConflicts.length} conflict(s) flagged.${
          cloudSyncedNow ? ' Cloud backup updated.' : ' Cloud sync queued (LAN-only mode).'
        }`;

  const logEntry: SyncAuditEntry = {
    id: `slog-sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now,
    event: hasUnresolved ? 'Sync Finished with Conflicts' : 'Idempotent Sync Completed',
    detail: summaryMsg,
    outcome: hasUnresolved ? 'warning' : 'success',
  };

  return {
    nextHybridState: {
      ...hybridState,
      isSyncing: false,
      cloudSyncPendingCount: nextCloudPending,
      lastCloudSync: cloudSyncedNow ? `Today, ${now}` : hybridState.lastCloudSync,
      lastSnapshotTime: `Today, ${now}`,
      devices: nextDevices,
      pendingQueue: nextQueue,
      processedTransactionIds: Array.from(processedSet),
      conflicts: nextConflicts,
      lastSyncSummary: summaryMsg,
      syncLog: [logEntry, ...hybridState.syncLog.slice(0, 29)],
    },
    nextProducts: workingProducts,
    nextMovements: workingMovements,
    processedCount,
    skippedDuplicates,
    newConflicts,
  };
}
