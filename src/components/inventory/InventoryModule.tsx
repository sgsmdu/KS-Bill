import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Camera,
  Edit3,
  FileSpreadsheet,
  History,
  Layers,
  Package,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  SlidersHorizontal,
  WifiOff,
  X,
} from 'lucide-react';
import { CATEGORIES } from '../../data/catalog';
import { RolePermissions, VendorRecord } from '../../types/directory';
import {
  ManagedProduct,
  OcrInvoiceDraft,
  StockMovement,
  StockMovementType,
} from '../../types/inventory';
import { formatCurrency } from '../../utils/billing';
import {
  getStockStatus,
  parseProductCsv,
} from '../../utils/inventoryLogic';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ProductAvatar } from './ProductAvatar';
import { ProductFormModal } from './ProductFormModal';
import { PurchaseInvoiceOcrModal } from './PurchaseInvoiceOcrModal';

interface InventoryModuleProps {
  products: ManagedProduct[];
  movements: StockMovement[];
  vendors: VendorRecord[];
  existingPurchaseInvoiceNumbers: string[];
  permissions: RolePermissions;
  actorName: string;
  onSaveProduct: (product: ManagedProduct, isEdit: boolean) => void;
  onImportProducts: (imported: ManagedProduct[]) => void;
  onToggleProductStatus: (productId: string) => void;
  onRecordStockMovement: (params: {
    productId: string;
    type: StockMovementType;
    deltaQty: number;
    reference: string;
    notes: string;
    reversedMovementId?: string;
  }) => void;
  onQuickCreateVendor: (name: string, phone: string, gstin?: string) => VendorRecord;
  onConfirmOcrPurchase: (draft: OcrInvoiceDraft) => void;
}

const SAMPLE_CSV = `Name,SellingPrice,PurchasePrice,Stock,Unit,Barcode,Category
Dell Monitor 24 Pro,12450.50,9800,8,Nos,8902101,monitors
Logitech Wireless Combo,1890.00,1350,15,Set,8902102,accessories`;

export const InventoryModule: React.FC<InventoryModuleProps> = ({
  products,
  movements,
  vendors,
  existingPurchaseInvoiceNumbers,
  permissions,
  onSaveProduct,
  onImportProducts,
  onToggleProductStatus,
  onRecordStockMovement,
  onQuickCreateVendor,
  onConfirmOcrPurchase,
}) => {
  const [subTab, setSubTab] = useState<'overview' | 'simple_stock' | 'history'>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out' | 'in'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>('all');
  const [simulateOffline, setSimulateOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  );

  // Modals
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [productFormAdvanced, setProductFormAdvanced] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ManagedProduct | null>(null);
  const [prefillBarcode, setPrefillBarcode] = useState<string | undefined>(undefined);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [csvSummary, setCsvSummary] = useState<string | null>(null);

  // Stock adjustment modal
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustProductId, setAdjustProductId] = useState(products[0]?.id || '');
  const [adjustType, setAdjustType] = useState<StockMovementType>('Stock Adjustment');
  const [adjustDirection, setAdjustDirection] = useState<'increase' | 'decrease'>('increase');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustNotes, setAdjustNotes] = useState('');

  const metrics = useMemo(() => {
    const active = products.filter((p) => p.status === 'active').length;
    const lowStock = products.filter(
      (p) => p.status === 'active' && getStockStatus(p.stock, p.minStock) === 'Low Stock',
    ).length;
    const outOfStock = products.filter(
      (p) => p.status === 'active' && getStockStatus(p.stock, p.minStock) === 'Out of Stock',
    ).length;
    return { total: products.length, active, lowStock, outOfStock };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
      const st = getStockStatus(p.stock, p.minStock);
      if (stockFilter === 'low' && st !== 'Low Stock') return false;
      if (stockFilter === 'out' && st !== 'Out of Stock') return false;
      if (stockFilter === 'in' && st !== 'In Stock') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.shortName.toLowerCase().includes(q) ||
        p.shortcutCode.toLowerCase().includes(q) ||
        p.plu.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, categoryFilter, stockFilter]);

  const filteredMovements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return movements.filter((m) => {
      if (movementTypeFilter !== 'all' && m.type !== movementTypeFilter) return false;
      if (!q) return true;
      return (
        m.productName.toLowerCase().includes(q) ||
        m.reference.toLowerCase().includes(q) ||
        m.productId.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q)
      );
    });
  }, [movements, movementTypeFilter, searchQuery]);

  const openQuickAdd = (barcode?: string, advanced = false) => {
    setEditingProduct(null);
    setPrefillBarcode(barcode);
    setProductFormAdvanced(advanced);
    setProductFormOpen(true);
  };

  const handleRunCsvImport = () => {
    const result = parseProductCsv(csvText, products);
    if (result.imported.length > 0) {
      onImportProducts(result.imported);
    }
    setCsvSummary(
      `Imported ${result.imported.length} product(s).${
        result.skipped.length > 0
          ? ` Skipped ${result.skipped.length}: ${result.skipped.map((s) => `Row ${s.row} (${s.reason})`).join('; ')}`
          : ''
      }`,
    );
  };

  const handleSubmitStockAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = parseFloat(adjustQty);
    if (!adjustProductId || !Number.isFinite(qtyNum) || qtyNum <= 0) return;

    const isNegativeType =
      adjustType === 'Damage / Loss' ||
      adjustType === 'Purchase Return' ||
      (adjustType === 'Stock Adjustment' && adjustDirection === 'decrease') ||
      (adjustType === 'Stock Transfer' && adjustDirection === 'decrease');

    const delta = isNegativeType ? -qtyNum : qtyNum;
    const prefix =
      adjustType === 'Damage / Loss'
        ? 'DMG'
        : adjustType === 'Sales Return'
          ? 'SRN'
          : adjustType === 'Purchase Return'
            ? 'PRN'
            : adjustType === 'Stock Transfer'
              ? 'TRF'
              : 'ADJ';

    onRecordStockMovement({
      productId: adjustProductId,
      type: adjustType,
      deltaQty: delta,
      reference: `${prefix}-${Date.now().toString().slice(-5)}`,
      notes: adjustNotes.trim() || `${adjustType} recorded manually`,
    });
    setAdjustModalOpen(false);
    setAdjustNotes('');
    setAdjustQty('1');
  };

  return (
    <div data-testid="inventory-module" className="space-y-4">
      {/* Offline Stock Warning Banner */}
      {simulateOffline && (
        <div
          role="status"
          data-testid="offline-stock-warning"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-950"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
            <span>
              <strong>Offline Device Notice:</strong> Displayed stock counts may be outdated until
              pending local movements sync across counters.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSimulateOffline(false)}
            className="text-amber-800 hover:underline font-semibold shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 font-medium">Total Products</div>
          <div
            data-testid="kpi-total-products"
            className="font-mono tabular-nums text-2xl font-extrabold text-slate-900 mt-1"
          >
            {metrics.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 font-medium">Active Products</div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-emerald-700 mt-1">
            {metrics.active}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 font-medium">Low Stock Products</div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-amber-700 mt-1">
            {metrics.lowStock}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500 font-medium">Out of Stock Products</div>
          <div className="font-mono tabular-nums text-2xl font-extrabold text-red-700 mt-1">
            {metrics.outOfStock}
          </div>
        </div>
      </div>

      {/* Primary Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="btn-quick-add-product"
            disabled={!permissions.canAdd}
            onClick={() => openQuickAdd(undefined, false)}
            className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Quick Add Product</span>
          </button>

          <button
            type="button"
            data-testid="btn-advanced-add-product"
            disabled={!permissions.canAdd}
            onClick={() => openQuickAdd(undefined, true)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Advanced Add</span>
          </button>

          <button
            type="button"
            data-testid="btn-open-barcode-scanner"
            onClick={() => setScannerOpen(true)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <ScanBarcode className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            <span>Scan Barcode</span>
          </button>

          <button
            type="button"
            data-testid="btn-open-purchase-ocr"
            onClick={() => setOcrOpen(true)}
            className="h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Purchase Invoice OCR</span>
          </button>

          <button
            type="button"
            data-testid="btn-open-csv-import"
            disabled={!permissions.canAdd}
            onClick={() => {
              setCsvSummary(null);
              setCsvOpen(true);
            }}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Excel / CSV Import</span>
          </button>
        </div>

        {/* Sub-view Switcher: Products Overview | Simple Stock View | Detailed Movement History */}
        <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 w-full sm:w-auto">
          <button
            type="button"
            data-testid="inv-tab-overview"
            onClick={() => setSubTab('overview')}
            className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              subTab === 'overview'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Products</span>
          </button>
          <button
            type="button"
            data-testid="inv-tab-simple-stock"
            onClick={() => setSubTab('simple_stock')}
            className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              subTab === 'simple_stock'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Stock</span>
            <span className="hidden sm:inline">Simple Stock</span>
          </button>
          <button
            type="button"
            data-testid="inv-tab-movement-history"
            onClick={() => setSubTab('history')}
            className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              subTab === 'history'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">History ({movements.length})</span>
            <span className="hidden sm:inline">Stock History ({movements.length})</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Row */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            data-testid="inventory-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              subTab === 'history'
                ? 'Search movement reference, product, or notes...'
                : 'Search product name, shortcut code (DL), PLU (101), or barcode...'
            }
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>

        {subTab !== 'history' ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id === 'all' ? 'All Categories' : c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by stock status"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'all' | 'low' | 'out' | 'in')}
              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
            >
              <option value="all">All Stock Status</option>
              <option value="in">In Stock</option>
              <option value="low">Low Stock</option>
              <option value="out">Out of Stock</option>
            </select>

            <button
              type="button"
              data-testid="btn-record-stock-movement"
              onClick={() => {
                setAdjustProductId(products[0]?.id || '');
                setAdjustModalOpen(true);
              }}
              className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowDownUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Adjust / Transfer Stock</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter movement type"
              value={movementTypeFilter}
              onChange={(e) => setMovementTypeFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
            >
              <option value="all">All Movement Types</option>
              <option value="Opening Stock">Opening Stock</option>
              <option value="Confirmed Purchase">Confirmed Purchase</option>
              <option value="Confirmed Sales Invoice">Confirmed Sales Invoice</option>
              <option value="Sales Return">Sales Return</option>
              <option value="Purchase Return">Purchase Return</option>
              <option value="Damage / Loss">Damage / Loss</option>
              <option value="Stock Adjustment">Stock Adjustment</option>
              <option value="Stock Transfer">Stock Transfer</option>
              <option value="Cancellation">Cancellation Reversal</option>
            </select>

            <button
              type="button"
              onClick={() => setSimulateOffline((o) => !o)}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              {simulateOffline ? 'Exit Offline Preview' : 'Preview Offline Notice'}
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: PRODUCTS OVERVIEW */}
      {subTab === 'overview' && (
        <div className="space-y-4">
          {/* Recent Products Strip */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-bold text-slate-800">Recent Products</h2>
              <span className="text-[11px] text-slate-500">
                Saved products are immediately searchable in Billing
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {products.slice(0, 4).map((p) => (
                <div
                  key={p.id}
                  className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/60 flex items-center gap-2.5 min-w-0"
                >
                  <ProductAvatar
                    image={p.image}
                    shortcutCode={p.shortcutCode}
                    name={p.name}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">{p.name}</div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      {p.shortcutCode} · {formatCurrency(p.price)} · {p.stock} {p.unit}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Product Catalog Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 text-left">
                    <th className="py-2.5 px-3">Product</th>
                    <th className="py-2.5 px-2">Shortcut / Barcode</th>
                    <th className="py-2.5 px-2">Rack / Unit</th>
                    <th className="py-2.5 px-2 text-right">Purchase ₹</th>
                    <th className="py-2.5 px-2 text-right">Selling ₹</th>
                    <th className="py-2.5 px-2 text-right">Stock</th>
                    <th className="py-2.5 px-2">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const st = getStockStatus(p.stock, p.minStock);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5 min-w-[200px]">
                            <ProductAvatar
                              image={p.image}
                              shortcutCode={p.shortcutCode}
                              name={p.name}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate max-w-[260px]">
                                {p.name}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {p.brand} · GST {p.taxRate}%
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-slate-700 whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            #{p.plu} · {p.shortcutCode}
                          </div>
                          <div className="text-[11px] text-slate-500">{p.barcode}</div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-600 whitespace-nowrap">
                          <div>{p.rackNumber}</div>
                          <div className="text-[11px] text-slate-400">{p.unit}</div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                          {formatCurrency(p.purchasePrice)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-slate-900">
                          {formatCurrency(p.price)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold">
                          {p.stock} {p.unit}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-semibold ${
                              p.status === 'inactive'
                                ? 'text-slate-400'
                                : st === 'Out of Stock'
                                  ? 'text-red-700'
                                  : st === 'Low Stock'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                            }`}
                          >
                            {p.status === 'inactive' ? 'Inactive' : st}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!permissions.canEdit}
                              onClick={() => {
                                setEditingProduct(p);
                                setProductFormOpen(true);
                              }}
                              className="h-7 px-2 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              disabled={!permissions.canDeactivate}
                              onClick={() => onToggleProductStatus(p.id)}
                              className="h-7 px-2 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-600 text-[11px] font-medium cursor-pointer"
                            >
                              {p.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SIMPLE STOCK VIEW */}
      {subTab === 'simple_stock' && (
        <div
          data-testid="simple-stock-view"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-xs font-bold text-slate-900">Simple Stock View</h2>
              <p className="text-[11px] text-slate-500">
                Fast quantity status view — all stock edits create tracked movement records.
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500">
              {filteredProducts.length} items
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 text-left">
                  <th className="py-2.5 px-3">Product Name</th>
                  <th className="py-2.5 px-2 text-right">Current Stock</th>
                  <th className="py-2.5 px-2">Unit</th>
                  <th className="py-2.5 px-2 text-right">Minimum Stock</th>
                  <th className="py-2.5 px-2">Stock Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const st = getStockStatus(p.stock, p.minStock);
                  return (
                    <tr
                      key={p.id}
                      className={
                        st === 'Out of Stock'
                          ? 'bg-red-50/40'
                          : st === 'Low Stock'
                            ? 'bg-amber-50/40'
                            : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        <div className="flex items-center gap-2">
                          <ProductAvatar
                            image={p.image}
                            shortcutCode={p.shortcutCode}
                            name={p.name}
                            size="sm"
                          />
                          <span>{p.name}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-slate-900">
                        {p.stock}
                      </td>
                      <td className="py-2.5 px-2 text-slate-600">{p.unit}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                        {p.minStock}
                      </td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            st === 'Out of Stock'
                              ? 'text-red-700'
                              : st === 'Low Stock'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {st !== 'In Stock' && (
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{st}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustProductId(p.id);
                            setAdjustModalOpen(true);
                          }}
                          className="h-7 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-semibold cursor-pointer"
                        >
                          Adjust Stock
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DETAILED STOCK MOVEMENT HISTORY */}
      {subTab === 'history' && (
        <div
          data-testid="stock-movement-history-view"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold text-slate-900">
                Detailed Stock Movement History (Immutable Audit Trail)
              </h2>
              <p className="text-[11px] text-slate-500">
                Silent stock overwrites are blocked. Cancellations preserve original history and
                append a reversal movement.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAdjustProductId(products[0]?.id || '');
                setAdjustModalOpen(true);
              }}
              className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              + New Movement
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 text-left">
                  <th className="py-2.5 px-3">Ref / Type</th>
                  <th className="py-2.5 px-2">Product ID &amp; Name</th>
                  <th className="py-2.5 px-2 text-right">Prev</th>
                  <th className="py-2.5 px-2 text-right">Change</th>
                  <th className="py-2.5 px-2 text-right">New Qty</th>
                  <th className="py-2.5 px-2">User &amp; Time</th>
                  <th className="py-2.5 px-2">Reason / Notes</th>
                  <th className="py-2.5 px-2">Sync</th>
                  <th className="py-2.5 px-3 text-right">Reversal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMovements.map((m) => (
                  <tr key={m.id} className={m.isReversed ? 'bg-slate-50/70 opacity-75' : ''}>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">{m.reference}</div>
                      <div className="text-[11px] text-slate-600">{m.type}</div>
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{m.productName}</div>
                      <div className="font-mono text-[10.5px] text-slate-500">{m.productId}</div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-500">
                      {m.previousQty}
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right font-mono tabular-nums font-bold ${
                        m.changedQty >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {m.changedQty >= 0 ? `+${m.changedQty}` : m.changedQty}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-slate-900">
                      {m.newQty} {m.unit}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <div className="text-slate-800">{m.employee}</div>
                      <div className="font-mono text-[10.5px] text-slate-500">{m.timestamp}</div>
                    </td>
                    <td className="py-2.5 px-2 text-slate-600 max-w-[220px]">{m.notes}</td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-semibold ${
                          m.syncStatus === 'Synced' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {m.syncStatus}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {m.type !== 'Cancellation' && !m.isReversed ? (
                        <button
                          type="button"
                          data-testid={`reverse-movement-${m.id}`}
                          onClick={() =>
                            onRecordStockMovement({
                              productId: m.productId,
                              type: 'Cancellation',
                              deltaQty: -m.changedQty,
                              reference: `REV-${m.reference}`,
                              notes: `Reversal of ${m.reference} (${m.type})`,
                              reversedMovementId: m.id,
                            })
                          }
                          className="h-7 px-2 rounded border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>Reverse</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {m.isReversed ? 'Reversed' : 'Reversal'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stock Adjustment / Transfer / Return / Damage Modal */}
      {adjustModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-adjust-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3"
        >
          <form
            onSubmit={handleSubmitStockAdjustment}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 id="stock-adjust-title" className="text-sm font-bold text-slate-900">
                Record Tracked Stock Movement
              </h2>
              <button
                type="button"
                onClick={() => setAdjustModalOpen(false)}
                aria-label="Close stock movement modal"
                className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Product</label>
                <select
                  value={adjustProductId}
                  onChange={(e) => setAdjustProductId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.plu} {p.name} (Current: {p.stock} {p.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Movement Type</label>
                <select
                  value={adjustType}
                  onChange={(e) => setAdjustType(e.target.value as StockMovementType)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Stock Adjustment">Stock Adjustment (Increase / Decrease)</option>
                  <option value="Sales Return">Sales Return (Increase)</option>
                  <option value="Purchase Return">Purchase Return (Decrease)</option>
                  <option value="Damage / Loss">Damage / Loss (Decrease)</option>
                  <option value="Stock Transfer">Stock Transfer (Source Decrease / Dest Increase)</option>
                </select>
              </div>
              {(adjustType === 'Stock Adjustment' || adjustType === 'Stock Transfer') && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustDirection('increase')}
                    className={`h-8 rounded-lg border font-semibold cursor-pointer ${
                      adjustDirection === 'increase'
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    + Increase Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustDirection('decrease')}
                    className={`h-8 rounded-lg border font-semibold cursor-pointer ${
                      adjustDirection === 'decrease'
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    − Decrease Stock
                  </button>
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Quantity</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Reason / Notes *</label>
                <input
                  type="text"
                  required
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="e.g. Physical shelf recount or transfer to Branch 2"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustModalOpen(false)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
              >
                Post Movement
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Excel / CSV Import Modal */}
      {csvOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="csv-import-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 id="csv-import-title" className="text-sm font-bold text-slate-900">
                Excel / CSV Bulk Product Import
              </h2>
              <button
                type="button"
                onClick={() => setCsvOpen(false)}
                aria-label="Close CSV import"
                className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <p className="text-slate-600">
                Paste CSV rows (columns: <span className="font-mono">Name, SellingPrice, PurchasePrice, Stock, Unit, Barcode, Category</span>). Duplicate barcodes are automatically skipped.
              </p>
              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-slate-300 font-mono text-xs"
              />
              {csvSummary && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-emerald-900 font-medium">
                  {csvSummary}
                </div>
              )}
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCsvOpen(false)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleRunCsvImport}
                className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
              >
                Import Products
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-Modals */}
      <ProductFormModal
        isOpen={productFormOpen}
        existingProducts={products}
        vendors={vendors}
        editingProduct={editingProduct}
        initialBarcode={prefillBarcode}
        defaultAdvancedOpen={productFormAdvanced}
        onSaveProduct={onSaveProduct}
        onClose={() => {
          setProductFormOpen(false);
          setEditingProduct(null);
          setPrefillBarcode(undefined);
        }}
      />

      <BarcodeScannerModal
        isOpen={scannerOpen}
        products={products}
        onOpenAddWithBarcode={(code) => {
          setScannerOpen(false);
          openQuickAdd(code, true);
        }}
        onSelectExistingProduct={(prod) => {
          setSearchQuery(prod.barcode);
          setSubTab('overview');
        }}
        onClose={() => setScannerOpen(false)}
      />

      <PurchaseInvoiceOcrModal
        isOpen={ocrOpen}
        products={products}
        vendors={vendors}
        existingPurchaseInvoiceNumbers={existingPurchaseInvoiceNumbers}
        onQuickCreateVendor={onQuickCreateVendor}
        onConfirmPurchase={onConfirmOcrPurchase}
        onClose={() => setOcrOpen(false)}
      />
    </div>
  );
};
