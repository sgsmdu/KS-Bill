import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  MapPin,
  PackageCheck,
  Tag,
} from 'lucide-react';
import { PricingCalcMode } from '../../types/adminSettings';
import { VendorRecord } from '../../types/directory';
import { ManagedProduct, PurchaseBill } from '../../types/inventory';
import { formatCurrency } from '../../utils/billing';
import {
  PendingSetupItemRow,
  calcPricingFromPercent,
  calcPricingFromSalePrice,
  collectPendingSetupItems,
} from '../../utils/purchaseBillLogic';

interface PendingItemsViewProps {
  bills: PurchaseBill[];
  products: ManagedProduct[];
  vendors: VendorRecord[];
  pricingMode: PricingCalcMode;
  onResolvePendingItem: (payload: {
    purchaseBillId: string;
    lineId: string;
    salePrice?: number;
    pricingPercent?: number;
    rackNumber?: string;
    putAwayLocation?: string;
    markStockPlaced?: boolean;
  }) => void;
}

interface InlineDraft {
  salePrice: string;
  percent: string;
  rackNumber: string;
  putAwayLocation: string;
  markStockPlaced: boolean;
}

export const PendingItemsView: React.FC<PendingItemsViewProps> = ({
  bills,
  products,
  vendors,
  pricingMode,
  onResolvePendingItem,
}) => {
  const [filterVendorId, setFilterVendorId] = useState('all');
  const [filterBillId, setFilterBillId] = useState('all');
  const [filterType, setFilterType] = useState<'all' | 'price' | 'rack' | 'putaway'>('all');
  const [drafts, setDrafts] = useState<Record<string, InlineDraft>>({});

  const allPendingRows = useMemo(
    () => collectPendingSetupItems(bills, products),
    [bills, products],
  );

  const filteredRows = useMemo(() => {
    return allPendingRows.filter((row) => {
      if (filterVendorId !== 'all' && row.vendorId !== filterVendorId) return false;
      if (filterBillId !== 'all' && row.purchaseBillId !== filterBillId) return false;
      if (filterType === 'price' && !row.pendingSalePrice) return false;
      if (filterType === 'rack' && !row.pendingRack) return false;
      if (filterType === 'putaway' && !row.pendingStockPutAway) return false;
      return true;
    });
  }, [allPendingRows, filterVendorId, filterBillId, filterType]);

  const billsWithPending = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const r of allPendingRows) {
      if (!map.has(r.purchaseBillId)) {
        map.set(r.purchaseBillId, {
          id: r.purchaseBillId,
          label: `${r.billNumber} · ${r.vendorName}`,
        });
      }
    }
    return Array.from(map.values());
  }, [allPendingRows]);

  const getDraft = (row: PendingSetupItemRow): InlineDraft => {
    return (
      drafts[row.rowKey] ?? {
        salePrice: row.salePrice && row.salePrice > 0 ? String(row.salePrice) : '',
        percent:
          row.pricingPercent !== undefined && row.pricingPercent > 0
            ? String(row.pricingPercent)
            : '',
        rackNumber: row.rackNumber || '',
        putAwayLocation: row.putAwayLocation || 'Main Store',
        markStockPlaced: !row.pendingStockPutAway,
      }
    );
  };

  const updateDraft = (row: PendingSetupItemRow, patch: Partial<InlineDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [row.rowKey]: {
        ...getDraft(row),
        ...patch,
      },
    }));
  };

  const handleSalePriceChange = (row: PendingSetupItemRow, value: string) => {
    const num = parseFloat(value);
    if (Number.isFinite(num) && num > 0) {
      const calc = calcPricingFromSalePrice(row.purchaseRate, num, pricingMode);
      updateDraft(row, { salePrice: value, percent: String(calc.percent) });
    } else {
      updateDraft(row, { salePrice: value });
    }
  };

  const handlePercentChange = (row: PendingSetupItemRow, value: string) => {
    const num = parseFloat(value);
    if (Number.isFinite(num)) {
      const calc = calcPricingFromPercent(row.purchaseRate, num, pricingMode);
      updateDraft(row, { percent: value, salePrice: String(calc.salePrice) });
    } else {
      updateDraft(row, { percent: value });
    }
  };

  const handleSaveRow = (row: PendingSetupItemRow) => {
    const d = getDraft(row);
    const parsedSale = parseFloat(d.salePrice);
    const parsedPercent = parseFloat(d.percent);
    onResolvePendingItem({
      purchaseBillId: row.purchaseBillId,
      lineId: row.lineId,
      salePrice: Number.isFinite(parsedSale) && parsedSale > 0 ? parsedSale : undefined,
      pricingPercent: Number.isFinite(parsedPercent) ? parsedPercent : undefined,
      rackNumber: d.rackNumber.trim() || undefined,
      putAwayLocation: d.putAwayLocation.trim() || undefined,
      markStockPlaced: d.markStockPlaced,
    });
  };

  return (
    <div data-testid="pending-items-view" className="space-y-3">
      {/* Header & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Pending Setup Items / நிலுவை அமைப்பு பொருட்கள் ({allPendingRows.length})
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Items without a sale price are blocked from Billing until priced here. Pricing mode:{' '}
              <strong className="text-slate-800 uppercase">{pricingMode}</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                { id: 'all', label: `All (${allPendingRows.length})` },
                {
                  id: 'price',
                  label: `Sale Price (${allPendingRows.filter((r) => r.pendingSalePrice).length})`,
                },
                {
                  id: 'rack',
                  label: `Rack (${allPendingRows.filter((r) => r.pendingRack).length})`,
                },
                {
                  id: 'putaway',
                  label: `Put-away (${allPendingRows.filter((r) => r.pendingStockPutAway).length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`pending-filter-${tab.id}`}
                onClick={() => setFilterType(tab.id)}
                className={`h-7 px-2.5 rounded-lg font-semibold cursor-pointer ${
                  filterType === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <select
            aria-label="Filter pending items by vendor"
            value={filterVendorId}
            onChange={(e) => setFilterVendorId(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
          >
            <option value="all">All Vendors / அனைத்து விற்பனையாளர்கள்</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter pending items by purchase bill"
            value={filterBillId}
            onChange={(e) => setFilterBillId(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
          >
            <option value="all">All Purchase Bills / அனைத்து கொள்முதல் பில்கள்</option>
            {billsWithPending.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Empty State */}
      {filteredRows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" aria-hidden="true" />
          <div className="text-sm font-bold text-slate-900">
            All purchased items are configured / அனைத்து பொருட்களும் தயார்
          </div>
          <p className="text-xs text-slate-500 mt-1">
            No pending sale price, rack number, or stock put-away items match your filter.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredRows.map((row) => {
            const draft = getDraft(row);
            const saleNum = parseFloat(draft.salePrice) || 0;
            const profitPerUnit = saleNum > 0 ? saleNum - row.purchaseRate : 0;

            return (
              <div
                key={row.rowKey}
                data-testid={`pending-item-row-${row.lineId}`}
                className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-900">
                      {row.itemName}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      Bill #{row.billNumber} · {row.vendorName} · {row.billDate} · Qty {row.qty}{' '}
                      {row.unit} · Cost {formatCurrency(row.purchaseRate)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
                    {row.pendingSalePrice && (
                      <span className="inline-flex items-center gap-1 rounded bg-red-100 text-red-800 px-2 py-0.5">
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        <span>Sale Price Pending (Billing Blocked)</span>
                      </span>
                    )}
                    {row.pendingRack && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-100 text-amber-900 px-2 py-0.5">
                        <MapPin className="w-3 h-3" aria-hidden="true" />
                        <span>Rack Pending</span>
                      </span>
                    )}
                    {row.pendingStockPutAway && (
                      <span className="inline-flex items-center gap-1 rounded bg-blue-100 text-blue-900 px-2 py-0.5">
                        <PackageCheck className="w-3 h-3" aria-hidden="true" />
                        <span>Put-away Pending</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Inline Quick Edit Grid (mobile-first 360px safe) */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      Sale Price (₹) / விற்பனை விலை
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      data-testid={`pending-sale-price-${row.lineId}`}
                      value={draft.salePrice}
                      onChange={(e) => handleSalePriceChange(row, e.target.value)}
                      placeholder="Set ₹"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs font-bold text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      {pricingMode === 'margin' ? 'Margin %' : 'Markup %'}
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={draft.percent}
                      onChange={(e) => handlePercentChange(row, e.target.value)}
                      placeholder="%"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      Rack / அடுக்கு
                    </label>
                    <input
                      type="text"
                      data-testid={`pending-rack-${row.lineId}`}
                      value={draft.rackNumber}
                      onChange={(e) => updateDraft(row, { rackNumber: e.target.value })}
                      placeholder="e.g. R-02"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                      Location / இடம்
                    </label>
                    <input
                      type="text"
                      value={draft.putAwayLocation}
                      onChange={(e) => updateDraft(row, { putAwayLocation: e.target.value })}
                      placeholder="Ward / Shelf"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                    />
                  </div>

                  <div className="col-span-2 sm:col-span-1 flex flex-col gap-1.5">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.markStockPlaced}
                        onChange={(e) =>
                          updateDraft(row, { markStockPlaced: e.target.checked })
                        }
                      />
                      <span>Stock placed / வைக்கப்பட்டது</span>
                    </label>
                    <button
                      type="button"
                      data-testid={`pending-save-btn-${row.lineId}`}
                      onClick={() => handleSaveRow(row)}
                      className="h-9 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Save / சேமி</span>
                    </button>
                  </div>
                </div>

                {saleNum > 0 && (
                  <div className="text-[11px] font-mono text-slate-600 flex items-center gap-2">
                    <Tag className="w-3 h-3 text-emerald-700" aria-hidden="true" />
                    <span>
                      Profit / Unit:{' '}
                      <strong
                        className={profitPerUnit >= 0 ? 'text-emerald-700' : 'text-red-700'}
                      >
                        {formatCurrency(profitPerUnit)}
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
