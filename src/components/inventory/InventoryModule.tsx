import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  BarChart3,
  Camera,
  ChefHat,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  Package,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  SlidersHorizontal,
  Tag,
  WifiOff,
  X,
} from 'lucide-react';
import { BusinessFeatureFlags } from '../../types/adminSettings';
import { Category, CompletedBill } from '../../types/billing';
import { RolePermissions, VendorLedgerEntry, VendorRecord } from '../../types/directory';
import {
  ManagedProduct,
  MarginType,
  OfflineOcrQueueItem,
  PhysicalStockCountRecord,
  PurchaseBill,
  PurchasePaymentMode,
  StockMovement,
  StockMovementType,
} from '../../types/inventory';
import { formatCurrency } from '../../utils/billing';
import {
  addBusinessCategory,
  countProductsInCategory,
  deleteBusinessCategory,
  getAssignableCategories,
  hasDefaultItCategories,
  renameBusinessCategory,
  reorderBusinessCategory,
  resetDefaultItCategories,
  toggleHideBusinessCategory,
} from '../../utils/inventoryCategories';
import { isRecipeAndWastageEnabled } from '../../utils/shopGating';
import { getStockStatus, parseProductCsv } from '../../utils/inventoryLogic';
import {
  buildSimpleStockExcelCsv,
  downloadExcelCsvFile,
} from '../../utils/stockExcelExport';
import { calculateRecipeMetrics } from '../../utils/itemRecipeLogic';
import {
  PurchaseBillDraftInput,
  VendorBillAllocation,
  collectPendingSetupItems,
} from '../../utils/purchaseBillLogic';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { InventoryReportsView } from './InventoryReportsView';
import { MakeSellableModal } from './MakeSellableModal';
import { PayVendorModal } from './PayVendorModal';
import { PendingItemsView } from './PendingItemsView';
import { PhysicalStockCountView } from './PhysicalStockCountView';
import { ProductAvatar } from './ProductAvatar';
import { ItemFormPresetMode, ProductFormModal } from './ProductFormModal';
import { PurchaseBillEntryModal } from './PurchaseBillEntryModal';
import { PurchaseBillsListView } from './PurchaseBillsListView';
import { PurchaseInvoiceOcrModal } from './PurchaseInvoiceOcrModal';
import { VendorBillImporterModal } from './VendorBillImporterModal';
import {
  VendorBillImportInput,
  VendorBillImportResult,
  saveVendorBillImportIdempotent,
} from '../../utils/vendorBillImporter';

interface InventoryModuleProps {
  businessId: string;
  featureFlags: BusinessFeatureFlags;
  categories: Category[];
  onUpdateCategories: (next: Category[], updatedProducts?: ManagedProduct[]) => void;
  kotEnabled?: boolean;
  kotDishCategories?: string[];
  products: ManagedProduct[];
  movements: StockMovement[];
  invoices: CompletedBill[];
  physicalCounts: PhysicalStockCountRecord[];
  vendors: VendorRecord[];
  vendorLedger: VendorLedgerEntry[];
  purchaseBills: PurchaseBill[];
  offlineOcrQueue: OfflineOcrQueueItem[];
  initialPrefillBarcode?: string | null;
  onClearPrefillBarcode?: () => void;
  permissions: RolePermissions;
  actorName: string;
  onSaveProduct: (product: ManagedProduct, isEdit: boolean) => void;
  onImportProducts: (imported: ManagedProduct[]) => void;
  onToggleProductStatus: (productId: string) => void;
  onBulkUpdateSellable: (payload: {
    itemIds: string[];
    sellable: boolean;
    fixedPrice?: number;
    marginType?: MarginType;
    marginValue?: number;
    categoryId?: string;
  }) => void;
  onRecordStockMovement: (params: {
    productId: string;
    type: StockMovementType;
    deltaQty: number;
    reference: string;
    notes: string;
    reason?: string;
    reversedMovementId?: string;
  }) => void;
  onPostPhysicalStockCount: (payload: {
    countedQuantities: Record<string, number>;
    notes: string;
  }) => void;
  onQuickAddVendor: (vendor: {
    name: string;
    phone: string;
    gstin: string;
    address: string;
  }) => VendorRecord;
  onSavePurchaseDraft: (input: PurchaseBillDraftInput) => void;
  onConfirmPurchaseBill: (input: PurchaseBillDraftInput, editReason?: string) => void;
  onImportVendorBill?: (
    input: VendorBillImportInput,
  ) => Pick<VendorBillImportResult, 'ok' | 'error' | 'duplicateBlocked'>;
  isGstBusiness?: boolean;
  onCancelPurchaseBill: (billId: string, reason: string) => void;
  onSettleVendorBills: (payload: {
    vendorId: string;
    allocations: VendorBillAllocation[];
    mode: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>;
    referenceNo: string;
    paidAt: string;
    notes: string;
  }) => void;
  onRecordVendorAdvance?: (payload: {
    vendorId: string;
    amount: number;
    mode: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>;
    referenceNo: string;
    paidAt: string;
    notes: string;
    autoApplyToOpenBills: boolean;
  }) => void;
  onResolvePendingItem: (payload: {
    purchaseBillId: string;
    lineId: string;
    salePrice?: number;
    pricingPercent?: number;
    rackNumber?: string;
    putAwayLocation?: string;
    markStockPlaced?: boolean;
  }) => void;
  onSaveToOfflineOcrQueue: (item: OfflineOcrQueueItem) => void;
  onRemoveFromOfflineOcrQueue: (queueId: string) => void;
  canViewReports?: boolean;
  canUsePurchaseOcr?: boolean;
}

function getSampleCsvForPreset(presetType?: string): string {
  if (presetType === 'restaurant') {
    return `Name,SellingPrice,PurchasePrice,Stock,Unit,Barcode,Category
Masala Dosa,80.00,30,20,Plate,,main
Fresh Filter Coffee,35.00,12,50,Cup,,beverages`;
  }
  if (presetType === 'retail') {
    return `Name,SellingPrice,PurchasePrice,Stock,Unit,Barcode,Category
Ponni Raw Rice 5kg,340.00,290,25,Nos,8904101,groceries
Toor Dal 1kg,165.00,135,30,Pack,,groceries`;
  }
  return `Name,SellingPrice,PurchasePrice,Stock,Unit,Barcode,Category
Dell Monitor 24 Pro,12450.50,9800,8,Nos,8902101,monitors
Logitech Wireless Combo,1890.00,1350,15,Set,,accessories`;
}

export const InventoryModule: React.FC<InventoryModuleProps> = ({
  businessId,
  featureFlags,
  categories,
  onUpdateCategories,
  kotEnabled = false,
  kotDishCategories,
  products,
  movements,
  invoices,
  physicalCounts,
  vendors,
  vendorLedger,
  purchaseBills,
  offlineOcrQueue,
  initialPrefillBarcode,
  onClearPrefillBarcode,
  permissions,
  actorName,
  onSaveProduct,
  onImportProducts,
  onToggleProductStatus,
  onBulkUpdateSellable,
  onRecordStockMovement,
  onPostPhysicalStockCount,
  onQuickAddVendor,
  onSavePurchaseDraft,
  onConfirmPurchaseBill,
  onImportVendorBill,
  isGstBusiness = false,
  onCancelPurchaseBill,
  onSettleVendorBills,
  onRecordVendorAdvance,
  onResolvePendingItem,
  onSaveToOfflineOcrQueue,
  onRemoveFromOfflineOcrQueue,
  canViewReports = true,
  canUsePurchaseOcr = true,
}) => {
  const [subTab, setSubTab] = useState<
    | 'overview'
    | 'purchase_bills'
    | 'pending_items'
    | 'simple_stock'
    | 'physical_count'
    | 'reports'
    | 'history'
  >('overview');
  const [itemListTab, setItemListTab] = useState<'all' | 'stock' | 'sale'>('all');
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [makeSellableOpen, setMakeSellableOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out' | 'negative' | 'in'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>('all');
  const [simulateOffline, setSimulateOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  );

  // Modals
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [productFormAdvanced, setProductFormAdvanced] = useState(false);
  const [productFormPreset, setProductFormPreset] = useState<ItemFormPresetMode>('direct');
  const [seedIngredientId, setSeedIngredientId] = useState<string | undefined>(undefined);
  const [editingProduct, setEditingProduct] = useState<ManagedProduct | null>(null);
  const [prefillBarcode, setPrefillBarcode] = useState<string | undefined>(undefined);
  const [scannerOpen, setScannerOpen] = useState(false);
  const scannerCallbackRef = useRef<((code: string) => void) | null>(null);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [purchaseEntryOpen, setPurchaseEntryOpen] = useState(false);
  const [vendorImporterOpen, setVendorImporterOpen] = useState(false);
  const [editingPurchaseBill, setEditingPurchaseBill] = useState<PurchaseBill | null>(null);
  const [ocrPrefillDraft, setOcrPrefillDraft] = useState<Partial<PurchaseBillDraftInput> | null>(
    null,
  );
  const [payVendorOpen, setPayVendorOpen] = useState(false);
  const [payVendorInitialId, setPayVendorInitialId] = useState<string | undefined>(undefined);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState(() =>
    getSampleCsvForPreset(featureFlags.presetType),
  );
  const [csvSummary, setCsvSummary] = useState<string | null>(null);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [deleteConfirmCatId, setDeleteConfirmCatId] = useState<string | null>(null);
  const [deleteReassignCatId, setDeleteReassignCatId] = useState<string>('');
  const [catError, setCatError] = useState<string | null>(null);

  const recipeWastageEnabled = isRecipeAndWastageEnabled(featureFlags);

  const pendingItemsCount = useMemo(
    () => collectPendingSetupItems(purchaseBills, products).length,
    [purchaseBills, products],
  );

  // When Scan Billing clicks "Not found — add product?", auto-open Quick Add with that real barcode
  useEffect(() => {
    if (initialPrefillBarcode && initialPrefillBarcode.trim()) {
      setEditingProduct(null);
      setPrefillBarcode(initialPrefillBarcode.trim());
      setProductFormAdvanced(false);
      setProductFormPreset('direct');
      setSeedIngredientId(undefined);
      setProductFormOpen(true);
      onClearPrefillBarcode?.();
    }
  }, [initialPrefillBarcode, onClearPrefillBarcode]);

  // Stock adjustment modal
  const trackedStockProducts = useMemo(
    () => products.filter((p) => p.trackStock),
    [products],
  );
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustProductId, setAdjustProductId] = useState('');
  const [adjustType, setAdjustType] = useState<StockMovementType>('Stock Adjustment');
  const [adjustDirection, setAdjustDirection] = useState<'increase' | 'decrease'>('increase');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustNotes, setAdjustNotes] = useState('');

  const recipeAvailabilityMap = useMemo(() => {
    const map = new Map<string, { canMake: number; costPaise: number; hasLow: boolean }>();
    for (const p of products) {
      if (p.sellMode === 'recipe' && p.recipe) {
        const m = calculateRecipeMetrics(p.recipe, products);
        map.set(p.id, {
          canMake: m.canMakePortions,
          costPaise: m.totalCostPaise,
          hasLow: m.hasLowStockIngredient,
        });
      }
    }
    return map;
  }, [products]);

  const metrics = useMemo(() => {
    const stockItemsCount = products.filter((p) => p.trackStock).length;
    const saleItemsCount = products.filter((p) => p.sellable).length;
    const lowStock = products.filter(
      (p) =>
        p.status === 'active' &&
        p.trackStock &&
        getStockStatus(p.stock, p.minStock) === 'Low Stock',
    ).length;
    const outOrNeg = products.filter((p) => {
      if (p.status !== 'active' || !p.trackStock) return false;
      const st = getStockStatus(p.stock, p.minStock);
      return st === 'Out of Stock' || st === 'Negative Stock';
    }).length;
    return {
      total: products.length,
      stockItemsCount,
      saleItemsCount,
      lowStock,
      outOrNeg,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (subTab === 'overview') {
        if (itemListTab === 'stock' && !p.trackStock) return false;
        if (itemListTab === 'sale' && !p.sellable) return false;
      } else if (subTab === 'simple_stock') {
        if (!p.trackStock) return false;
      }
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
      if (stockFilter !== 'all') {
        if (!p.trackStock) return false;
        const st = getStockStatus(p.stock, p.minStock);
        if (stockFilter === 'low' && st !== 'Low Stock') return false;
        if (stockFilter === 'out' && st !== 'Out of Stock') return false;
        if (stockFilter === 'negative' && st !== 'Negative Stock') return false;
        if (stockFilter === 'in' && st !== 'In Stock') return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.shortName.toLowerCase().includes(q) ||
        p.tamilName.toLowerCase().includes(q) ||
        p.shortcutCode.toLowerCase().includes(q) ||
        p.plu.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, subTab, itemListTab, searchQuery, categoryFilter, stockFilter]);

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

  const selectedItems = useMemo(
    () => products.filter((p) => selectedItemIds.includes(p.id)),
    [products, selectedItemIds],
  );

  const toggleSelectId = (id: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const openQuickAdd = (
    barcode?: string,
    advanced = false,
    preset: ItemFormPresetMode = 'direct',
    ingredientId?: string,
  ) => {
    setEditingProduct(null);
    setPrefillBarcode(barcode);
    setProductFormAdvanced(advanced);
    setProductFormPreset(preset);
    setSeedIngredientId(ingredientId);
    setProductFormOpen(true);
  };

  const handleRunCsvImport = () => {
    const result = parseProductCsv(csvText, products, businessId);
    if (result.imported.length > 0) {
      onImportProducts(result.imported);
    }
    setCsvSummary(
      `Imported ${result.imported.length} item(s).${
        result.skipped.length > 0
          ? ` Skipped ${result.skipped.length}: ${result.skipped.map((s) => `Row ${s.row} (${s.reason})`).join('; ')}`
          : ''
      }`,
    );
  };

  const handleSubmitStockAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = parseFloat(adjustQty);
    const targetId = adjustProductId || trackedStockProducts[0]?.id;
    if (!targetId || !Number.isFinite(qtyNum) || qtyNum <= 0) return;

    const isNegativeType =
      adjustType === 'Damage / Loss' ||
      adjustType === 'Wastage / Spoilage' ||
      adjustType === 'Purchase Return' ||
      (adjustType === 'Stock Adjustment' && adjustDirection === 'decrease') ||
      (adjustType === 'Stock Transfer' && adjustDirection === 'decrease');

    const delta = isNegativeType ? -qtyNum : qtyNum;
    const prefix =
      adjustType === 'Wastage / Spoilage'
        ? 'WST'
        : adjustType === 'Damage / Loss'
          ? 'DMG'
          : adjustType === 'Sales Return'
            ? 'SRN'
            : adjustType === 'Purchase Return'
              ? 'PRN'
              : adjustType === 'Stock Transfer'
                ? 'TRF'
                : 'ADJ';

    onRecordStockMovement({
      productId: targetId,
      type: adjustType,
      deltaQty: delta,
      reference: `${prefix}-${Date.now().toString().slice(-5)}`,
      notes: adjustNotes.trim() || `${adjustType} recorded manually`,
      reason: adjustType,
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] sm:text-xs text-slate-500 font-medium">
            Total Items / மொத்தம்
          </div>
          <div
            data-testid="kpi-total-products"
            className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5"
          >
            {metrics.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] sm:text-xs text-slate-500 font-medium">
            Sale Items / விற்பனை
          </div>
          <div className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-emerald-700 mt-0.5">
            {metrics.saleItemsCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] sm:text-xs text-slate-500 font-medium">
            Low Stock / குறைவு
          </div>
          <div className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-amber-700 mt-0.5">
            {metrics.lowStock}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] sm:text-xs text-slate-500 font-medium">
            Out / Negative / இல்லை
          </div>
          <div className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-red-700 mt-0.5">
            {metrics.outOrNeg}
          </div>
        </div>
      </div>

      {/* Primary Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="btn-quick-add-product"
            disabled={!permissions.canAdd}
            onClick={() => openQuickAdd(undefined, false, 'direct')}
            className="h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Quick Add / சேர்</span>
          </button>

          {featureFlags.enableRawMaterials && (
            <button
              type="button"
              data-testid="btn-add-raw-material"
              disabled={!permissions.canAdd}
              onClick={() => openQuickAdd(undefined, false, 'raw_material')}
              className="h-9 px-3 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-45 text-amber-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>+ Raw Material / மூலப்பொருள்</span>
            </button>
          )}

          {featureFlags.enableRecipes && (
            <button
              type="button"
              data-testid="btn-add-recipe-menu-item"
              disabled={!permissions.canAdd}
              onClick={() => openQuickAdd(undefined, false, 'recipe')}
              className="h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-45 text-emerald-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <ChefHat className="w-3.5 h-3.5" aria-hidden="true" />
              <span>+ Recipe Dish / உணவு</span>
            </button>
          )}

          <button
            type="button"
            data-testid="btn-advanced-add-product"
            disabled={!permissions.canAdd}
            onClick={() => openQuickAdd(undefined, true, 'direct')}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Advanced</span>
          </button>

          <button
            type="button"
            data-testid="btn-new-purchase-bill"
            disabled={!permissions.canAdd}
            onClick={() => {
              setEditingPurchaseBill(null);
              setOcrPrefillDraft(null);
              setPurchaseEntryOpen(true);
            }}
            className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>+ Purchase Bill / கொள்முதல்</span>
          </button>

          <button
            type="button"
            data-testid="btn-vendor-bill-importer"
            disabled={!permissions.canAdd}
            onClick={() => setVendorImporterOpen(true)}
            className="h-9 px-3 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 disabled:opacity-45 text-blue-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Bill OCR Importer (PC/Tab)</span>
          </button>

          <button
            type="button"
            data-testid="btn-pay-vendor"
            onClick={() => {
              setPayVendorInitialId(undefined);
              setPayVendorOpen(true);
            }}
            className="h-9 px-3 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pay Vendor / பணம் செலுத்து</span>
          </button>

          <button
            type="button"
            data-testid="btn-open-barcode-scanner"
            onClick={() => {
              scannerCallbackRef.current = null;
              setScannerOpen(true);
            }}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <ScanBarcode className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            <span>Scan</span>
          </button>

          <button
            type="button"
            data-testid="btn-open-purchase-ocr"
            onClick={() => setOcrOpen(true)}
            className="h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Invoice OCR
              {offlineOcrQueue.length > 0 ? ` (${offlineOcrQueue.length})` : ''}
            </span>
          </button>

          <button
            type="button"
            data-testid="btn-open-csv-import"
            disabled={!permissions.canAdd}
            onClick={() => {
              setCsvSummary(null);
              setCsvText(getSampleCsvForPreset(featureFlags.presetType));
              setCsvOpen(true);
            }}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            data-testid="btn-manage-categories"
            disabled={!permissions.canEdit}
            onClick={() => {
              setCatError(null);
              setCategoriesModalOpen(true);
            }}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Tag className="w-3.5 h-3.5 text-indigo-700" aria-hidden="true" />
            <span>Categories ({Math.max(0, categories.length - 1)})</span>
          </button>
        </div>

        {/* Sub-view Switcher: Items | Purchase Bills | Pending Items | Simple Stock | Physical Count | Reports | Stock History */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
          <button
            type="button"
            data-testid="inv-tab-overview"
            onClick={() => setSubTab('overview')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              subTab === 'overview'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Items / பொருட்கள்</span>
          </button>
          {canUsePurchaseOcr && (
            <>
              <button
                type="button"
                data-testid="inv-tab-purchase-bills"
                onClick={() => setSubTab('purchase_bills')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  subTab === 'purchase_bills'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Purchase Bills / கொள்முதல்</span>
                <span className="font-mono text-[10px] text-slate-500">({purchaseBills.length})</span>
              </button>
              <button
                type="button"
                data-testid="inv-tab-pending-items"
                onClick={() => setSubTab('pending_items')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  subTab === 'pending_items'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Pending Items / நிலுவை</span>
                {pendingItemsCount > 0 && (
                  <span
                    data-testid="inv-pending-items-badge"
                    className="min-w-[18px] h-[18px] px-1 rounded bg-amber-500 text-white font-mono text-[10px] font-bold inline-flex items-center justify-center"
                  >
                    {pendingItemsCount}
                  </span>
                )}
              </button>
            </>
          )}
          <button
            type="button"
            data-testid="inv-tab-simple-stock"
            onClick={() => setSubTab('simple_stock')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              subTab === 'simple_stock'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Simple Stock</span>
          </button>
          <button
            type="button"
            data-testid="inv-tab-physical-count"
            onClick={() => setSubTab('physical_count')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              subTab === 'physical_count'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Physical Count / கணக்கீடு</span>
          </button>
          {canViewReports && (
            <button
              type="button"
              data-testid="inv-tab-reports"
              onClick={() => setSubTab('reports')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                subTab === 'reports'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Reports / அறிக்கைகள்</span>
            </button>
          )}
          <button
            type="button"
            data-testid="inv-tab-movement-history"
            onClick={() => setSubTab('history')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              subTab === 'history'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>History ({movements.length})</span>
          </button>
        </div>
      </div>

      {/* Item Scope Tabs + Bulk Actions (only on Overview tab) */}
      {subTab === 'overview' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-xl p-2.5 sm:px-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="item-scope-all"
              onClick={() => {
                setItemListTab('all');
                setSelectedItemIds([]);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                itemListTab === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All / அனைத்தும் ({products.length})
            </button>
            <button
              type="button"
              data-testid="item-scope-stock"
              onClick={() => {
                setItemListTab('stock');
                setSelectedItemIds([]);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                itemListTab === 'stock'
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Stock Items / இருப்பு ({metrics.stockItemsCount})
            </button>
            <button
              type="button"
              data-testid="item-scope-sale"
              onClick={() => {
                setItemListTab('sale');
                setSelectedItemIds([]);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                itemListTab === 'sale'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Sale Items / விற்பனை ({metrics.saleItemsCount})
            </button>
          </div>

          {selectedItemIds.length > 0 && (
            <div
              data-testid="bulk-stock-actions-bar"
              className="flex flex-wrap items-center gap-2 rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1.5"
            >
              <span className="text-xs font-bold text-blue-900">
                {selectedItemIds.length} selected
              </span>
              <button
                type="button"
                data-testid="btn-bulk-make-sellable"
                onClick={() => setMakeSellableOpen(true)}
                className="inline-flex items-center gap-1 rounded-md bg-blue-700 hover:bg-blue-800 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                <Tag className="w-3 h-3" />
                <span>Make sellable / விற்பனைக்கு சேர்</span>
              </button>
              <button
                type="button"
                data-testid="btn-bulk-hide-from-billing"
                onClick={() => {
                  onBulkUpdateSellable({
                    itemIds: selectedItemIds,
                    sellable: false,
                  });
                  setSelectedItemIds([]);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
              >
                <EyeOff className="w-3 h-3" />
                <span>Hide from billing / மறை</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Row (for overview, simple_stock, history) */}
      {(subTab === 'overview' || subTab === 'simple_stock' || subTab === 'history') && (
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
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
                  : 'Search name, Tamil name, shortcut (CB/DL), PLU, or barcode...'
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
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id === 'all' ? 'All Categories' : c.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by stock status"
                value={stockFilter}
                onChange={(e) =>
                  setStockFilter(e.target.value as 'all' | 'low' | 'out' | 'negative' | 'in')
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
              >
                <option value="all">All Stock Status</option>
                <option value="in">In Stock</option>
                <option value="low">Low Stock</option>
                <option value="out">Out of Stock</option>
                <option value="negative">Negative Stock</option>
              </select>

              <button
                type="button"
                data-testid="btn-record-stock-movement"
                disabled={trackedStockProducts.length === 0}
                onClick={() => {
                  setAdjustProductId(trackedStockProducts[0]?.id || '');
                  setAdjustModalOpen(true);
                }}
                className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowDownUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{recipeWastageEnabled ? 'Adjust / Wastage' : 'Adjust Stock'}</span>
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
                <option value="Recipe Consumption">Recipe Consumption</option>
                <option value="Wastage / Spoilage">Wastage / Spoilage</option>
                <option value="Physical Stock Count">Physical Stock Count</option>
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
      )}

      {/* TAB 1: ITEMS OVERVIEW (Mobile Cards + Desktop Table) */}
      {subTab === 'overview' && (
        <div className="space-y-3">
          {/* Mobile-first Item Cards (< md) */}
          <div className="space-y-2.5 md:hidden">
            {filteredProducts.map((p) => {
              const st = p.trackStock ? getStockStatus(p.stock, p.minStock) : null;
              const recipeInfo = recipeAvailabilityMap.get(p.id);
              const isSelected = selectedItemIds.includes(p.id);

              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-3 bg-white space-y-2 ${
                    isSelected ? 'border-blue-500 ring-1 ring-blue-500/30' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      {p.trackStock && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectId(p.id)}
                          aria-label={`Select ${p.name}`}
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                      )}
                      <ProductAvatar
                        image={p.image}
                        shortcutCode={p.shortcutCode}
                        name={p.name}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">{p.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          #{p.plu} · {p.shortcutCode} · {p.tamilName}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      {p.sellable ? (
                        <div className="font-mono text-xs font-extrabold text-slate-900">
                          {formatCurrency(p.price)}
                        </div>
                      ) : (
                        <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          Stock Only
                        </span>
                      )}
                      {p.trackStock && (
                        <div
                          className={`font-mono text-[11px] font-semibold ${
                            st === 'Negative Stock' || st === 'Out of Stock'
                              ? 'text-red-700'
                              : st === 'Low Stock'
                                ? 'text-amber-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {p.stock} {p.unitConfig?.stockUnit || p.unit}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-1">
                      {p.sellMode === 'recipe' && recipeInfo && (
                        <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                          Can make {recipeInfo.canMake}
                        </span>
                      )}
                      {p.sellMode === 'service' && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                          Service
                        </span>
                      )}
                      {st && st !== 'In Stock' && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            st === 'Low Stock'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {st}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {p.trackStock && !p.sellable && featureFlags.enableRecipes && (
                        <button
                          type="button"
                          onClick={() => openQuickAdd(undefined, false, 'recipe', p.id)}
                          className="h-7 px-2 rounded border border-emerald-300 bg-emerald-50 text-emerald-900 text-[10px] font-bold cursor-pointer"
                        >
                          + Menu Item
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!permissions.canEdit}
                        onClick={() => {
                          setEditingProduct(p);
                          setProductFormOpen(true);
                        }}
                        className="h-7 px-2 rounded border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Catalog Table (>= md) */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 text-left">
                    <th className="py-2.5 pl-3 pr-1 w-8">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="py-2.5 px-2">Item / பொருள்</th>
                    <th className="py-2.5 px-2">Type / Mode</th>
                    <th className="py-2.5 px-2">Shortcut / Barcode</th>
                    <th className="py-2.5 px-2 text-right">Cost ₹</th>
                    <th className="py-2.5 px-2 text-right">Selling ₹</th>
                    <th className="py-2.5 px-2 text-right">Stock / Availability</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const st = p.trackStock ? getStockStatus(p.stock, p.minStock) : null;
                    const recipeInfo = recipeAvailabilityMap.get(p.id);
                    const isSelected = selectedItemIds.includes(p.id);

                    return (
                      <tr
                        key={p.id}
                        className={isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'}
                      >
                        <td className="py-2.5 pl-3 pr-1">
                          {p.trackStock && (
                            <input
                              type="checkbox"
                              data-testid={`select-item-${p.id}`}
                              checked={isSelected}
                              onChange={() => toggleSelectId(p.id)}
                              aria-label={`Select ${p.name}`}
                              className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                          )}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2.5 min-w-[200px]">
                            <ProductAvatar
                              image={p.image}
                              shortcutCode={p.shortcutCode}
                              name={p.name}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate max-w-[240px]">
                                {p.name}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {p.tamilName} · GST {p.taxRate}%
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          {p.sellMode === 'recipe' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                              <ChefHat className="w-3 h-3" />
                              <span>Recipe {p.variantLabel ? `(${p.variantLabel})` : ''}</span>
                            </span>
                          ) : p.sellMode === 'service' ? (
                            <span className="inline-block rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                              Service
                            </span>
                          ) : p.sellable ? (
                            <span className="inline-block rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                              Direct Sale
                            </span>
                          ) : (
                            <span className="inline-block rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                              Raw Material
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 font-mono text-slate-700 whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            #{p.plu} · {p.shortcutCode}
                          </div>
                          <div className="text-[11px] text-slate-500">{p.barcode || '—'}</div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                          {formatCurrency(p.purchasePrice)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-slate-900">
                          {p.sellable ? formatCurrency(p.price) : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          {p.sellMode === 'recipe' && recipeInfo ? (
                            <div>
                              <span
                                data-testid={`can-make-${p.id}`}
                                className={`font-mono font-bold ${
                                  recipeInfo.canMake <= 3 ? 'text-amber-700' : 'text-emerald-700'
                                }`}
                              >
                                Can make {recipeInfo.canMake}
                              </span>
                              {recipeInfo.hasLow && (
                                <div className="text-[10px] font-semibold text-amber-700">
                                  Low raw material
                                </div>
                              )}
                            </div>
                          ) : p.sellMode === 'service' ? (
                            <span className="text-slate-400">No stock</span>
                          ) : (
                            <div>
                              <div className="font-mono tabular-nums font-bold text-slate-900">
                                {p.stock} {p.unitConfig?.stockUnit || p.unit}
                              </div>
                              <div
                                className={`text-[10.5px] font-semibold ${
                                  st === 'Negative Stock' || st === 'Out of Stock'
                                    ? 'text-red-700'
                                    : st === 'Low Stock'
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                }`}
                              >
                                {st}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {p.trackStock && !p.sellable && featureFlags.enableRecipes && (
                              <button
                                type="button"
                                data-testid={`btn-create-menu-from-${p.id}`}
                                onClick={() => openQuickAdd(undefined, false, 'recipe', p.id)}
                                className="h-7 px-2 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ChefHat className="w-3 h-3" />
                                <span>Create menu item</span>
                              </button>
                            )}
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
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold text-slate-900">
                Simple Stock View / எளிய இருப்பு
              </h2>
              <p className="text-[11px] text-slate-500">
                All tracked stock items (direct + raw materials). Every change logs a movement.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-slate-500">
                {filteredProducts.length} items
              </span>
              <button
                type="button"
                data-testid="simple-stock-export-excel-btn"
                onClick={() => {
                  const csv = buildSimpleStockExcelCsv({
                    businessId,
                    products: filteredProducts,
                  });
                  const stamp = new Date().toISOString().slice(0, 10);
                  downloadExcelCsvFile(`simple-stock-${businessId}-${stamp}.csv`, csv);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 text-left">
                  <th className="py-2.5 px-3">Item Name</th>
                  <th className="py-2.5 px-2 text-right">Current Stock</th>
                  <th className="py-2.5 px-2">Unit</th>
                  <th className="py-2.5 px-2 text-right">Min Stock</th>
                  <th className="py-2.5 px-2">Status</th>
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
                        st === 'Negative Stock' || st === 'Out of Stock'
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
                      <td className="py-2.5 px-2 text-slate-600">
                        {p.unitConfig?.stockUnit || p.unit}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                        {p.minStock}
                      </td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            st === 'Negative Stock' || st === 'Out of Stock'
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
                          {recipeWastageEnabled ? 'Adjust / Wastage' : 'Adjust Stock'}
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

      {/* TAB 1B: PURCHASE BILLS LIST */}
      {subTab === 'purchase_bills' && (
        <PurchaseBillsListView
          bills={purchaseBills}
          vendors={vendors}
          onNewPurchaseBill={() => {
            setEditingPurchaseBill(null);
            setOcrPrefillDraft(null);
            setPurchaseEntryOpen(true);
          }}
          onOpenVendorImporter={() => setVendorImporterOpen(true)}
          onEditBill={(bill) => {
            setEditingPurchaseBill(bill);
            setOcrPrefillDraft(null);
            setPurchaseEntryOpen(true);
          }}
          onCancelBill={onCancelPurchaseBill}
          onPayVendor={(vendorId) => {
            setPayVendorInitialId(vendorId);
            setPayVendorOpen(true);
          }}
        />
      )}

      {/* TAB 1C: PENDING ITEMS SETUP */}
      {subTab === 'pending_items' && (
        <PendingItemsView
          bills={purchaseBills}
          products={products}
          vendors={vendors}
          pricingMode={featureFlags.purchasePricingMode}
          onResolvePendingItem={onResolvePendingItem}
        />
      )}

      {/* TAB 3: PHYSICAL STOCK COUNT */}
      {subTab === 'physical_count' && (
        <PhysicalStockCountView
          items={products}
          history={physicalCounts}
          onPostCount={onPostPhysicalStockCount}
        />
      )}

      {/* TAB 4: REPORTS */}
      {subTab === 'reports' && canViewReports && (
        <InventoryReportsView
          businessId={businessId}
          items={products}
          movements={movements}
          invoices={invoices}
          enableRecipes={featureFlags.enableRecipes}
        />
      )}

      {/* TAB 5: DETAILED STOCK MOVEMENT HISTORY */}
      {subTab === 'history' && (
        <div
          data-testid="stock-movement-history-view"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold text-slate-900">
                Detailed Stock Movement History / இருப்பு இயக்க வரலாறு
              </h2>
              <p className="text-[11px] text-slate-500">
                Includes Direct Sales, Recipe Consumption, Wastage/Spoilage, Physical Counts, and
                Cancellation Reversals.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAdjustProductId(trackedStockProducts[0]?.id || '');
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
                  <th className="py-2.5 px-2">Item</th>
                  <th className="py-2.5 px-2 text-right">Prev</th>
                  <th className="py-2.5 px-2 text-right">Change</th>
                  <th className="py-2.5 px-2 text-right">New Qty</th>
                  <th className="py-2.5 px-2">User &amp; Time</th>
                  <th className="py-2.5 px-2">Reason / Notes</th>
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
                    <td className="py-2.5 px-2 text-slate-600 max-w-[240px]">{m.notes}</td>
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

      {/* Stock Adjustment / Wastage / Spoilage / Return / Transfer Modal */}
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
                {recipeWastageEnabled
                  ? 'Stock Adjustment / Wastage / இருப்பு சரிசெய்தல்'
                  : 'Stock Adjustment / இருப்பு சரிசெய்தல்'}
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
                <label className="block font-semibold text-slate-700 mb-1">
                  Tracked Stock Item / பொருள்
                </label>
                <select
                  value={adjustProductId}
                  onChange={(e) => setAdjustProductId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {trackedStockProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.plu} {p.name} (Current: {p.stock} {p.unitConfig?.stockUnit || p.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Reason / Movement Type / காரணம்
                </label>
                <select
                  data-testid="adjust-movement-type"
                  value={adjustType}
                  onChange={(e) => setAdjustType(e.target.value as StockMovementType)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Stock Adjustment">Stock Adjustment (Increase / Decrease)</option>
                  {recipeWastageEnabled && (
                    <option value="Wastage / Spoilage">
                      Wastage / Spoilage / கழிவு / கெட்டுப்போனது (Decrease)
                    </option>
                  )}
                  <option value="Damage / Loss">Damage / Loss (Decrease)</option>
                  <option value="Sales Return">Sales Return (Increase)</option>
                  <option value="Purchase Return">Purchase Return (Decrease)</option>
                  <option value="Stock Transfer">Stock Transfer (Decrease / Increase)</option>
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
                <label className="block font-semibold text-slate-700 mb-1">
                  Quantity (decimals allowed) / அளவு
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notes *</label>
                <input
                  type="text"
                  required
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="e.g. Curdled milk spoilage or shelf recount"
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
                Excel / CSV Bulk Item Import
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
                Columns:{' '}
                <span className="font-mono">
                  Name, SellingPrice, PurchasePrice, Stock, Unit, Barcode, Category
                </span>
                . Blank barcodes stay empty (never auto-fabricated).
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
                Import Items
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Make Sellable Modal */}
      {makeSellableOpen && selectedItems.length > 0 && (
        <MakeSellableModal
          selectedItems={selectedItems}
          categories={categories}
          onClose={() => setMakeSellableOpen(false)}
          onConfirm={(payload) => {
            onBulkUpdateSellable({
              itemIds: payload.itemIds,
              sellable: true,
              fixedPrice: payload.fixedPrice,
              marginType: payload.marginType,
              marginValue: payload.marginValue,
              categoryId: payload.categoryId,
            });
            setSelectedItemIds([]);
            setMakeSellableOpen(false);
          }}
        />
      )}

      {/* Manage Per-Business Categories Modal */}
      {categoriesModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="inventory-categories-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Business Product Categories
              </h2>
              <button
                type="button"
                onClick={() => setCategoriesModalOpen(false)}
                className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs max-h-[75vh] overflow-y-auto">
              {hasDefaultItCategories(categories) && featureFlags.presetType !== 'computer_shop' && (
                <div
                  data-testid="reset-default-it-categories-banner"
                  className="p-3 rounded-xl border border-amber-300 bg-amber-50 space-y-2"
                >
                  <div className="font-bold text-amber-950">
                    Default IT categories detected (Laptop, CCTV, Printer, Networking...)
                  </div>
                  <p className="text-[11px] text-amber-900">
                    Remove unused electronics defaults and reassign any linked products safely to your store&rsquo;s clean preset categories.
                  </p>
                  <button
                    type="button"
                    data-testid="reset-default-it-categories-btn"
                    onClick={() => {
                      const res = resetDefaultItCategories(
                        categories,
                        products,
                        featureFlags.presetType,
                      );
                      setCatError(null);
                      setDeleteConfirmCatId(null);
                      if (categoryFilter !== 'all') setCategoryFilter('all');
                      onUpdateCategories(
                        res.categories,
                        res.reassignedCount > 0 ? res.products : undefined,
                      );
                    }}
                    className="h-8 px-3 rounded-lg bg-amber-800 hover:bg-amber-900 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Reset / Remove Default IT Categories
                  </button>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  data-testid="new-inventory-category-input"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Add category (e.g. Tiffin, Drinks, Sweets)"
                  className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                />
                <button
                  type="button"
                  data-testid="add-inventory-category-btn"
                  onClick={() => {
                    const res = addBusinessCategory(categories, newCategoryName);
                    if (!res.ok) {
                      setCatError(res.error || 'Could not add category.');
                      return;
                    }
                    setCatError(null);
                    setNewCategoryName('');
                    onUpdateCategories(res.categories);
                  }}
                  className="h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer"
                >
                  Add
                </button>
              </div>
              {catError && (
                <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                  {catError}
                </div>
              )}
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {categories
                  .filter((c) => c.id !== 'all')
                  .map((cat) => {
                    const refCount = countProductsInCategory(products, cat.id);
                    const otherTargets = getAssignableCategories(categories).filter(
                      (c) => c.id !== cat.id,
                    );
                    return (
                      <div key={cat.id} className="px-3 py-2 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          {editingCatId === cat.id ? (
                            <div className="flex-1 flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingCatName}
                                onChange={(e) => setEditingCatName(e.target.value)}
                                className="flex-1 h-7 px-2 rounded border border-blue-400 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const res = renameBusinessCategory(
                                    categories,
                                    cat.id,
                                    editingCatName,
                                  );
                                  if (!res.ok) {
                                    setCatError(res.error || 'Rename failed.');
                                    return;
                                  }
                                  setCatError(null);
                                  setEditingCatId(null);
                                  onUpdateCategories(res.categories);
                                }}
                                className="text-emerald-700 font-bold cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0 flex items-center gap-1.5">
                                <span
                                  className={`font-semibold truncate ${
                                    cat.hidden ? 'line-through text-slate-400' : 'text-slate-900'
                                  }`}
                                >
                                  {cat.name}
                                </span>
                                <span className="text-[10.5px] font-mono text-slate-400">
                                  ({refCount} item{refCount === 1 ? '' : 's'})
                                </span>
                                {cat.hidden && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">
                                    Hidden
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  title="Move up"
                                  onClick={() => {
                                    const res = reorderBusinessCategory(categories, cat.id, 'up');
                                    if (res.ok) onUpdateCategories(res.categories);
                                  }}
                                  className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Move down"
                                  onClick={() => {
                                    const res = reorderBusinessCategory(categories, cat.id, 'down');
                                    if (res.ok) onUpdateCategories(res.categories);
                                  }}
                                  className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCatId(cat.id);
                                    setEditingCatName(cat.name);
                                  }}
                                  className="text-blue-700 hover:underline font-semibold cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = toggleHideBusinessCategory(
                                      categories,
                                      cat.id,
                                      !cat.hidden,
                                    );
                                    if (!res.ok) {
                                      setCatError(res.error || 'Hide toggle failed.');
                                      return;
                                    }
                                    setCatError(null);
                                    if (!cat.hidden && categoryFilter === cat.id) {
                                      setCategoryFilter('all');
                                    }
                                    onUpdateCategories(res.categories);
                                  }}
                                  className="text-amber-700 hover:underline font-semibold cursor-pointer"
                                >
                                  {cat.hidden ? 'Show' : 'Hide'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (refCount > 0) {
                                      setDeleteConfirmCatId(cat.id);
                                      setDeleteReassignCatId(otherTargets[0]?.id ?? '');
                                      return;
                                    }
                                    const res = deleteBusinessCategory(
                                      categories,
                                      cat.id,
                                      products,
                                    );
                                    if (!res.ok) {
                                      setCatError(res.error || 'Delete failed.');
                                      return;
                                    }
                                    setCatError(null);
                                    if (categoryFilter === cat.id) setCategoryFilter('all');
                                    onUpdateCategories(res.categories, res.products);
                                  }}
                                  className="text-rose-600 hover:underline font-semibold cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {deleteConfirmCatId === cat.id && (
                          <div
                            data-testid={`cat-reassign-prompt-${cat.id}`}
                            className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center gap-2 text-[11px]"
                          >
                            <span className="font-semibold text-amber-950">
                              Reassign {refCount} item(s) to:
                            </span>
                            <select
                              value={deleteReassignCatId}
                              onChange={(e) => setDeleteReassignCatId(e.target.value)}
                              className="h-7 px-2 rounded border border-amber-300 bg-white text-xs"
                            >
                              {otherTargets.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                const res = deleteBusinessCategory(
                                  categories,
                                  cat.id,
                                  products,
                                  {
                                    reassignToId: deleteReassignCatId,
                                    requireExplicitIfReferenced: true,
                                  },
                                );
                                if (!res.ok) {
                                  setCatError(res.error || 'Reassign & delete failed.');
                                  return;
                                }
                                setDeleteConfirmCatId(null);
                                setCatError(null);
                                if (categoryFilter === cat.id) setCategoryFilter('all');
                                onUpdateCategories(res.categories, res.products);
                              }}
                              className="h-7 px-2.5 rounded bg-rose-600 text-white font-bold cursor-pointer"
                            >
                              Reassign &amp; Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const res = toggleHideBusinessCategory(categories, cat.id, true);
                                setDeleteConfirmCatId(null);
                                if (res.ok) onUpdateCategories(res.categories);
                              }}
                              className="h-7 px-2.5 rounded border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
                            >
                              Archive / Hide Instead
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmCatId(null)}
                              className="text-slate-500 font-semibold ml-auto cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-Modals */}
      <ProductFormModal
        isOpen={productFormOpen}
        businessId={businessId}
        featureFlags={featureFlags}
        categories={categories}
        onUpdateCategories={onUpdateCategories}
        kotEnabled={kotEnabled}
        kotDishCategories={kotDishCategories}
        existingProducts={products}
        vendors={vendors}
        editingProduct={editingProduct}
        initialBarcode={prefillBarcode}
        initialPresetMode={productFormPreset}
        initialIngredientId={seedIngredientId}
        defaultAdvancedOpen={productFormAdvanced}
        onSaveProduct={onSaveProduct}
        onClose={() => {
          setProductFormOpen(false);
          setEditingProduct(null);
          setPrefillBarcode(undefined);
          setSeedIngredientId(undefined);
        }}
      />

      <BarcodeScannerModal
        isOpen={scannerOpen}
        products={products}
        onDetectedCode={
          scannerCallbackRef.current
            ? (code) => {
                const cb = scannerCallbackRef.current;
                scannerCallbackRef.current = null;
                setScannerOpen(false);
                cb?.(code);
              }
            : undefined
        }
        onOpenAddWithBarcode={(code) => {
          setScannerOpen(false);
          openQuickAdd(code, true, 'direct');
        }}
        onSelectExistingProduct={(prod) => {
          setSearchQuery(prod.barcode);
          setSubTab('overview');
        }}
        onClose={() => {
          scannerCallbackRef.current = null;
          setScannerOpen(false);
        }}
      />

      <PurchaseInvoiceOcrModal
        isOpen={ocrOpen}
        businessId={businessId}
        defaultProvider={featureFlags.ocrProvider}
        pricingMode={featureFlags.purchasePricingMode}
        products={products}
        vendors={vendors}
        existingBills={purchaseBills}
        offlineQueue={offlineOcrQueue}
        onQuickAddVendor={onQuickAddVendor}
        onSaveToOfflineQueue={onSaveToOfflineOcrQueue}
        onRemoveFromOfflineQueue={onRemoveFromOfflineOcrQueue}
        onHandoffToPurchaseBill={(input) => {
          setEditingPurchaseBill(null);
          setOcrPrefillDraft(input);
          setOcrOpen(false);
          setPurchaseEntryOpen(true);
        }}
        onSaveOcrAsDraft={(input) => {
          onSavePurchaseDraft(input);
          setSubTab('purchase_bills');
        }}
        onClose={() => setOcrOpen(false)}
      />

      <PurchaseBillEntryModal
        isOpen={purchaseEntryOpen}
        businessId={businessId}
        pricingMode={featureFlags.purchasePricingMode}
        products={products}
        vendors={vendors}
        vendorLedger={vendorLedger}
        existingBills={purchaseBills}
        editingBill={editingPurchaseBill}
        prefillDraft={ocrPrefillDraft}
        onClose={() => {
          setPurchaseEntryOpen(false);
          setEditingPurchaseBill(null);
          setOcrPrefillDraft(null);
        }}
        onQuickAddVendor={onQuickAddVendor}
        onOpenBarcodeScanner={(onScanned) => {
          scannerCallbackRef.current = onScanned;
          setScannerOpen(true);
        }}
        onSaveDraft={(input) => {
          onSavePurchaseDraft(input);
          setPurchaseEntryOpen(false);
          setEditingPurchaseBill(null);
          setOcrPrefillDraft(null);
          setSubTab('purchase_bills');
        }}
        onSaveAndConfirm={(input, editReason) => {
          onConfirmPurchaseBill(input, editReason);
          setPurchaseEntryOpen(false);
          setEditingPurchaseBill(null);
          setOcrPrefillDraft(null);
          setSubTab('purchase_bills');
        }}
      />

      <VendorBillImporterModal
        isOpen={vendorImporterOpen}
        businessId={businessId}
        pricingMode={featureFlags.purchasePricingMode}
        products={products}
        vendors={vendors}
        existingBills={purchaseBills}
        isGstBusiness={isGstBusiness}
        onQuickAddVendor={(v) =>
          onQuickAddVendor({
            name: v.name,
            phone: v.phone,
            gstin: v.gstin || '',
            address: '',
          })
        }
        onImportAndConfirm={(importInput) => {
          if (onImportVendorBill) {
            const out = onImportVendorBill(importInput);
            if (out.ok) setSubTab('purchase_bills');
            return out;
          }
          const check = saveVendorBillImportIdempotent({
            input: importInput,
            items: products,
            movements,
            bills: purchaseBills,
            vendorLedger,
            actorName,
            allowNegativeStock: featureFlags.allowNegativeStock,
          });
          if (!check.ok || !check.bill) {
            return {
              ok: false,
              error: check.error,
              duplicateBlocked: check.duplicateBlocked,
            };
          }
          onConfirmPurchaseBill({
            businessId: check.bill.businessId,
            vendorId: check.bill.vendorId,
            vendorName: check.bill.vendorName,
            vendorPhone: check.bill.vendorPhone,
            vendorGstin: check.bill.vendorGstin,
            billNumber: check.bill.billNumber,
            billDate: check.bill.billDate,
            entryDate: check.bill.entryDate,
            dueDate: check.bill.dueDate,
            notes: check.bill.notes,
            attachmentName: check.bill.attachmentName,
            source: 'Manual',
            pricingModeUsed: check.bill.pricingModeUsed,
            lines: check.bill.lines,
            otherCharges: check.bill.otherCharges,
            payments: check.bill.payments,
          });
          setSubTab('purchase_bills');
          return { ok: true };
        }}
        onClose={() => setVendorImporterOpen(false)}
      />

      <PayVendorModal
        isOpen={payVendorOpen}
        businessId={businessId}
        vendors={vendors}
        vendorLedger={vendorLedger}
        bills={purchaseBills}
        initialVendorId={payVendorInitialId}
        onSubmitSettlement={(payload) => {
          onSettleVendorBills(payload);
          setPayVendorOpen(false);
          setPayVendorInitialId(undefined);
        }}
        onRecordAdvance={
          onRecordVendorAdvance
            ? (payload) => {
                onRecordVendorAdvance(payload);
                setPayVendorOpen(false);
                setPayVendorInitialId(undefined);
              }
            : undefined
        }
        onClose={() => {
          setPayVendorOpen(false);
          setPayVendorInitialId(undefined);
        }}
      />
    </div>
  );
};
