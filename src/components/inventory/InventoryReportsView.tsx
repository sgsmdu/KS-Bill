import React, { useMemo, useState } from 'react';
import { BarChart3, ChefHat, FileSpreadsheet, Layers, Package } from 'lucide-react';
import { CompletedBill } from '../../types/billing';
import { ManagedProduct, StockMovement } from '../../types/inventory';
import { computeInventoryReports } from '../../utils/itemRecipeLogic';
import { formatPaise } from '../../utils/money';
import {
  buildStockValuationExcelCsv,
  downloadExcelCsvFile,
} from '../../utils/stockExcelExport';

interface InventoryReportsViewProps {
  businessId: string;
  items: ManagedProduct[];
  movements: StockMovement[];
  invoices: CompletedBill[];
  enableRecipes: boolean;
}

type ReportSubTab = 'stock_summary' | 'ingredient_consumption' | 'dish_profit';

export const InventoryReportsView: React.FC<InventoryReportsViewProps> = ({
  businessId,
  items,
  movements,
  invoices,
  enableRecipes,
}) => {
  const [subTab, setSubTab] = useState<ReportSubTab>(
    enableRecipes ? 'dish_profit' : 'stock_summary',
  );

  const bundle = useMemo(
    () => computeInventoryReports(businessId, items, movements, invoices),
    [businessId, items, movements, invoices],
  );

  const handleExportStockValuation = () => {
    const csv = buildStockValuationExcelCsv({
      businessId,
      bundle,
      items,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadExcelCsvFile(`stock-value-${businessId}-${stamp}.csv`, csv);
  };

  return (
    <div className="space-y-4">
      {/* KPI Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] font-semibold text-slate-500">
              Stock Value / இருப்பு மதிப்பு
            </div>
            <button
              type="button"
              data-testid="stock-value-export-excel-btn"
              onClick={handleExportStockValuation}
              title="Export Stock Value to Excel (.csv)"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 cursor-pointer"
            >
              <FileSpreadsheet className="w-3 h-3" />
              <span>Excel</span>
            </button>
          </div>
          <div className="mt-1 text-base sm:text-lg font-extrabold text-slate-900 font-mono">
            {formatPaise(bundle.totalStockValuePaise)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-semibold text-slate-500">
            Tracked Items / கண்காணிப்பு
          </div>
          <div className="mt-1 text-base sm:text-lg font-extrabold text-slate-900">
            {bundle.stockSummary.length}
          </div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <div className="text-[11px] font-semibold text-amber-800">
            Low / Out Stock / குறைவான இருப்பு
          </div>
          <div className="mt-1 text-base sm:text-lg font-extrabold text-amber-900">
            {bundle.lowStockCount}
          </div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
          <div className="text-[11px] font-semibold text-rose-800">
            Negative Stock / எதிர்மறை இருப்பு
          </div>
          <div className="mt-1 text-base sm:text-lg font-extrabold text-rose-900">
            {bundle.negativeStockCount}
          </div>
        </div>
      </div>

      {/* Report Sub-Tab Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('stock_summary')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border transition ${
            subTab === 'stock_summary'
              ? 'border-blue-600 bg-blue-600 text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          <span>Stock Summary / இருப்பு சுருக்கம்</span>
        </button>

        {enableRecipes && (
          <>
            <button
              type="button"
              onClick={() => setSubTab('ingredient_consumption')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border transition ${
                subTab === 'ingredient_consumption'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Ingredient Consumption / மூலப்பொருள் பயன்பாடு</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('dish_profit')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border transition ${
                subTab === 'dish_profit'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ChefHat className="w-3.5 h-3.5" />
              <span>Recipe Cost vs Price / சமையல் லாபம்</span>
            </button>
          </>
        )}
      </div>

      {/* 1. Stock Summary */}
      {subTab === 'stock_summary' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-blue-600" />
              <span>Stock Summary / இருப்பு சுருக்கம்</span>
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-500">{bundle.stockSummary.length} items</span>
              <button
                type="button"
                data-testid="stock-summary-export-excel-btn"
                onClick={handleExportStockValuation}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-600">
                  <th className="px-3.5 py-2.5">Item / பொருள்</th>
                  <th className="px-3 py-2.5">Role</th>
                  <th className="px-3 py-2.5 text-right">Stock</th>
                  <th className="px-3 py-2.5 text-right">Wastage</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bundle.stockSummary.map((row) => (
                  <tr key={row.itemId} className="hover:bg-slate-50/60">
                    <td className="px-3.5 py-2.5 font-semibold text-slate-900">{row.itemName}</td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {row.sellable ? 'Sellable Stock' : 'Raw Material'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                      {row.currentStock} {row.stockUnit}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-rose-700">
                      {row.wastageQty > 0 ? `${row.wastageQty} ${row.stockUnit}` : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          row.status === 'Negative Stock'
                            ? 'bg-rose-100 text-rose-800'
                            : row.status === 'Out of Stock'
                              ? 'bg-rose-50 text-rose-700'
                              : row.status === 'Low Stock'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-slate-900">
                      {formatPaise(row.stockValuePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. Ingredient Consumption */}
      {subTab === 'ingredient_consumption' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">
              Ingredient Consumption / மூலப்பொருள் பயன்பாடு
            </h3>
            <span className="text-[11px] text-slate-500">
              {bundle.ingredientConsumption.length} ingredients
            </span>
          </div>
          {bundle.ingredientConsumption.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No raw material or recipe consumption recorded yet for this business.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-600">
                    <th className="px-3.5 py-2.5">Ingredient / மூலப்பொருள்</th>
                    <th className="px-3 py-2.5 text-right">Consumed (Stock Unit)</th>
                    <th className="px-3 py-2.5 text-right">Usage Unit</th>
                    <th className="px-3 py-2.5 text-right">Wastage</th>
                    <th className="px-3 py-2.5 text-right">Current Stock</th>
                    <th className="px-3.5 py-2.5 text-right">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bundle.ingredientConsumption.map((row) => (
                    <tr key={row.stockItemId} className="hover:bg-slate-50/60">
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900">{row.itemName}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-blue-700">
                        {row.consumedStockQty} {row.stockUnit}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                        {row.consumedUsageQty} {row.usageUnit}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-rose-700">
                        {row.wastageStockQty > 0 ? `${row.wastageStockQty} ${row.stockUnit}` : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-800">
                        {row.currentStock} {row.stockUnit}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                        {formatPaise(row.totalCostPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. Recipe Cost vs Selling Price (Profit per Dish) */}
      {subTab === 'dish_profit' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">
              Recipe Cost vs Selling Price (Profit per Dish) / உணவு லாப அறிக்கை
            </h3>
            <span className="text-[11px] text-slate-500">
              {bundle.dishProfitability.length} dishes
            </span>
          </div>
          {bundle.dishProfitability.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No recipe menu items in this business. Switch to Restaurant preset or create a recipe
              item to see dish profitability.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-600">
                    <th className="px-3.5 py-2.5">Dish / உணவு</th>
                    <th className="px-3 py-2.5 text-right">Sell Price</th>
                    <th className="px-3 py-2.5 text-right">Recipe Cost</th>
                    <th className="px-3 py-2.5 text-right">Profit / Dish</th>
                    <th className="px-3 py-2.5 text-right">Can Make</th>
                    <th className="px-3.5 py-2.5 text-right">Billed Profit (Frozen)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bundle.dishProfitability.map((row) => (
                    <tr key={row.itemId} className="hover:bg-slate-50/60">
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-slate-900">{row.dishName}</div>
                        <div className="text-[11px] text-slate-500">
                          Margin: {row.liveMarginPercent.toFixed(1)}% · Sold: {row.soldQty}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                        {formatPaise(row.sellingPricePaise)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                        {formatPaise(row.liveRecipeCostPaise)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-bold ${
                          row.liveProfitPerPortionPaise >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatPaise(row.liveProfitPerPortionPaise)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-blue-700">
                        {row.canMakePortions}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-emerald-700">
                        {row.soldQty > 0 ? formatPaise(row.historicalProfitPaise) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
