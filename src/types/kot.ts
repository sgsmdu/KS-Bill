export type KotDefaultDishCategory =
  | 'Starters'
  | 'Main'
  | 'Side'
  | 'Gravy'
  | 'Pre-Cooked';

export type KotDishCategory = KotDefaultDishCategory | (string & {});

export type KotStationType = 'Main' | 'Side' | 'Starters';

export type KotItemStatus = 'pending' | 'in_progress' | 'done' | 'cancelled';

export type KotOrderType = 'dine_in' | 'parcel' | 'delivery';

export type KotWaitTimerBand = 'green' | 'amber' | 'red';

export interface KotDishMaster {
  id: string;
  productId?: string;
  name: string;
  shortCode: string;
  category: KotDishCategory;
  rate?: number;
  taxRate?: number;
  cookTimeSec: number; // cook_time_sec
  prepBufferSec: number; // prep_buffer_sec
  station: string; // Primary station (e.g. 'Main', 'Side', 'Starters', 'Tandoor', 'Juice')
  cooktopId: string;
  batchUnitsPerSlot: number; // batch_units_per_slot (e.g. 2 dosas / slot)
  printerName?: string; // Optional category/item-specific kitchen printer
  rawMaterialIds?: string[]; // Raw material stock item IDs linked to this dish
  soldOut?: boolean; // Stop / Sold-Out toggle (blocks new selection; open KOTs remain intact)
}

export interface KotCooktopConfig {
  id: string;
  name: string;
  station: string;
  totalSlots: number; // burner / slot capacity
  defaultUnitsPerSlot: number;
}

export interface KotCookProfile {
  id: string;
  name: string;
  assignedDisplayIds: string[];
  active: boolean;
}

export interface KotDisplayConfig {
  id: string;
  name: string;
  station: string;
  allowedCategories: KotDishCategory[];
  allowedDishIds: string[]; // Specific extra interchangeable dish IDs
}

export interface TablePlateColorConfig {
  tableNumber: string;
  tableLabel: string;
  seatCount?: number; // Capacity 1..N (e.g., A-1..A-6); defaults to 4 if unset
  plateColorName: string;
  plateColorHex: string;
  tokenNumber?: string; // Admin-editable Table-Number Token (e.g., TOK-01)
}

export type KotStaffRole = 'table_servant' | 'kitchen_master' | 'store_keeper';
export type KotServantBillingStyle = 'touch' | 'numeric';

export interface KotLocalStaffAccount {
  id: string;
  businessId: string;
  linkedShopEmail?: string; // Normalized shop email linked to this local sub-account
  name: string;
  username: string;
  pinSalt: string; // Per-record cryptographic salt
  pinHash: string; // Salted SHA-256 hash (`sha256$<salt>$<hex>`)
  /** Deprecated legacy field — cleared when saved; used only for one-time migration on load. */
  pinOrPassword?: string;
  role: KotStaffRole;
  servantBillingStyle: KotServantBillingStyle;
  assignedStation?: string; // Station binding under Kitchen Mail ID (e.g., Main, Side, Gravy, Starters)
  assignedDisplayIds: string[]; // Empty or subset -> all or specific Kitchen Master displays
  active: boolean;
  createdAt: string;
}

export interface KotStoreTransferRecord {
  id: string;
  businessId: string;
  timestamp: string;
  transferredBy: string;
  itemId: string;
  itemName: string;
  unit: string;
  qty: number;
  fromRoom: 'Store Room';
  toRoom: 'Kitchen Stock Room';
  storeStockBefore: number;
  storeStockAfter: number;
  kitchenStockAfter: number;
  note?: string;
}

export interface KotSeatOrderItem {
  dishId: string;
  productId?: string;
  name: string;
  shortCode: string;
  qty: number;
  rate: number;
  taxRate: number;
  note?: string;
  modifiers?: string[];
  kotNumbers: string[];
  stockDeductedOnKot?: boolean;
}

export interface KotTableSeatSession {
  seatKey: string; // `${tableNumber}::${seatNumber}`
  tableNumber: string;
  tableLabel: string;
  seatNumber: number;
  seatLabel: string; // e.g., `T1-1` or `A-2`
  plateColorName: string;
  plateColorHex: string;
  tokenNumber?: string;
  orderType?: KotOrderType;
  status: 'idle' | 'open';
  billRequested?: boolean;
  billRequestedAt?: string;
  openedAt?: string;
  openedBy?: string;
  orders: KotSeatOrderItem[];
}

export interface KotTicketItem {
  id: string;
  ticketId: string;
  dishId: string;
  dishName: string;
  shortCode: string;
  category: KotDishCategory;
  qty: number;
  doneQty: number;
  station: string;
  displayId: string;
  cooktopId: string;
  cookTimeSec: number;
  prepBufferSec: number;
  batchUnitsPerSlot: number;
  status: KotItemStatus;
  assignedCookId?: string;
  assignedCookName?: string;
  pulledFromDisplayId?: string;
  note?: string;
  modifiers?: string[];
  printerName?: string;
  startedAt?: string;
  doneAt?: string;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
}

export interface KotTicket {
  id: string;
  businessId: string;
  kotNumber: string;
  orderType: KotOrderType;
  tableNumber: string;
  tableLabel: string;
  seatNumber?: number;
  seatLabel?: string;
  plateColorName: string;
  plateColorHex: string;
  tokenNumber?: string;
  customerNotes: string;
  createdAt: string;
  createdBy: string;
  servantName?: string;
  paymentTag?: 'paid' | 'pay_later';
  stockDeductedOnKot?: boolean;
  reprintCount?: number;
  voided?: boolean;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
  items: KotTicketItem[];
  expoVerified?: boolean;
  expoVerifiedAt?: string;
  expoPlateCheckColor?: string;
  expoMismatchWarning?: string;
}

export interface KotActiveBatch {
  id: string;
  businessId: string;
  cooktopId: string;
  displayId: string;
  cookId?: string;
  cookName?: string;
  lockedSlots: number;
  startedAt: string;
  doneAt?: string;
  label: string;
  overridden?: boolean;
  items: {
    ticketId: string;
    kotNumber: string;
    ticketItemId: string;
    dishId: string;
    dishName: string;
    tableNumber: string;
    plateColorName: string;
    plateColorHex: string;
    batchQty: number;
  }[];
}

export interface KotBatchSuggestion {
  id: string;
  cooktopId: string;
  cooktopName: string;
  displayId: string;
  station: string;
  slotsNeeded: number;
  canStartNow: boolean;
  reasonIfBlocked?: string;
  isCrossTable: boolean;
  maxWaitTriggered: boolean;
  priorityScore: number;
  estimatedTotalSec: number;
  summaryLabel: string;
  nextWaveLabel?: string;
  entries: {
    ticketId: string;
    kotNumber: string;
    ticketItemId: string;
    dishId: string;
    dishName: string;
    tableNumber: string;
    plateColorName: string;
    plateColorHex: string;
    suggestedQty: number;
    remainingAfterBatch: number;
    orderAgeSec: number;
  }[];
}

export interface KotSchedulerSettings {
  maxWaitThresholdSec: number;
  numberOfCooks: number;
  autoBalanceCooks: boolean;
  enableDisplayInterchange?: boolean;
  primaryDisplayId?: string;
  secondaryDisplayId?: string;
  deductStockOnKot: boolean; // Default OFF; final bill save deducts unless enabled
  requireRawMaterialForMenuItems: boolean; // Toggle: require raw material when adding new food menu item
  kotCommonEmail?: string; // Account (c) Common KOT Login Mail ID -> Table Servant local PIN accounts
  kitchenMailEmail?: string; // Account (d) Kitchen Mail ID -> Station-specific Kitchen Master local accounts
  defaultKitchenPrinter?: string;
  stationPrinters?: Record<string, string>; // Category/station -> Printer name (Tandoor, Juice, Main Kitchen)
}

export interface KotAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action:
    | 'kot_created'
    | 'kot_reprinted'
    | 'kot_voided'
    | 'batch_started'
    | 'batch_done'
    | 'item_done'
    | 'scheduler_skipped'
    | 'scheduler_override'
    | 'waiting_list_moved'
    | 'waiting_list_restored'
    | 'take_order'
    | 'take_order_blocked'
    | 'expo_verified'
    | 'expo_mismatch'
    | 'settings_updated'
    | 'category_updated'
    | 'store_to_kitchen_transfer'
    | 'kot_parcel_sent'
    | 'staff_created'
    | 'dish_updated'
    | 'dish_deleted'
    | 'dish_sold_out_toggled'
    | 'seat_opened'
    | 'seat_transferred'
    | 'seat_merged'
    | 'bill_requested'
    | 'seat_closed_to_cashier';
  detail: string;
}

export interface KotBusinessBucket {
  businessId: string;
  kotSeq: number;
  settings: KotSchedulerSettings;
  dishCategories: string[]; // Editable categories (starts with Starters, Main, Side, Gravy, Pre-Cooked)
  dishes: KotDishMaster[];
  cooktops: KotCooktopConfig[];
  cooks: KotCookProfile[];
  displays: KotDisplayConfig[];
  tablePlates: TablePlateColorConfig[];
  staffAccounts: KotLocalStaffAccount[];
  seatSessions: KotTableSeatSession[];
  kitchenStockBalances: Record<string, number>;
  storeTransfers: KotStoreTransferRecord[];
  skippedSuggestionIds: string[];
  waitingListItemIds: string[];
  tickets: KotTicket[];
  activeBatches: KotActiveBatch[];
  auditLogs: KotAuditEntry[];
}
