export type KotDishCategory =
  | 'Starters'
  | 'Main'
  | 'Side'
  | 'Gravy'
  | 'Pre-Cooked';

export type KotStationType = 'Main' | 'Side' | 'Starters';

export type KotItemStatus = 'pending' | 'in_progress' | 'done' | 'cancelled';

export interface KotDishMaster {
  id: string;
  productId?: string;
  name: string;
  shortCode: string;
  category: KotDishCategory;
  cookTimeSec: number; // cook_time_sec
  prepBufferSec: number; // prep_buffer_sec
  station: string; // Primary station (e.g. 'Main', 'Side', 'Starters')
  cooktopId: string;
  batchUnitsPerSlot: number; // batch_units_per_slot (e.g. 2 dosas / slot)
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
  plateColorName: string;
  plateColorHex: string;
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
  startedAt?: string;
  doneAt?: string;
}

export interface KotTicket {
  id: string;
  businessId: string;
  kotNumber: string;
  tableNumber: string;
  tableLabel: string;
  plateColorName: string;
  plateColorHex: string;
  customerNotes: string;
  createdAt: string;
  createdBy: string;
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
}

export interface KotAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action:
    | 'kot_created'
    | 'batch_started'
    | 'batch_done'
    | 'item_done'
    | 'take_order'
    | 'take_order_blocked'
    | 'expo_verified'
    | 'expo_mismatch'
    | 'settings_updated';
  detail: string;
}

export interface KotBusinessBucket {
  businessId: string;
  kotSeq: number;
  settings: KotSchedulerSettings;
  dishes: KotDishMaster[];
  cooktops: KotCooktopConfig[];
  cooks: KotCookProfile[];
  displays: KotDisplayConfig[];
  tablePlates: TablePlateColorConfig[];
  tickets: KotTicket[];
  activeBatches: KotActiveBatch[];
  auditLogs: KotAuditEntry[];
}
