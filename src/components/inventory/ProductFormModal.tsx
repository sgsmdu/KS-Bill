import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChefHat,
  ChevronDown,
  ChevronUp,
  CopyPlus,
  Eye,
  EyeOff,
  Plus,
  Save,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BusinessFeatureFlags } from '../../types/adminSettings';
import { Category, SellMode } from '../../types/billing';
import { VendorRecord } from '../../types/directory';
import {
  GstMode,
  ItemRecipe,
  ManagedProduct,
  MarginType,
  RecipeIngredient,
} from '../../types/inventory';
import {
  addBusinessCategory,
  countProductsInCategory,
  deleteBusinessCategory,
  getAssignableCategories,
  getDefaultCategoryId,
  renameBusinessCategory,
  reorderBusinessCategory,
  toggleHideBusinessCategory,
} from '../../utils/inventoryCategories';
import { isRecipeAndWastageEnabled } from '../../utils/shopGating';
import {
  computeSellingPriceForGstMode,
  isDuplicateBarcode,
  roundMoney,
  suggestNextPlu,
  suggestShortcutCode,
} from '../../utils/inventoryLogic';
import {
  calculateRecipeMetrics,
  normalizeItemUnitConfig,
  STANDARD_UNIT_OPTIONS,
} from '../../utils/itemRecipeLogic';
import { formatPaise, generateUuid } from '../../utils/money';
import { ProductAvatar } from './ProductAvatar';

export type ItemFormPresetMode = 'direct' | 'raw_material' | 'recipe' | 'service';

interface ProductFormModalProps {
  isOpen: boolean;
  businessId: string;
  featureFlags: BusinessFeatureFlags;
  categories: Category[];
  onUpdateCategories?: (next: Category[], updatedProducts?: ManagedProduct[]) => void;
  kotEnabled?: boolean;
  kotDishCategories?: string[];
  existingProducts: ManagedProduct[];
  vendors: VendorRecord[];
  editingProduct?: ManagedProduct | null;
  initialBarcode?: string;
  initialPresetMode?: ItemFormPresetMode;
  initialIngredientId?: string;
  defaultAdvancedOpen?: boolean;
  onSaveProduct: (product: ManagedProduct, isEdit: boolean) => void;
  onClose: () => void;
}

const UNITS = ['Nos', 'kg', 'g', 'l', 'ml', 'box', 'Pack', 'Pcs', 'Set', 'Plate', 'Cup', 'Job'];
const GST_RATES = [0, 5, 12, 18, 28];

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  isOpen,
  businessId,
  featureFlags,
  categories,
  onUpdateCategories,
  kotEnabled = false,
  kotDishCategories = ['Starters', 'Main', 'Side', 'Gravy', 'Pre-Cooked'],
  existingProducts,
  vendors,
  editingProduct,
  initialBarcode,
  initialPresetMode = 'direct',
  initialIngredientId,
  defaultAdvancedOpen = false,
  onSaveProduct,
  onClose,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(defaultAdvancedOpen);
  const [name, setName] = useState('');
  const [tamilName, setTamilName] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [openingStock, setOpeningStock] = useState('');
  const [unit, setUnit] = useState('Nos');

  // Unified Item Model flags
  const [trackStock, setTrackStock] = useState<boolean>(true);
  const [sellable, setSellable] = useState<boolean>(true);
  const [sellMode, setSellMode] = useState<SellMode>('direct');
  const [variantLabel, setVariantLabel] = useState<string>('');
  const [parentRecipeName, setParentRecipeName] = useState<string>('');

  // Units & Conversion config
  const [purchaseUnit, setPurchaseUnit] = useState<string>('Nos');
  const [stockUnit, setStockUnit] = useState<string>('Nos');
  const [usageUnit, setUsageUnit] = useState<string>('Nos');
  const [purchaseToStockFactor, setPurchaseToStockFactor] = useState<string>('1');
  const [stockToUsageFactor, setStockToUsageFactor] = useState<string>('1');

  // Recipe Builder state
  const [wastagePercent, setWastagePercent] = useState<string>('5');
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([]);

  // Decoupled KOT Menu Item state (only active when KOT add-on is ON)
  const [isMenuItem, setIsMenuItem] = useState<boolean>(false);
  const [kotCategory, setKotCategory] = useState<string>(
    () => kotDishCategories[1] || kotDishCategories[0] || 'Main',
  );
  const [kotCookTimeSec, setKotCookTimeSec] = useState<string>('120');

  // Inline Quick Add Category Manager state
  const [inlineCatOpen, setInlineCatOpen] = useState(false);
  const [inlineNewCatName, setInlineNewCatName] = useState('');
  const [inlineEditingCatId, setInlineEditingCatId] = useState<string | null>(null);
  const [inlineEditingCatName, setInlineEditingCatName] = useState('');
  const [inlineDeleteCatId, setInlineDeleteCatId] = useState<string | null>(null);
  const [inlineReassignTargetId, setInlineReassignTargetId] = useState<string>('');
  const [inlineCatError, setInlineCatError] = useState<string | null>(null);

  // Advanced fields
  const [plu, setPlu] = useState('');
  const [shortcutCode, setShortcutCode] = useState('');
  const [shortcutManuallyEdited, setShortcutManuallyEdited] = useState(false);
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState(() => getDefaultCategoryId(categories));
  const [brand, setBrand] = useState('');
  const [rackNumber, setRackNumber] = useState('');
  const [marginType, setMarginType] = useState<MarginType>('percent');
  const [marginValue, setMarginValue] = useState('');
  const [gstRate, setGstRate] = useState<number>(18);
  const [gstMode, setGstMode] = useState<GstMode>('exclusive');
  const [minStock, setMinStock] = useState('5');
  const [description, setDescription] = useState('');
  const [image, setImage] = useState<string | undefined>(undefined);
  const [supplierId, setSupplierId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const stockCandidates = useMemo(
    () =>
      existingProducts.filter(
        (p) => p.trackStock && p.status === 'active' && p.id !== editingProduct?.id,
      ),
    [existingProducts, editingProduct?.id],
  );

  const recipeWastageEnabled = isRecipeAndWastageEnabled(featureFlags);
  const showRestaurantKindSelector = recipeWastageEnabled;

  const applyPresetMode = (mode: ItemFormPresetMode, seedIngredientId?: string) => {
    if (mode === 'raw_material') {
      setTrackStock(true);
      setSellable(false);
      setSellMode('direct');
      setUnit('kg');
      const cfg = normalizeItemUnitConfig('kg');
      setPurchaseUnit(cfg.purchaseUnit);
      setStockUnit(cfg.stockUnit);
      setUsageUnit(cfg.usageUnit);
      setPurchaseToStockFactor(String(cfg.purchaseToStockFactor));
      setStockToUsageFactor(String(cfg.stockToUsageFactor));
      setIngredients([]);
      return;
    }
    if (mode === 'recipe') {
      setTrackStock(false);
      setSellable(true);
      setSellMode('recipe');
      setUnit('Plate');
      setGstRate(5);
      if (seedIngredientId) {
        const stockItem = existingProducts.find((p) => p.id === seedIngredientId);
        if (stockItem) {
          const cfg = normalizeItemUnitConfig(stockItem.unit, stockItem.unitConfig);
          setIngredients([
            {
              id: generateUuid(),
              stockItemId: stockItem.id,
              stockItemName: stockItem.shortName || stockItem.name,
              qtyPerPortion: cfg.usageUnit === 'g' || cfg.usageUnit === 'ml' ? 100 : 1,
              usageUnit: cfg.usageUnit,
            },
          ]);
        }
      }
      return;
    }
    if (mode === 'service') {
      setTrackStock(false);
      setSellable(true);
      setSellMode('service');
      setUnit('Job');
      setCategoryId('service');
      setIngredients([]);
      return;
    }
    // Direct
    setTrackStock(true);
    setSellable(true);
    setSellMode('direct');
    setIngredients([]);
  };

  const resetForm = (
    prefillBarcode = '',
    openAdv = defaultAdvancedOpen,
    preset: ItemFormPresetMode = initialPresetMode,
    seedIngredientId?: string,
  ) => {
    setAdvancedOpen(openAdv);
    setName('');
    setTamilName('');
    setSellingPrice('');
    setPurchasePrice('');
    setOpeningStock('');
    setUnit('Nos');
    setPurchaseUnit('Nos');
    setStockUnit('Nos');
    setUsageUnit('Nos');
    setPurchaseToStockFactor('1');
    setStockToUsageFactor('1');
    setVariantLabel('');
    setParentRecipeName('');
    setWastagePercent('5');
    setIngredients([]);
    setIsMenuItem(false);
    setKotCategory(kotDishCategories[1] || kotDishCategories[0] || 'Main');
    setKotCookTimeSec('120');
    setPlu(suggestNextPlu(existingProducts));
    setShortcutCode('');
    setShortcutManuallyEdited(false);
    setBarcode(prefillBarcode);
    setCategoryId(getDefaultCategoryId(categories));
    setBrand('');
    setRackNumber('');
    setMarginType(featureFlags.defaultRecipeMarginType || 'percent');
    setMarginValue('');
    setGstRate(featureFlags.presetType === 'restaurant' ? 5 : 18);
    setGstMode('exclusive');
    setMinStock('5');
    setDescription('');
    setImage(undefined);
    setSupplierId('');
    setError(null);
    setInlineCatOpen(false);
    setInlineNewCatName('');
    setInlineEditingCatId(null);
    setInlineDeleteCatId(null);
    setInlineCatError(null);
    applyPresetMode(preset, seedIngredientId);
  };

  useEffect(() => {
    if (!isOpen) return;
    setSavedBanner(null);
    if (editingProduct) {
      setAdvancedOpen(true);
      setName(editingProduct.name);
      setTamilName(editingProduct.tamilName || '');
      setSellingPrice(editingProduct.price > 0 ? String(editingProduct.price) : '');
      setPurchasePrice(
        editingProduct.purchasePrice > 0 ? String(editingProduct.purchasePrice) : '',
      );
      setOpeningStock(String(editingProduct.stock));
      setUnit(editingProduct.unit || 'Nos');
      setTrackStock(editingProduct.trackStock);
      setSellable(editingProduct.sellable);
      setSellMode(editingProduct.sellMode);
      setVariantLabel(editingProduct.variantLabel || '');
      setParentRecipeName(editingProduct.parentRecipeName || '');

      const cfg = normalizeItemUnitConfig(editingProduct.unit, editingProduct.unitConfig);
      setPurchaseUnit(cfg.purchaseUnit);
      setStockUnit(cfg.stockUnit);
      setUsageUnit(cfg.usageUnit);
      setPurchaseToStockFactor(String(cfg.purchaseToStockFactor));
      setStockToUsageFactor(String(cfg.stockToUsageFactor));

      setWastagePercent(String(editingProduct.recipe?.wastagePercent ?? 5));
      setIngredients(editingProduct.recipe?.ingredients ?? []);
      setIsMenuItem(Boolean(editingProduct.isMenuItem));
      setKotCategory(
        editingProduct.kotCategory || kotDishCategories[1] || kotDishCategories[0] || 'Main',
      );
      setKotCookTimeSec(String(editingProduct.kotCookTimeSec || 120));

      setPlu(editingProduct.plu);
      setShortcutCode(editingProduct.shortcutCode);
      setShortcutManuallyEdited(true);
      setBarcode(editingProduct.barcode || '');
      setCategoryId(editingProduct.categoryId);
      setBrand(editingProduct.brand || '');
      setRackNumber(editingProduct.rackNumber || '');
      setMarginType(editingProduct.marginType || 'percent');
      setMarginValue(String(editingProduct.marginValue ?? ''));
      setGstRate(editingProduct.taxRate);
      setGstMode(editingProduct.gstMode || 'exclusive');
      setMinStock(String(editingProduct.minStock ?? 5));
      setDescription(editingProduct.description || '');
      setImage(editingProduct.image);
      setSupplierId(editingProduct.supplierId || '');
      setError(null);
    } else {
      resetForm(
        initialBarcode || '',
        defaultAdvancedOpen || Boolean(initialBarcode),
        initialPresetMode,
        initialIngredientId,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isOpen,
    editingProduct,
    initialBarcode,
    defaultAdvancedOpen,
    initialPresetMode,
    initialIngredientId,
  ]);

  useEffect(() => {
    if (shortcutManuallyEdited || editingProduct) return;
    if (!name.trim()) {
      setShortcutCode('');
      return;
    }
    const existingCodes = existingProducts.map((p) => p.shortcutCode);
    setShortcutCode(suggestShortcutCode(name, existingCodes));
  }, [name, shortcutManuallyEdited, editingProduct, existingProducts]);

  const duplicateBarcode = useMemo(
    () => isDuplicateBarcode(barcode, existingProducts, editingProduct?.id),
    [barcode, existingProducts, editingProduct?.id],
  );

  // Live Recipe Costing preview
  const liveRecipeMetrics = useMemo(() => {
    if (sellMode !== 'recipe') return null;
    const tempRecipe: ItemRecipe = {
      id: editingProduct?.recipe?.id || 'preview',
      businessId,
      itemId: editingProduct?.id || 'preview',
      wastagePercent: parseFloat(wastagePercent) || 0,
      ingredients,
      updatedAt: new Date().toISOString(),
    };
    return calculateRecipeMetrics(
      tempRecipe,
      existingProducts,
      featureFlags.defaultRecipeMarginType,
      featureFlags.defaultRecipeMarginValue,
    );
  }, [
    sellMode,
    editingProduct,
    businessId,
    wastagePercent,
    ingredients,
    existingProducts,
    featureFlags.defaultRecipeMarginType,
    featureFlags.defaultRecipeMarginValue,
  ]);

  if (!isOpen) return null;

  const handleUnitChange = (nextUnit: string) => {
    setUnit(nextUnit);
    const cfg = normalizeItemUnitConfig(nextUnit);
    setPurchaseUnit(cfg.purchaseUnit);
    setStockUnit(cfg.stockUnit);
    setUsageUnit(cfg.usageUnit);
    setPurchaseToStockFactor(String(cfg.purchaseToStockFactor));
    setStockToUsageFactor(String(cfg.stockToUsageFactor));
  };

  const handleApplyMargin = (
    nextPurchase: string,
    nextType: MarginType,
    nextVal: string,
    nextGstMode: GstMode = gstMode,
    nextGstRate: number = gstRate,
  ) => {
    const cost = parseFloat(nextPurchase);
    const val = parseFloat(nextVal);
    if (Number.isFinite(cost) && cost > 0 && Number.isFinite(val)) {
      const computed = computeSellingPriceForGstMode(
        cost,
        nextType,
        val,
        nextGstMode,
        nextGstMode === 'exempt' ? 0 : nextGstRate,
      );
      setSellingPrice(String(computed));
    }
  };

  const handleAddIngredientRow = () => {
    const unused =
      stockCandidates.find((c) => !ingredients.some((i) => i.stockItemId === c.id)) ||
      stockCandidates[0];
    if (!unused) return;
    const cfg = normalizeItemUnitConfig(unused.unit, unused.unitConfig);
    setIngredients((prev) => [
      ...prev,
      {
        id: generateUuid(),
        stockItemId: unused.id,
        stockItemName: unused.shortName || unused.name,
        qtyPerPortion: cfg.usageUnit === 'g' || cfg.usageUnit === 'ml' ? 100 : 1,
        usageUnit: cfg.usageUnit,
      },
    ]);
  };

  const handleUpdateIngredient = (
    rowId: string,
    patch: Partial<Pick<RecipeIngredient, 'stockItemId' | 'qtyPerPortion' | 'usageUnit'>>,
  ) => {
    setIngredients((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (patch.stockItemId && patch.stockItemId !== row.stockItemId) {
          const item = stockCandidates.find((s) => s.id === patch.stockItemId);
          const cfg = item ? normalizeItemUnitConfig(item.unit, item.unitConfig) : undefined;
          return {
            ...row,
            stockItemId: patch.stockItemId,
            stockItemName: item?.shortName || item?.name || row.stockItemName,
            usageUnit: cfg?.usageUnit || row.usageUnit,
          };
        }
        return { ...row, ...patch };
      }),
    );
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImage(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSavePortionVariant = (label: string, scale: number) => {
    if (!name.trim() || ingredients.length === 0) return;
    const baseName = (parentRecipeName || name).replace(/\s*\((Full|Half|Regular)\)$/i, '').trim();
    const variantName = `${baseName} (${label})`;
    const scaledIngredients = ingredients.map((ing) => ({
      ...ing,
      id: generateUuid(),
      qtyPerPortion: Math.round(ing.qtyPerPortion * scale * 1000) / 1000,
    }));
    const newId = generateUuid();
    const newPlu = suggestNextPlu(existingProducts);
    const newShortcut = suggestShortcutCode(
      variantName,
      existingProducts.map((p) => p.shortcutCode),
    );
    const tempRecipe: ItemRecipe = {
      id: generateUuid(),
      businessId,
      itemId: newId,
      wastagePercent: parseFloat(wastagePercent) || 0,
      ingredients: scaledIngredients,
      portionLabel: label,
      baseItemId: editingProduct?.id,
      updatedAt: new Date().toISOString(),
    };
    const metrics = calculateRecipeMetrics(
      tempRecipe,
      existingProducts,
      featureFlags.defaultRecipeMarginType,
      featureFlags.defaultRecipeMarginValue,
    );
    const nowLabel = new Date().toLocaleDateString([], {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    const variantRecord: ManagedProduct = {
      id: newId,
      businessId,
      plu: newPlu,
      shortcutCode: newShortcut,
      sku: `VAR-${newPlu}`,
      barcode: '',
      name: variantName,
      shortName: variantName.length > 20 ? `${variantName.slice(0, 18)}…` : variantName,
      tamilName: tamilName ? `${tamilName} (${label})` : variantName,
      categoryId,
      price:
        parseFloat(sellingPrice) > 0
          ? roundMoney(parseFloat(sellingPrice) * scale)
          : metrics.suggestedPriceRupees || 100,
      purchasePrice: metrics.totalCostRupees,
      taxRate: gstMode === 'exempt' ? 0 : gstRate,
      gstMode,
      unit: unit || 'Plate',
      stock: 0,
      minStock: 0,
      trackStock: false,
      sellable: true,
      sellMode: 'recipe',
      variantLabel: label,
      parentRecipeName: baseName,
      recipe: tempRecipe,
      brand: brand.trim() || 'KS Kitchen',
      rackNumber: rackNumber.trim() || 'KITCHEN',
      marginType: featureFlags.defaultRecipeMarginType,
      marginValue: featureFlags.defaultRecipeMarginValue,
      description: `${label} portion variant of ${baseName}`,
      status: 'active',
      createdAt: nowLabel,
      updatedAt: nowLabel,
    };

    onSaveProduct(variantRecord, false);
    setSavedBanner(`Created "${variantName}" as a separate portion sale item.`);
  };

  const buildAndSubmit = (addAnother: boolean) => {
    setError(null);
    const cleanName = name.trim();
    const parsedSelling = parseFloat(sellingPrice);
    if (!cleanName) {
      setError('Item Name is required / பொருள் பெயர் அவசியம்.');
      return;
    }
    if (sellable && (!Number.isFinite(parsedSelling) || parsedSelling <= 0)) {
      setError('Enter a valid Selling Price > ₹0 for sellable items.');
      return;
    }
    if (sellMode === 'recipe' && recipeWastageEnabled && ingredients.length === 0) {
      setError('Add at least one stock ingredient to this recipe.');
      return;
    }
    const parsedKotCook = parseInt(kotCookTimeSec, 10);
    if (kotEnabled && isMenuItem) {
      if (!kotCategory.trim()) {
        setError('Select a Cooking Category for this KOT Menu item.');
        return;
      }
      if (!Number.isFinite(parsedKotCook) || parsedKotCook <= 0) {
        setError('Enter Cook Time (cook_time_sec > 0) for this KOT Menu item.');
        return;
      }
    }
    if (duplicateBarcode) {
      setError(`Barcode "${barcode.trim()}" is already assigned to another item.`);
      return;
    }

    const existingCodes = existingProducts
      .filter((p) => p.id !== editingProduct?.id)
      .map((p) => p.shortcutCode);
    const finalShortcut = (
      shortcutCode.trim() || suggestShortcutCode(cleanName, existingCodes)
    ).toUpperCase();

    const finalPlu = plu.trim() || suggestNextPlu(existingProducts);
    // GLOBAL RULE: Never auto-create products with made-up barcodes
    const finalBarcode = barcode.trim();
    const parsedPurchase = parseFloat(purchasePrice);
    const computedRecipeCost = liveRecipeMetrics ? liveRecipeMetrics.totalCostRupees : 0;
    const finalPurchase =
      sellMode === 'recipe'
        ? computedRecipeCost
        : Number.isFinite(parsedPurchase) && parsedPurchase >= 0
          ? roundMoney(parsedPurchase)
          : 0;
    const parsedStock = parseFloat(openingStock);
    const finalStock =
      trackStock && Number.isFinite(parsedStock) ? Math.round(parsedStock * 1000) / 1000 : 0;
    const parsedMinStock = parseFloat(minStock);
    const finalMinStock =
      trackStock && Number.isFinite(parsedMinStock) && parsedMinStock >= 0 ? parsedMinStock : 0;
    const parsedMargin = parseFloat(marginValue);
    const matchedVendor = vendors.find((v) => v.id === supplierId);
    const nowLabel = new Date().toLocaleDateString([], {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    const itemId = editingProduct?.id ?? generateUuid();
    const p2s = parseFloat(purchaseToStockFactor);
    const s2u = parseFloat(stockToUsageFactor);
    const finalUnitConfig = trackStock
      ? normalizeItemUnitConfig(stockUnit || unit, {
          purchaseUnit: purchaseUnit || stockUnit || unit,
          stockUnit: stockUnit || unit,
          usageUnit: usageUnit || stockUnit || unit,
          purchaseToStockFactor: Number.isFinite(p2s) && p2s > 0 ? p2s : 1,
          stockToUsageFactor: Number.isFinite(s2u) && s2u > 0 ? s2u : 1,
        })
      : undefined;

    const finalRecipe: ItemRecipe | undefined =
      sellMode === 'recipe' && recipeWastageEnabled
        ? {
            id: editingProduct?.recipe?.id ?? generateUuid(),
            businessId,
            itemId,
            wastagePercent: Math.max(0, parseFloat(wastagePercent) || 0),
            ingredients: ingredients.filter((i) => i.stockItemId && i.qtyPerPortion > 0),
            portionLabel: variantLabel.trim() || undefined,
            updatedAt: new Date().toISOString(),
          }
        : undefined;

    const record: ManagedProduct = {
      id: itemId,
      businessId,
      plu: finalPlu,
      shortcutCode: finalShortcut,
      sku: editingProduct?.sku ?? `${categoryId.slice(0, 3).toUpperCase()}-${finalPlu}`,
      barcode: finalBarcode,
      name: cleanName,
      shortName: cleanName.length > 20 ? `${cleanName.slice(0, 18)}…` : cleanName,
      tamilName: tamilName.trim() || editingProduct?.tamilName || cleanName,
      categoryId,
      price: sellable && Number.isFinite(parsedSelling) ? roundMoney(parsedSelling) : 0,
      purchasePrice: finalPurchase,
      taxRate: gstMode === 'exempt' ? 0 : gstRate,
      gstMode,
      unit: finalUnitConfig?.stockUnit || unit || 'Nos',
      unitConfig: finalUnitConfig,
      stock: editingProduct ? editingProduct.stock : finalStock,
      minStock: finalMinStock,
      trackStock,
      sellable,
      sellMode: recipeWastageEnabled ? sellMode : sellMode === 'recipe' ? 'direct' : sellMode,
      recipe: finalRecipe,
      isMenuItem: kotEnabled ? isMenuItem : editingProduct?.isMenuItem,
      kotCategory: kotEnabled && isMenuItem ? kotCategory.trim() : undefined,
      kotCookTimeSec: kotEnabled && isMenuItem ? Math.round(parsedKotCook) : undefined,
      notKotMenuItem: kotEnabled && !isMenuItem ? true : false,
      variantLabel: variantLabel.trim() || undefined,
      parentRecipeName: parentRecipeName.trim() || undefined,
      brand: brand.trim() || 'General',
      rackNumber: rackNumber.trim() || 'R-01',
      marginType,
      marginValue: Number.isFinite(parsedMargin) ? parsedMargin : 0,
      description: description.trim(),
      image,
      supplierId: matchedVendor?.id,
      supplierName: matchedVendor?.name,
      status: editingProduct?.status ?? 'active',
      createdAt: editingProduct?.createdAt ?? nowLabel,
      updatedAt: nowLabel,
    };

    onSaveProduct(record, Boolean(editingProduct));

    if (addAnother && !editingProduct) {
      setSavedBanner(`Saved "${cleanName}" — ready for next item.`);
      resetForm('', false, initialPresetMode);
    } else {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-form-title"
      data-testid="product-form-modal"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl w-full max-w-2xl max-h-[94vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <ProductAvatar
              image={image}
              shortcutCode={shortcutCode || 'PR'}
              name={name || 'New Item'}
              size="md"
            />
            <div className="min-w-0">
              <h2 id="product-form-title" className="text-sm sm:text-base font-bold text-slate-900">
                {editingProduct
                  ? 'Edit Item / பொருள் திருத்து'
                  : 'Quick Add Item / புதிய பொருள்'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {editingProduct
                  ? 'Stock changes are recorded only via Stock Movements.'
                  : 'One unified item form — adapts to your business preset.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close item form"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            buildAndSubmit(false);
          }}
          className="p-4 sm:p-5 overflow-y-auto ks-scroll-y flex-1 space-y-4"
        >
          {savedBanner && (
            <div
              role="status"
              data-testid="product-saved-another-banner"
              className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800"
            >
              {savedBanner}
            </div>
          )}

          {error && (
            <div
              role="alert"
              data-testid="product-form-error"
              className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Restaurant Preset: 4-kind unified selector | Retail/Computer Shop: Clean "Sell this item" toggle */}
          {showRestaurantKindSelector ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[11px] font-bold text-slate-600 mb-2">
                Item Kind / பொருள் வகை
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  data-testid="kind-direct"
                  onClick={() => applyPresetMode('direct')}
                  className={`rounded-lg border px-2 py-2 text-left text-[11px] font-semibold transition cursor-pointer ${
                    trackStock && sellable && sellMode === 'direct'
                      ? 'border-blue-600 bg-blue-50 text-blue-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div>Direct Item</div>
                  <div className="text-[10px] font-normal text-slate-500">நேரடி விற்பனை</div>
                </button>
                {featureFlags.enableRawMaterials && (
                  <button
                    type="button"
                    data-testid="kind-raw-material"
                    onClick={() => applyPresetMode('raw_material')}
                    className={`rounded-lg border px-2 py-2 text-left text-[11px] font-semibold transition cursor-pointer ${
                      trackStock && !sellable
                        ? 'border-amber-600 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>Raw Material</div>
                    <div className="text-[10px] font-normal text-slate-500">மூலப்பொருள்</div>
                  </button>
                )}
                {featureFlags.enableRecipes && (
                  <button
                    type="button"
                    data-testid="kind-recipe"
                    onClick={() => applyPresetMode('recipe')}
                    className={`rounded-lg border px-2 py-2 text-left text-[11px] font-semibold transition cursor-pointer ${
                      sellMode === 'recipe'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>Menu (Recipe)</div>
                    <div className="text-[10px] font-normal text-slate-500">சமையல் உணவு</div>
                  </button>
                )}
                {featureFlags.enableServices && (
                  <button
                    type="button"
                    data-testid="kind-service"
                    onClick={() => applyPresetMode('service')}
                    className={`rounded-lg border px-2 py-2 text-left text-[11px] font-semibold transition cursor-pointer ${
                      sellMode === 'service'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>Service</div>
                    <div className="text-[10px] font-normal text-slate-500">சேவை (இருப்பில்லை)</div>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="toggle-sell-this-item"
                  checked={sellable}
                  onChange={(e) => setSellable(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Sell this item / விற்பனை பொருள்</span>
              </label>

              {featureFlags.enableServices && (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sellMode === 'service'}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSellMode('service');
                        setTrackStock(false);
                        setSellable(true);
                      } else {
                        setSellMode('direct');
                        setTrackStock(true);
                      }
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Service (no stock) / சேவை</span>
                </label>
              )}
            </div>
          )}

          {/* Quick Add Core Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="prod-name-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Item Name / பொருள் பெயர் <span className="text-red-600">*</span>
              </label>
              <input
                id="prod-name-input"
                data-testid="prod-name-input"
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  sellMode === 'recipe'
                    ? 'e.g. Mutton Biryani (Full)'
                    : !sellable
                      ? 'e.g. Basmati Rice / Fresh Milk'
                      : featureFlags.presetType === 'restaurant'
                        ? 'e.g. Ghee Masala Dosa'
                        : featureFlags.presetType === 'retail'
                          ? 'e.g. Ponni Raw Rice 5kg'
                          : 'e.g. Dell Monitor 24 Inch'
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            {sellable && (
              <div>
                <label
                  htmlFor="prod-selling-price"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Selling Price (₹) / விற்பனை விலை <span className="text-red-600">*</span>
                </label>
                <input
                  id="prod-selling-price"
                  data-testid="prod-selling-price"
                  type="number"
                  step="0.01"
                  min="0"
                  required={sellable}
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            {sellMode !== 'recipe' && (
              <div>
                <label
                  htmlFor="prod-purchase-price"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Purchase Cost (₹ / {stockUnit || unit}) / கொள்முதல் விலை
                </label>
                <input
                  id="prod-purchase-price"
                  data-testid="prod-purchase-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={purchasePrice}
                  onChange={(e) => {
                    setPurchasePrice(e.target.value);
                    if (marginValue) handleApplyMargin(e.target.value, marginType, marginValue);
                  }}
                  placeholder="0.00"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            {trackStock && (
              <div>
                <label
                  htmlFor="prod-opening-stock"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {editingProduct
                    ? `Current Stock (${stockUnit})`
                    : `Opening Stock (${stockUnit}) / தொடக்க இருப்பு`}
                </label>
                <input
                  id="prod-opening-stock"
                  data-testid="prod-opening-stock"
                  type="number"
                  step="0.01"
                  disabled={Boolean(editingProduct)}
                  value={openingStock}
                  onChange={(e) => setOpeningStock(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="prod-unit"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {trackStock ? 'Stock Unit / இருப்பு அலகு' : 'Sale Unit / விற்பனை அலகு'}
              </label>
              <select
                id="prod-unit"
                data-testid="prod-unit"
                value={unit}
                onChange={(e) => handleUnitChange(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            {/* Category Selector + Inline Add / Edit / Manage Action */}
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="prod-category-select"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Category / பிரிவு
                </label>
                {onUpdateCategories && (
                  <button
                    type="button"
                    data-testid="product-inline-manage-categories-btn"
                    onClick={() => {
                      setInlineCatError(null);
                      setInlineCatOpen((o) => !o);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                  >
                    <Tag className="w-3 h-3" />
                    <span>{inlineCatOpen ? 'Done Managing' : '+ Add / Edit Categories'}</span>
                  </button>
                )}
              </div>
              <select
                id="prod-category-select"
                data-testid="prod-category-select"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {getAssignableCategories(categories).map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>

              {inlineCatOpen && onUpdateCategories && (
                <div
                  data-testid="product-inline-categories-panel"
                  className="mt-2 p-3 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-2.5 text-xs"
                >
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      data-testid="inline-new-category-input"
                      value={inlineNewCatName}
                      onChange={(e) => setInlineNewCatName(e.target.value)}
                      placeholder="New category name (e.g. Tiffin, Cool Drinks)"
                      className="flex-1 h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <button
                      type="button"
                      data-testid="inline-add-category-btn"
                      onClick={() => {
                        const res = addBusinessCategory(categories, inlineNewCatName);
                        if (!res.ok || !res.category) {
                          setInlineCatError(res.error || 'Could not add category.');
                          return;
                        }
                        setInlineCatError(null);
                        setInlineNewCatName('');
                        onUpdateCategories(res.categories);
                        setCategoryId(res.category.id);
                      }}
                      className="h-8 px-3 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold cursor-pointer"
                    >
                      Add
                    </button>
                  </div>

                  {inlineCatError && (
                    <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                      {inlineCatError}
                    </div>
                  )}

                  <div className="divide-y divide-slate-200/70 bg-white border border-slate-200 rounded-lg max-h-48 overflow-y-auto">
                    {categories
                      .filter((c) => c.id !== 'all')
                      .map((cat) => {
                        const refCount = countProductsInCategory(existingProducts, cat.id);
                        const isEditing = inlineEditingCatId === cat.id;
                        const isConfirmingDelete = inlineDeleteCatId === cat.id;
                        const otherTargets = getAssignableCategories(categories).filter(
                          (c) => c.id !== cat.id,
                        );
                        return (
                          <div key={cat.id} className="px-2.5 py-1.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              {isEditing ? (
                                <div className="flex-1 flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={inlineEditingCatName}
                                    onChange={(e) => setInlineEditingCatName(e.target.value)}
                                    className="flex-1 h-7 px-2 rounded border border-blue-400 text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = renameBusinessCategory(
                                        categories,
                                        cat.id,
                                        inlineEditingCatName,
                                      );
                                      if (!res.ok) {
                                        setInlineCatError(res.error || 'Rename failed.');
                                        return;
                                      }
                                      setInlineCatError(null);
                                      setInlineEditingCatId(null);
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
                                    <span className="text-[10px] font-mono text-slate-400">
                                      ({refCount})
                                    </span>
                                    {cat.hidden && (
                                      <span className="px-1 py-0.5 rounded bg-slate-100 text-slate-500 text-[9.5px] font-bold">
                                        Hidden
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      title="Move up"
                                      onClick={() => {
                                        const res = reorderBusinessCategory(categories, cat.id, 'up');
                                        if (res.ok) onUpdateCategories(res.categories);
                                      }}
                                      className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                                    >
                                      <ArrowUp className="w-3 h-3" />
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
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInlineEditingCatId(cat.id);
                                        setInlineEditingCatName(cat.name);
                                      }}
                                      className="text-blue-700 font-semibold hover:underline cursor-pointer"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      title={cat.hidden ? 'Show in Touch Billing' : 'Hide from Touch Billing'}
                                      onClick={() => {
                                        const res = toggleHideBusinessCategory(
                                          categories,
                                          cat.id,
                                          !cat.hidden,
                                        );
                                        if (!res.ok) setInlineCatError(res.error || 'Toggle failed.');
                                        else {
                                          setInlineCatError(null);
                                          onUpdateCategories(res.categories);
                                        }
                                      }}
                                      className="p-0.5 text-slate-500 hover:text-amber-700 cursor-pointer"
                                    >
                                      {cat.hidden ? (
                                        <Eye className="w-3 h-3" />
                                      ) : (
                                        <EyeOff className="w-3 h-3" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (refCount > 0) {
                                          setInlineDeleteCatId(cat.id);
                                          setInlineReassignTargetId(otherTargets[0]?.id ?? '');
                                          return;
                                        }
                                        const res = deleteBusinessCategory(
                                          categories,
                                          cat.id,
                                          existingProducts,
                                        );
                                        if (!res.ok) {
                                          setInlineCatError(res.error || 'Delete failed.');
                                          return;
                                        }
                                        setInlineCatError(null);
                                        onUpdateCategories(res.categories, res.products);
                                        if (categoryId === cat.id) {
                                          setCategoryId(getDefaultCategoryId(res.categories));
                                        }
                                      }}
                                      className="text-rose-600 font-semibold hover:underline cursor-pointer"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>

                            {isConfirmingDelete && (
                              <div className="p-2 rounded bg-amber-50 border border-amber-200 flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="font-semibold text-amber-950">
                                  {refCount} item(s) use &ldquo;{cat.name}&rdquo;. Reassign to:
                                </span>
                                <select
                                  value={inlineReassignTargetId}
                                  onChange={(e) => setInlineReassignTargetId(e.target.value)}
                                  className="h-6 px-1.5 rounded border border-amber-300 bg-white text-[11px]"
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
                                      existingProducts,
                                      {
                                        reassignToId: inlineReassignTargetId,
                                        requireExplicitIfReferenced: true,
                                      },
                                    );
                                    if (!res.ok) {
                                      setInlineCatError(res.error || 'Reassign & delete failed.');
                                      return;
                                    }
                                    setInlineDeleteCatId(null);
                                    setInlineCatError(null);
                                    onUpdateCategories(res.categories, res.products);
                                    if (categoryId === cat.id) {
                                      setCategoryId(
                                        inlineReassignTargetId ||
                                          getDefaultCategoryId(res.categories),
                                      );
                                    }
                                  }}
                                  className="h-6 px-2 rounded bg-rose-600 text-white font-bold cursor-pointer"
                                >
                                  Reassign &amp; Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = toggleHideBusinessCategory(categories, cat.id, true);
                                    setInlineDeleteCatId(null);
                                    if (res.ok) onUpdateCategories(res.categories);
                                  }}
                                  className="h-6 px-2 rounded border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
                                >
                                  Hide Instead
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInlineDeleteCatId(null)}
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
              )}
            </div>
          </div>

          {/* KOT Menu Item Toggle (Decoupled from Recipe & Wastage — ONLY when KOT is ON) */}
          {kotEnabled && sellable && (
            <div
              data-testid="kot-menu-item-section"
              className="rounded-xl border border-orange-200 bg-orange-50/50 p-3 space-y-2.5"
            >
              <label className="inline-flex items-center gap-2 text-xs font-bold text-orange-950 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="product-is-menu-item-toggle"
                  checked={isMenuItem}
                  onChange={(e) => setIsMenuItem(e.target.checked)}
                  className="h-4 w-4 rounded border-orange-400 text-orange-600 focus:ring-orange-500"
                />
                <span>Is Menu Item? (Route to Kitchen KOT)</span>
              </label>

              {isMenuItem && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Cooking Category *
                    </label>
                    <select
                      data-testid="product-kot-category-select"
                      value={kotCategory}
                      onChange={(e) => setKotCategory(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    >
                      {kotDishCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Cook Time (cook_time_sec) *
                    </label>
                    <input
                      type="number"
                      min={5}
                      step={5}
                      data-testid="product-kot-cook-time-input"
                      value={kotCookTimeSec}
                      onChange={(e) => setKotCookTimeSec(e.target.value)}
                      placeholder="120"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Units & Conversions Section (visible ONLY when Raw Materials / Recipe & Wastage is enabled) */}
          {trackStock && featureFlags.enableRawMaterials && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <div className="text-xs font-bold text-slate-800">
                Unit Conversions / அலகு மாற்றம் (kg↔g, l↔ml, box↔nos)
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                    Purchase Unit
                  </label>
                  <select
                    value={purchaseUnit}
                    onChange={(e) => setPurchaseUnit(e.target.value)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    {STANDARD_UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                    Stock Unit
                  </label>
                  <select
                    value={stockUnit}
                    onChange={(e) => {
                      setStockUnit(e.target.value);
                      setUnit(e.target.value);
                    }}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    {STANDARD_UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                    Usage Unit
                  </label>
                  <select
                    value={usageUnit}
                    onChange={(e) => setUsageUnit(e.target.value)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    {STANDARD_UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600 whitespace-nowrap">1 {purchaseUnit} =</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={purchaseToStockFactor}
                    onChange={(e) => setPurchaseToStockFactor(e.target.value)}
                    className="w-20 h-8 px-2 rounded border border-slate-300 font-mono text-xs bg-white"
                  />
                  <span className="text-slate-700 font-semibold">{stockUnit}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600 whitespace-nowrap">1 {stockUnit} =</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={stockToUsageFactor}
                    onChange={(e) => setStockToUsageFactor(e.target.value)}
                    className="w-20 h-8 px-2 rounded border border-slate-300 font-mono text-xs bg-white"
                  />
                  <span className="text-slate-700 font-semibold">{usageUnit}</span>
                </div>
              </div>
            </div>
          )}

          {/* Recipe Builder (ONLY visible when sellMode === 'recipe' and featureFlags.enableRecipes) */}
          {sellMode === 'recipe' && featureFlags.enableRecipes && (
            <div
              data-testid="recipe-builder-section"
              className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                  <ChefHat className="w-4 h-4 text-emerald-700" />
                  <span>Recipe &amp; Ingredients / சமையல் செய்முறை</span>
                </div>
                <button
                  type="button"
                  data-testid="btn-add-recipe-ingredient"
                  onClick={handleAddIngredientRow}
                  disabled={stockCandidates.length === 0}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Ingredient / சேர்</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Wastage % / சமையல் கழிவு %
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    data-testid="recipe-wastage-input"
                    value={wastagePercent}
                    onChange={(e) => setWastagePercent(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                  />
                </div>
                {featureFlags.enablePortionVariants && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Portion Label (optional) / அளவு (Full / Half)
                    </label>
                    <input
                      type="text"
                      value={variantLabel}
                      onChange={(e) => setVariantLabel(e.target.value)}
                      placeholder="e.g. Full, Half, Mini"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Ingredient Rows */}
              {ingredients.length === 0 ? (
                <div className="rounded-lg border border-dashed border-emerald-300 bg-white/70 p-3 text-center text-xs text-slate-500">
                  No ingredients added yet. Click &ldquo;Add Ingredient&rdquo; to link raw materials.
                </div>
              ) : (
                <div className="space-y-2">
                  {ingredients.map((row) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-12 gap-1.5 items-center rounded-lg border border-slate-200 bg-white p-2"
                    >
                      <select
                        value={row.stockItemId}
                        onChange={(e) =>
                          handleUpdateIngredient(row.id, { stockItemId: e.target.value })
                        }
                        aria-label="Ingredient stock item"
                        className="col-span-12 sm:col-span-6 h-8 px-2 rounded border border-slate-300 bg-white text-xs"
                      >
                        {stockCandidates.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.shortName || item.name} ({item.stock}{' '}
                            {item.unitConfig?.stockUnit || item.unit})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={row.qtyPerPortion}
                        onChange={(e) =>
                          handleUpdateIngredient(row.id, {
                            qtyPerPortion: parseFloat(e.target.value) || 0,
                          })
                        }
                        aria-label="Quantity per portion"
                        className="col-span-5 sm:col-span-2 h-8 px-2 rounded border border-slate-300 font-mono text-xs"
                      />
                      <select
                        value={row.usageUnit}
                        onChange={(e) =>
                          handleUpdateIngredient(row.id, { usageUnit: e.target.value })
                        }
                        aria-label="Usage unit"
                        className="col-span-5 sm:col-span-3 h-8 px-2 rounded border border-slate-300 bg-white text-xs"
                      >
                        {STANDARD_UNIT_OPTIONS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setIngredients((prev) => prev.filter((i) => i.id !== row.id))
                        }
                        aria-label="Remove ingredient"
                        className="col-span-2 sm:col-span-1 h-8 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Live Cost & Suggested Price Strip */}
              {liveRecipeMetrics && ingredients.length > 0 && (
                <div className="rounded-xl bg-white border border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="text-slate-600">
                      Recipe Cost / செய்முறை செலவு:{' '}
                      <span
                        data-testid="recipe-live-cost"
                        className="font-mono font-bold text-slate-900"
                      >
                        {formatPaise(liveRecipeMetrics.totalCostPaise)}
                      </span>
                    </div>
                    <div className="text-slate-600">
                      Can make / செய்யலாம்:{' '}
                      <span className="font-mono font-bold text-blue-700">
                        {liveRecipeMetrics.canMakePortions} portions
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="btn-apply-suggested-price"
                      onClick={() => setSellingPrice(String(liveRecipeMetrics.suggestedPriceRupees))}
                      className="rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2.5 py-1.5 text-[11px] font-bold text-blue-800 cursor-pointer"
                    >
                      Use Suggested {formatPaise(liveRecipeMetrics.suggestedPricePaise)} (+
                      {featureFlags.defaultRecipeMarginValue}
                      {featureFlags.defaultRecipeMarginType === 'percent' ? '%' : '₹'})
                    </button>
                    {featureFlags.enablePortionVariants && (
                      <button
                        type="button"
                        onClick={() => handleSavePortionVariant('Half', 0.55)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 cursor-pointer"
                      >
                        <CopyPlus className="w-3.5 h-3.5" />
                        <span>Create Half Variant</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Expandable Advanced Details Toggle */}
          <div className="pt-1 border-t border-slate-200">
            <button
              type="button"
              data-testid="product-advanced-toggle"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((o) => !o)}
              className="w-full py-2 flex items-center justify-between text-xs font-bold text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              <span>Advanced Details (Tamil Name, Shortcut, Barcode, Margin, GST, Supplier)</span>
              {advancedOpen ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            {advancedOpen && (
              <div
                data-testid="product-advanced-section"
                className="mt-2 pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tamil Name / தமிழ் பெயர்
                  </label>
                  <input
                    type="text"
                    value={tamilName}
                    onChange={(e) => setTamilName(e.target.value)}
                    placeholder="e.g. சிக்கன் பிரியாணி"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Shortcut Number (PLU)
                  </label>
                  <input
                    type="text"
                    value={plu}
                    onChange={(e) => setPlu(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Shortcut Code (Auto-Suggested)
                  </label>
                  <input
                    type="text"
                    data-testid="prod-shortcut-input"
                    value={shortcutCode}
                    onChange={(e) => {
                      setShortcutManuallyEdited(true);
                      setShortcutCode(e.target.value.toUpperCase().slice(0, 5));
                    }}
                    placeholder="e.g. DM"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono uppercase text-xs text-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Barcode (optional — never auto-generated)
                  </label>
                  <input
                    type="text"
                    data-testid="prod-barcode-input"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Leave blank or scan real barcode"
                    className={`w-full h-9 px-2.5 rounded-lg border font-mono text-xs text-slate-900 ${
                      duplicateBarcode ? 'border-red-500 bg-red-50' : 'border-slate-300'
                    }`}
                  />
                  {duplicateBarcode && (
                    <p
                      data-testid="duplicate-barcode-warning"
                      className="text-[11px] font-semibold text-red-600 mt-1"
                    >
                      Duplicate barcode detected — each item must have a unique barcode.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder={
                      featureFlags.presetType === 'restaurant'
                        ? 'e.g. House Kitchen, Amul, Aachi'
                        : featureFlags.presetType === 'retail'
                          ? 'e.g. Aashirvaad, TATA, Local'
                          : 'e.g. Dell, HP, Local'
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rack / Kitchen Shelf
                  </label>
                  <input
                    type="text"
                    value={rackNumber}
                    onChange={(e) => setRackNumber(e.target.value)}
                    placeholder="e.g. R-04A"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
                  />
                </div>

                {trackStock && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Minimum Stock Alert ({stockUnit})
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={minStock}
                      onChange={(e) => setMinStock(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Margin Type
                  </label>
                  <select
                    value={marginType}
                    onChange={(e) => {
                      const next = e.target.value as MarginType;
                      setMarginType(next);
                      if (marginValue) handleApplyMargin(purchasePrice, next, marginValue);
                    }}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    <option value="percent">Percentage (%)</option>
                    <option value="flat">Flat Amount (₹)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Margin {marginType === 'percent' ? '%' : '₹'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={marginValue}
                    onChange={(e) => {
                      setMarginValue(e.target.value);
                      handleApplyMargin(purchasePrice, marginType, e.target.value);
                    }}
                    placeholder="Auto-calculates Selling Price"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    GST Configuration
                  </label>
                  <select
                    value={gstMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as GstMode;
                      setGstMode(nextMode);
                      if (marginValue) {
                        handleApplyMargin(purchasePrice, marginType, marginValue, nextMode, gstRate);
                      }
                    }}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    <option value="exclusive">GST Exclusive</option>
                    <option value="inclusive">GST Inclusive</option>
                    <option value="exempt">GST Exempt (0%)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GST Rate</label>
                  <select
                    disabled={gstMode === 'exempt'}
                    value={gstRate}
                    onChange={(e) => {
                      const nextRate = Number(e.target.value);
                      setGstRate(nextRate);
                      if (marginValue) {
                        handleApplyMargin(purchasePrice, marginType, marginValue, gstMode, nextRate);
                      }
                    }}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 disabled:bg-slate-100"
                  >
                    {GST_RATES.map((rate) => (
                      <option key={rate} value={rate}>
                        {rate}% GST
                      </option>
                    ))}
                  </select>
                  {sellable && Number(sellingPrice) > 0 && gstMode === 'inclusive' && gstRate > 0 && (
                    <div className="mt-1 text-[10px] font-mono text-emerald-700">
                      Incl. GST: Taxable ₹
                      {roundMoney(Number(sellingPrice) / (1 + gstRate / 100)).toFixed(2)} + Tax ₹
                      {roundMoney(
                        Number(sellingPrice) - Number(sellingPrice) / (1 + gstRate / 100),
                      ).toFixed(2)}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Supplier</label>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    <option value="">No default supplier</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Item Image
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="h-9 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Upload</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageUpload}
                        className="sr-only"
                      />
                    </label>
                    {image && (
                      <button
                        type="button"
                        onClick={() => setImage(undefined)}
                        className="text-xs text-red-600 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Notes / Description
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={
                      featureFlags.presetType === 'restaurant'
                        ? 'Optional kitchen prep notes, spice level or allergen info...'
                        : featureFlags.presetType === 'retail'
                          ? 'Optional pack size, shelf or batch notes...'
                          : 'Optional hardware specifications or warranty notes...'
                    }
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                  />
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Cancel / ரத்து
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {!editingProduct && (
              <button
                type="button"
                data-testid="product-save-add-another-btn"
                onClick={() => buildAndSubmit(true)}
                className="h-9 px-3.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save &amp; Add Another</span>
              </button>
            )}
            <button
              type="button"
              data-testid="product-save-btn"
              onClick={() => buildAndSubmit(false)}
              className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{editingProduct ? 'Save Changes / சேமி' : 'Save Item / சேமி'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
