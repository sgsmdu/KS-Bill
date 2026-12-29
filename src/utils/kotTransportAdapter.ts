/**
 * Clean transport adapter interfaces for future multi-device Firestore sync
 * and LAN KOT kitchen printer/display broadcasting.
 * Local implementation is synchronous/in-memory; network transports plug in later.
 */
import { KotBusinessBucket, KotTicket } from '../types/kot';
import { loadKotBucket, saveKotBucket } from '../services/kotStore';
import { StorageLike } from '../services/platformStore';

export type KotTransportMode = 'local_only' | 'lan_hub_adapter' | 'firestore_cloud_adapter';

export interface KotBroadcastResult {
  dispatched: boolean;
  printerRoutings: { printerName: string; itemCount: number }[];
  transportMode: KotTransportMode;
}

export interface KotSyncTransportAdapter {
  readonly mode: KotTransportMode;
  loadBucket(businessId: string): Promise<KotBusinessBucket> | KotBusinessBucket;
  saveBucket(businessId: string, bucket: KotBusinessBucket): Promise<void> | void;
  dispatchKotTicket(ticket: KotTicket, bucket: KotBusinessBucket): KotBroadcastResult;
}

export class LocalKotTransportAdapter implements KotSyncTransportAdapter {
  readonly mode: KotTransportMode = 'local_only';
  private readonly storage?: StorageLike;

  constructor(storage?: StorageLike) {
    this.storage = storage;
  }

  loadBucket(businessId: string): KotBusinessBucket {
    return loadKotBucket(businessId, this.storage);
  }

  saveBucket(businessId: string, bucket: KotBusinessBucket): void {
    saveKotBucket(businessId, bucket, this.storage);
  }

  dispatchKotTicket(ticket: KotTicket, bucket: KotBusinessBucket): KotBroadcastResult {
    const counts = new Map<string, number>();
    const map = bucket.settings.stationPrinters ?? {};
    for (const item of ticket.items) {
      if (item.status === 'cancelled') continue;
      const printer =
        map[item.category] ||
        map[item.station] ||
        bucket.settings.defaultKitchenPrinter ||
        'Main Kitchen Printer';
      counts.set(printer, (counts.get(printer) ?? 0) + 1);
    }
    return {
      dispatched: true,
      transportMode: this.mode,
      printerRoutings: Array.from(counts.entries()).map(([printerName, itemCount]) => ({
        printerName,
        itemCount,
      })),
    };
  }
}

/**
 * Parked Phase 2 Hotel / Room-Charge features behind clean flags & adapter interface.
 * All flags default OFF in Phase 1; business-scoped implementations plug in later without
 * touching Phase 1 billing, cart math, GST exports, or With-GST / Without-GST isolation.
 */
export interface Phase2HotelFeatureFlags {
  folioPosting: boolean;
  courseFiring: boolean;
  reservationsWaitlist: boolean;
  happyHourPaxPricing: boolean;
  multiOutletApprovals: boolean;
  tipPools: boolean;
}

export function createDefaultPhase2HotelFlags(): Phase2HotelFeatureFlags {
  return {
    folioPosting: false,
    courseFiring: false,
    reservationsWaitlist: false,
    happyHourPaxPricing: false,
    multiOutletApprovals: false,
    tipPools: false,
  };
}

export interface Phase2HotelRoomChargeAdapter {
  readonly flags: Phase2HotelFeatureFlags;
  postFolioCharge(params: {
    businessId: string;
    roomNumber: string;
    folioId: string;
    amountInr: number;
    reference: string;
  }): { ok: boolean; parked: true; reason: string };
  fireCourse(params: {
    businessId: string;
    ticketId: string;
    courseName: string;
  }): { ok: boolean; parked: true; reason: string };
}

export class ParkedPhase2HotelAdapter implements Phase2HotelRoomChargeAdapter {
  readonly flags: Phase2HotelFeatureFlags;

  constructor(flags: Phase2HotelFeatureFlags = createDefaultPhase2HotelFlags()) {
    this.flags = flags;
  }

  postFolioCharge(): { ok: boolean; parked: true; reason: string } {
    return {
      ok: false,
      parked: true,
      reason: 'Phase 2 Hotel / Room-Charge folio posting is parked behind adapter.',
    };
  }

  fireCourse(): { ok: boolean; parked: true; reason: string } {
    return {
      ok: false,
      parked: true,
      reason: 'Phase 2 Course Firing is parked behind adapter.',
    };
  }
}
