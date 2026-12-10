import { CartItem, Customer, PaymentMethod } from './billing';

/**
 * Three confirmed KS Billing Hybrid Architecture operating conditions:
 * A. MAIN_PC_ONLINE      - Main PC available + Internet available (LAN server + cloud sync)
 * B. LAN_ONLY            - Internet unavailable, Main PC LAN available (local billing continues)
 * C. OFFLINE_INDEPENDENT - Main PC unavailable, authorized device bills independently offline
 */
export type HybridOperatingCondition =
  | 'MAIN_PC_ONLINE'
  | 'LAN_ONLY'
  | 'OFFLINE_INDEPENDENT';

/**
 * Exact confirmed Hybrid Architecture UI status values.
 */
export type HybridSyncStatus =
  | 'ONLINE'
  | 'LOCAL SERVER CONNECTED'
  | 'OFFLINE'
  | 'PENDING SYNC'
  | 'SYNCING'
  | 'SYNC COMPLETED'
  | 'CONFLICT NEEDS REVIEW';

export type DeviceRole = 'Main PC Server' | 'Counter PC' | 'Tablet POS' | 'Mobile Billing';

export type DeviceAuthStatus = 'Authorized' | 'Revoked';

export interface RegisteredDevice {
  deviceId: string;
  deviceCode: string; // Short code for collision-free offline invoice numbers (e.g. POS1, TAB2, MOB3)
  deviceName: string;
  role: DeviceRole;
  isCurrentDevice?: boolean;
  lastConnection: string;
  lastSync: string;
  pendingTransactions: number;
  syncStatus: HybridSyncStatus;
  authStatus: DeviceAuthStatus;
  lanIp?: string;
}

export type QueuedTransactionType = 'Offline Invoice' | 'Payment Receipt' | 'Stock Adjustment';

export interface QueuedOfflineTransaction {
  transactionId: string; // Globally unique idempotency key (e.g. TXN-POS2-1765392000-01)
  deviceId: string;
  deviceName: string;
  deviceCode: string;
  type: QueuedTransactionType;
  offlineInvoiceNumber: string; // Collision-proof device-scoped number (e.g. KS-OFF-POS2-0001)
  createdAt: string;
  customer: Customer;
  items: {
    productId: string;
    productName: string;
    qty: number;
    rate: number;
    snapshotStockAtSale: number;
  }[];
  grandTotal: number;
  paymentMethod: PaymentMethod;
  amountTendered: number;
  status: 'Pending Sync' | 'Synced' | 'Duplicate Skipped' | 'Conflict Flagged';
  syncNotes?: string;
}

export type SyncConflictKind =
  | 'LAST_STOCK_OVERSOLD'
  | 'DUPLICATE_INVOICE_COLLISION'
  | 'UNAUTHORIZED_DEVICE_QUEUE'
  | 'PRICE_OR_LEDGER_MISMATCH';

export interface SyncConflictRecord {
  id: string;
  kind: SyncConflictKind;
  severity: 'warning' | 'critical';
  title: string;
  description: string;
  affectedTransactionIds: string[];
  affectedInvoiceNumbers: string[];
  productId?: string;
  productName?: string;
  expectedStock?: number;
  resultingStock?: number;
  detectedAt: string;
  status: 'Needs Review' | 'Resolved — Kept Both & Flagged Audit' | 'Resolved — Stock Reconciled';
  resolutionNote?: string;
}

export interface SyncAuditEntry {
  id: string;
  timestamp: string;
  event: string;
  detail: string;
  outcome: 'info' | 'success' | 'warning' | 'error';
}

export type FailureScenarioId =
  | 'internet_failure'
  | 'main_pc_failure'
  | 'router_wifi_failure'
  | 'power_failure'
  | 'multi_device_offline'
  | 'duplicate_sync'
  | 'last_stock_simultaneous'
  | 'main_server_recovery'
  | 'conflicting_offline_txns';

export interface HybridState {
  condition: HybridOperatingCondition;
  cloudSyncPendingCount: number;
  lastCloudSync: string;
  lastSnapshotTime: string;
  currentDeviceId: string;
  offlineSeqByDevice: Record<string, number>;
  devices: RegisteredDevice[];
  pendingQueue: QueuedOfflineTransaction[];
  processedTransactionIds: string[];
  conflicts: SyncConflictRecord[];
  syncLog: SyncAuditEntry[];
  isSyncing: boolean;
  lastSyncSummary: string | null;
}

export interface OfflineCheckoutPayload {
  cart: CartItem[];
  customer: Customer;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  amountTendered: number;
}
