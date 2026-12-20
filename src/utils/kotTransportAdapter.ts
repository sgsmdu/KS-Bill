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
