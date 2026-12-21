import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  History,
  LogOut,
  Package,
} from 'lucide-react';
import { ManagedProduct } from '../../types/inventory';
import { KotBusinessBucket, KotLocalStaffAccount } from '../../types/kot';

interface StoreKeeperViewProps {
  businessName: string;
  isWithGst: boolean;
  bucket: KotBusinessBucket;
  account: KotLocalStaffAccount;
  catalogProducts: ManagedProduct[];
  writable: boolean;
  readOnlyReason?: string;
  onTransferToKitchen: (params: {
    itemId: string;
    qty: number;
    note?: string;
  }) => { ok: boolean; error?: string };
  onSignOut: () => void;
  onNotify?: (msg: string) => void;
}

export const StoreKeeperView: React.FC<StoreKeeperViewProps> = ({
  businessName,
  isWithGst,
  bucket,
  account,
  catalogProducts,
  writable,
  readOnlyReason,
  onTransferToKitchen,
  onSignOut,
  onNotify,
}) => {
  const storeItems = useMemo(
    () =>
      catalogProducts.filter(
        (p) =>
          p.status === 'active' &&
          (!p.businessId || p.businessId === bucket.businessId) &&
          p.trackStock,
      ),
    [bucket.businessId, catalogProducts],
  );

  const [selectedItemId, setSelectedItemId] = useState<string>(() => storeItems[0]?.id ?? '');
  const [transferQty, setTransferQty] = useState<string>('1');
  const [transferNote, setTransferNote] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveSelectedId =
    storeItems.some((i) => i.id === selectedItemId) ? selectedItemId : storeItems[0]?.id ?? '';
  const selectedItem = storeItems.find((i) => i.id === effectiveSelectedId) ?? null;

  const handleSubmitTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!writable) {
      setErrorMsg(readOnlyReason || 'Store Keeper terminal is read-only.');
      return;
    }
    if (!effectiveSelectedId) {
      setErrorMsg('Select a raw material or stock item to transfer.');
      return;
    }
    const qtyNum = parseFloat(transferQty);
    const res = onTransferToKitchen({
      itemId: effectiveSelectedId,
      qty: qtyNum,
      note: transferNote,
    });
    if (!res.ok) {
      setErrorMsg(res.error || 'Transfer failed.');
      return;
    }
    setErrorMsg(null);
    setTransferQty('1');
    setTransferNote('');
    onNotify?.(`Transferred ${qtyNum} ${selectedItem?.unit ?? ''} to Kitchen Stock Room`);
  };

  return (
    <div
      data-testid="store-keeper-view"
      className="h-[100dvh] h-dvh overflow-hidden flex flex-col bg-[#F6F7F9] text-slate-900"
    >
      <header className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 min-h-12 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
            <Boxes className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-900 truncate">
              Store Keeper · {account.name}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {businessName} · {isWithGst ? 'With-GST' : 'Without-GST'} · Store Room → Kitchen Stock Room
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="store-keeper-signout-btn"
          onClick={onSignOut}
          aria-label="Sign out"
          title="Sign out"
          className="shrink-0 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </header>

      {!writable && (
        <div className="shrink-0 mx-3 mt-2 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{readOnlyReason || 'Store licence or add-on is read-only.'}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          data-testid="store-keeper-error"
          className="shrink-0 mx-3 mt-2 px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs font-semibold"
        >
          {errorMsg}
        </div>
      )}

      <div className="flex-1 min-h-0 max-w-[1600px] w-full mx-auto p-3 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-hidden">
        {/* Left: Transfer Form + Store Room Balances */}
        <section className="lg:col-span-5 min-h-0 bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3 overflow-hidden">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 shrink-0">
            Transfer Store Room → Kitchen Stock Room
          </h2>

          <form onSubmit={handleSubmitTransfer} className="space-y-3 shrink-0">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Raw Material / Store Item
              </label>
              <select
                data-testid="store-keeper-item-select"
                value={effectiveSelectedId}
                onChange={(e) => setSelectedItemId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                {storeItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.shortName || item.name} — Store Stock: {item.stock} {item.unit}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Quantity ({selectedItem?.unit ?? 'unit'})
                </label>
                <input
                  type="number"
                  step="any"
                  min={0.01}
                  data-testid="store-keeper-qty-input"
                  value={transferQty}
                  onChange={(e) => setTransferQty(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Note (optional)
                </label>
                <input
                  type="text"
                  value={transferNote}
                  onChange={(e) => setTransferNote(e.target.value)}
                  placeholder="Morning kitchen issue..."
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!writable || storeItems.length === 0}
              data-testid="store-keeper-transfer-btn"
              className="w-full h-10 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-45 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Transfer to Kitchen Stock Room</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="flex-1 min-h-0 flex flex-col pt-2 border-t border-slate-100 overflow-hidden">
            <div className="text-xs font-bold text-slate-700 mb-1.5 shrink-0">
              Store Room Current Balances ({storeItems.length})
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {storeItems.map((item) => (
                <div key={item.id} className="px-3 py-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 truncate">
                    {item.shortName || item.name}
                  </span>
                  <span className="font-mono font-bold text-slate-900 shrink-0">
                    {item.stock} {item.unit}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Right: Kitchen Stock Room Balances & Transfer History */}
        <section className="lg:col-span-7 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-2 max-h-[42%] overflow-hidden">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5 shrink-0">
              <Package className="w-3.5 h-3.5 text-teal-700" />
              <span>Kitchen Stock Room Balances</span>
            </h2>
            <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y grid grid-cols-1 sm:grid-cols-2 gap-2">
              {storeItems.map((item) => {
                const kQty = bucket.kitchenStockBalances?.[item.id] ?? 0;
                return (
                  <div
                    key={item.id}
                    data-testid={`kitchen-stock-balance-${item.id}`}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <span className="font-semibold text-slate-800 truncate">
                      {item.shortName || item.name}
                    </span>
                    <span className="font-mono font-extrabold text-teal-800 shrink-0">
                      {kQty} {item.unit}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-2 overflow-hidden">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5 shrink-0">
              <History className="w-3.5 h-3.5 text-slate-500" />
              <span>Transfer History ({(bucket.storeTransfers ?? []).length})</span>
            </h2>
            {(bucket.storeTransfers ?? []).length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">
                No Store Room → Kitchen transfers recorded yet for {businessName}.
              </p>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {(bucket.storeTransfers ?? []).map((tr) => (
                  <div
                    key={tr.id}
                    data-testid={`store-transfer-row-${tr.id}`}
                    className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900">
                        {tr.qty} {tr.unit} · {tr.itemName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {tr.fromRoom} → {tr.toRoom} · By {tr.transferredBy} ·{' '}
                        {tr.timestamp.slice(0, 19).replace('T', ' ')}
                        {tr.note ? ` · "${tr.note}"` : ''}
                      </div>
                    </div>
                    <div className="text-right font-mono text-[11px] text-slate-700 shrink-0">
                      Store: {tr.storeStockBefore} → <strong>{tr.storeStockAfter}</strong> · Kitchen:{' '}
                      <strong className="text-teal-800">{tr.kitchenStockAfter}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
