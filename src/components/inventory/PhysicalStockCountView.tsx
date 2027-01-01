import React, { useMemo, useState } from 'react';
import { ClipboardCheck, CheckCircle2, History, RotateCcw } from 'lucide-react';
import { ManagedProduct, PhysicalStockCountRecord } from '../../types/inventory';
import { formatPaise, rupeesToPaise } from '../../utils/money';
import { normalizeItemUnitConfig, roundQty } from '../../utils/itemRecipeLogic';
import {
  parseIntegerCountValue,
  sanitizeIntegerCountInput,
  stepIntegerCountValue,
} from '../../utils/physicalStockCount';

interface PhysicalStockCountViewProps {
  items: ManagedProduct[];
  history: PhysicalStockCountRecord[];
  onPostCount: (payload: {
    countedQuantities: Record<string, number>;
    notes: string;
  }) => void;
}

export const PhysicalStockCountView: React.FC<PhysicalStockCountViewProps> = ({
  items,
  history,
  onPostCount,
}) => {
  const stockItems = useMemo(
    () => items.filter((item) => item.trackStock && item.status === 'active'),
    [items],
  );

  const [countedDraft, setCountedDraft] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<string>('');
  const [search, setSearch] = useState<string>('');

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stockItems;
    return stockItems.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.shortName.toLowerCase().includes(q) ||
        i.sku.toLowerCase().includes(q),
    );
  }, [stockItems, search]);

  const varianceSummary = useMemo(() => {
    let changedItems = 0;
    let totalVariancePaise = 0;
    for (const item of stockItems) {
      const raw = countedDraft[item.id];
      if (raw === undefined || raw.trim() === '') continue;
      const parsed = parseIntegerCountValue(raw, item.stock);
      const diff = roundQty(parsed - item.stock);
      if (diff !== 0) {
        changedItems++;
        totalVariancePaise += Math.round(diff * rupeesToPaise(item.purchasePrice));
      }
    }
    return { changedItems, totalVariancePaise };
  }, [stockItems, countedDraft]);

  const handleReset = () => {
    setCountedDraft({});
    setNotes('');
  };

  const handlePost = () => {
    const countedQuantities: Record<string, number> = {};
    for (const item of stockItems) {
      const raw = countedDraft[item.id];
      if (raw !== undefined && raw.trim() !== '') {
        countedQuantities[item.id] = parseIntegerCountValue(raw, item.stock);
      } else {
        countedQuantities[item.id] = Math.round(item.stock);
      }
    }
    onPostCount({ countedQuantities, notes: notes.trim() });
    setCountedDraft({});
    setNotes('');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <span>Physical Stock Count / இருப்பு கணக்கீடு</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter physically counted quantities in each item&apos;s stock unit. Variances post as
              atomic <span className="font-semibold text-slate-700">Physical Stock Count</span>{' '}
              movements.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset / மீட்டமை</span>
            </button>
            <button
              type="button"
              onClick={handlePost}
              disabled={varianceSummary.changedItems === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                Post Count ({varianceSummary.changedItems}) / பதிவு செய்
              </span>
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tracked stock item / பொருள் தேடு..."
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
          />
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Count note (e.g., Night kitchen audit) / குறிப்பு"
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
          />
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium">Variance Value / வித்தியாசம்</span>
            <span
              className={`font-bold ${
                varianceSummary.totalVariancePaise < 0
                  ? 'text-rose-700'
                  : varianceSummary.totalVariancePaise > 0
                    ? 'text-emerald-700'
                    : 'text-slate-800'
              }`}
            >
              {varianceSummary.totalVariancePaise > 0 ? '+' : ''}
              {formatPaise(varianceSummary.totalVariancePaise)}
            </span>
          </div>
        </div>
      </div>

      {/* Mobile-first Cards (< md) + Table (>= md) */}
      <div className="space-y-2.5 md:hidden">
        {filteredItems.map((item) => {
          const unitConfig = normalizeItemUnitConfig(item.unit, item.unitConfig);
          const rawVal = countedDraft[item.id];
          const displayVal = rawVal !== undefined ? rawVal : String(Math.round(item.stock));
          const parsed = parseIntegerCountValue(displayVal, item.stock);
          const variance = Number.isFinite(parsed) ? roundQty(parsed - item.stock) : 0;

          return (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">{item.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {item.sellable ? 'Direct Stock' : 'Raw Material'} · Unit: {unitConfig.stockUnit}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                    variance === 0
                      ? 'bg-slate-100 text-slate-600'
                      : variance > 0
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {variance > 0 ? `+${variance}` : variance} {unitConfig.stockUnit}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 items-center">
                <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs">
                  <div className="text-[10px] text-slate-500">System / கணினி</div>
                  <div className="font-bold text-slate-900">
                    {item.stock} {unitConfig.stockUnit}
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Counted / எண்ணியது ({unitConfig.stockUnit})
                  </label>
                  <input
                    type="number"
                    step="1"
                    inputMode="numeric"
                    value={displayVal}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        const delta = e.key === 'ArrowUp' ? 1 : -1;
                        setCountedDraft((prev) => ({
                          ...prev,
                          [item.id]: stepIntegerCountValue(
                            prev[item.id] !== undefined ? prev[item.id] : displayVal,
                            delta,
                            item.stock,
                          ),
                        }));
                      }
                    }}
                    onChange={(e) =>
                      setCountedDraft((prev) => ({
                        ...prev,
                        [item.id]: sanitizeIntegerCountInput(e.target.value),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="hidden md:block rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                <th className="px-4 py-3">Item / பொருள்</th>
                <th className="px-3 py-3">Type</th>
                <th className="px-3 py-3 text-right">System Stock / கணினி</th>
                <th className="px-3 py-3 text-right">Counted Qty / எண்ணியது</th>
                <th className="px-3 py-3 text-right">Variance / வித்தியாசம்</th>
                <th className="px-4 py-3 text-right">Value Impact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredItems.map((item) => {
                const unitConfig = normalizeItemUnitConfig(item.unit, item.unitConfig);
                const rawVal = countedDraft[item.id];
                const displayVal = rawVal !== undefined ? rawVal : String(Math.round(item.stock));
                const parsed = parseIntegerCountValue(displayVal, item.stock);
                const variance = Number.isFinite(parsed) ? roundQty(parsed - item.stock) : 0;
                const valuePaise = Math.round(variance * rupeesToPaise(item.purchasePrice));

                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{item.name}</div>
                      <div className="text-[11px] text-slate-500">{item.tamilName}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          item.sellable
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {item.sellable ? 'Stock + Sale' : 'Raw Material'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-800">
                      {item.stock} {unitConfig.stockUnit}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <input
                        type="number"
                        step="1"
                        inputMode="numeric"
                        value={displayVal}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                            e.preventDefault();
                            const delta = e.key === 'ArrowUp' ? 1 : -1;
                            setCountedDraft((prev) => ({
                              ...prev,
                              [item.id]: stepIntegerCountValue(
                                prev[item.id] !== undefined ? prev[item.id] : displayVal,
                                delta,
                                item.stock,
                              ),
                            }));
                          }
                        }}
                        onChange={(e) =>
                          setCountedDraft((prev) => ({
                            ...prev,
                            [item.id]: sanitizeIntegerCountInput(e.target.value),
                          }))
                        }
                        aria-label={`Counted quantity for ${item.name}`}
                        className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-mono text-xs font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono font-bold ${
                        variance < 0
                          ? 'text-rose-700'
                          : variance > 0
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {variance > 0 ? `+${variance}` : variance} {unitConfig.stockUnit}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono font-semibold ${
                        valuePaise < 0
                          ? 'text-rose-700'
                          : valuePaise > 0
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {valuePaise > 0 ? '+' : ''}
                      {formatPaise(valuePaise)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Count Sessions */}
      {history.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 flex items-center gap-1.5 mb-2.5">
            <History className="w-3.5 h-3.5" />
            <span>Recent Physical Counts / முந்தைய கணக்கீடுகள் ({history.length})</span>
          </h4>
          <div className="space-y-2">
            {history.slice(0, 6).map((rec) => {
              const adjusted = rec.entries.filter((e) => e.varianceQty !== 0).length;
              return (
                <div
                  key={rec.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-slate-900">{rec.reference}</span>
                    <span className="text-slate-500 ml-2">{rec.countedAt}</span>
                    <span className="text-slate-600 ml-2">by {rec.countedBy}</span>
                  </div>
                  <div className="text-slate-700 font-medium">
                    {rec.entries.length} counted ·{' '}
                    <span className="font-bold text-blue-700">{adjusted} adjusted</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
