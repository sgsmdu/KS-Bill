import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Plus,
  Save,
  Upload,
  X,
} from 'lucide-react';
import { CATEGORIES } from '../../data/catalog';
import { VendorRecord } from '../../types/directory';
import { GstMode, ManagedProduct, MarginType } from '../../types/inventory';
import {
  computeSellingPriceFromMargin,
  isDuplicateBarcode,
  roundMoney,
  suggestNextPlu,
  suggestShortcutCode,
} from '../../utils/inventoryLogic';
import { ProductAvatar } from './ProductAvatar';

interface ProductFormModalProps {
  isOpen: boolean;
  existingProducts: ManagedProduct[];
  vendors: VendorRecord[];
  editingProduct?: ManagedProduct | null;
  initialBarcode?: string;
  defaultAdvancedOpen?: boolean;
  onSaveProduct: (product: ManagedProduct, isEdit: boolean) => void;
  onClose: () => void;
}

const UNITS = ['Nos', 'Pcs', 'Box', 'Pack', 'Set', 'Kg', 'Ltr', 'Mtr', 'Job', 'Pt'];
const GST_RATES = [0, 5, 12, 18, 28];

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  isOpen,
  existingProducts,
  vendors,
  editingProduct,
  initialBarcode,
  defaultAdvancedOpen = false,
  onSaveProduct,
  onClose,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(defaultAdvancedOpen);
  const [name, setName] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [openingStock, setOpeningStock] = useState('');
  const [unit, setUnit] = useState('Nos');

  // Advanced fields
  const [plu, setPlu] = useState('');
  const [shortcutCode, setShortcutCode] = useState('');
  const [shortcutManuallyEdited, setShortcutManuallyEdited] = useState(false);
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('accessories');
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

  const resetForm = (prefillBarcode = '', openAdv = defaultAdvancedOpen) => {
    setAdvancedOpen(openAdv);
    setName('');
    setSellingPrice('');
    setPurchasePrice('');
    setOpeningStock('');
    setUnit('Nos');
    setPlu(suggestNextPlu(existingProducts));
    setShortcutCode('');
    setShortcutManuallyEdited(false);
    setBarcode(prefillBarcode);
    setCategoryId('accessories');
    setBrand('');
    setRackNumber('');
    setMarginType('percent');
    setMarginValue('');
    setGstRate(18);
    setGstMode('exclusive');
    setMinStock('5');
    setDescription('');
    setImage(undefined);
    setSupplierId('');
    setError(null);
  };

  useEffect(() => {
    if (!isOpen) return;
    setSavedBanner(null);
    if (editingProduct) {
      setAdvancedOpen(true);
      setName(editingProduct.name);
      setSellingPrice(String(editingProduct.price));
      setPurchasePrice(String(editingProduct.purchasePrice || ''));
      setOpeningStock(String(editingProduct.stock));
      setUnit(editingProduct.unit || 'Nos');
      setPlu(editingProduct.plu);
      setShortcutCode(editingProduct.shortcutCode);
      setShortcutManuallyEdited(true);
      setBarcode(editingProduct.barcode);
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
      resetForm(initialBarcode || '', defaultAdvancedOpen || Boolean(initialBarcode));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editingProduct, initialBarcode, defaultAdvancedOpen]);

  // Auto-suggest unique shortcut code from product name initials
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

  if (!isOpen) return null;

  const handleApplyMargin = (nextPurchase: string, nextType: MarginType, nextVal: string) => {
    const cost = parseFloat(nextPurchase);
    const val = parseFloat(nextVal);
    if (Number.isFinite(cost) && cost > 0 && Number.isFinite(val)) {
      const computed = computeSellingPriceFromMargin(cost, nextType, val);
      setSellingPrice(String(computed));
    }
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

  const buildAndSubmit = (addAnother: boolean) => {
    setError(null);
    const cleanName = name.trim();
    const parsedSelling = parseFloat(sellingPrice);
    if (!cleanName) {
      setError('Product Name is required.');
      return;
    }
    if (!Number.isFinite(parsedSelling) || parsedSelling <= 0) {
      setError('Enter a valid Selling Price greater than 0.');
      return;
    }
    if (duplicateBarcode) {
      setError(`Barcode "${barcode.trim()}" is already assigned to another product.`);
      return;
    }

    const existingCodes = existingProducts
      .filter((p) => p.id !== editingProduct?.id)
      .map((p) => p.shortcutCode);
    const finalShortcut = (
      shortcutCode.trim() || suggestShortcutCode(cleanName, existingCodes)
    ).toUpperCase();

    const finalPlu = plu.trim() || suggestNextPlu(existingProducts);
    const finalBarcode = barcode.trim() || `890${finalPlu.padStart(4, '0')}`;
    const parsedPurchase = parseFloat(purchasePrice);
    const finalPurchase =
      Number.isFinite(parsedPurchase) && parsedPurchase >= 0 ? roundMoney(parsedPurchase) : 0;
    const parsedStock = parseFloat(openingStock);
    const finalStock =
      Number.isFinite(parsedStock) && parsedStock >= 0 ? roundMoney(parsedStock) : 0;
    const parsedMinStock = parseFloat(minStock);
    const finalMinStock =
      Number.isFinite(parsedMinStock) && parsedMinStock >= 0 ? parsedMinStock : 5;
    const parsedMargin = parseFloat(marginValue);
    const matchedVendor = vendors.find((v) => v.id === supplierId);
    const nowLabel = new Date().toLocaleDateString([], {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    const record: ManagedProduct = {
      id: editingProduct?.id ?? `p-${Date.now()}`,
      plu: finalPlu,
      shortcutCode: finalShortcut,
      sku: editingProduct?.sku ?? `${categoryId.slice(0, 3).toUpperCase()}-${finalPlu}`,
      barcode: finalBarcode,
      name: cleanName,
      shortName: cleanName.length > 20 ? `${cleanName.slice(0, 18)}…` : cleanName,
      tamilName: editingProduct?.tamilName ?? cleanName,
      categoryId,
      price: roundMoney(parsedSelling),
      purchasePrice: finalPurchase,
      taxRate: gstMode === 'exempt' ? 0 : gstRate,
      gstMode,
      unit: unit || 'Nos',
      stock: editingProduct ? editingProduct.stock : finalStock,
      minStock: finalMinStock,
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
      setSavedBanner(`Saved "${cleanName}" — ready for next product.`);
      resetForm('', false);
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
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <ProductAvatar
              image={image}
              shortcutCode={shortcutCode || 'PR'}
              name={name || 'New Product'}
              size="md"
            />
            <div className="min-w-0">
              <h2 id="product-form-title" className="text-sm sm:text-base font-bold text-slate-900">
                {editingProduct ? 'Edit Product Details' : 'Quick Add Product'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {editingProduct
                  ? 'Stock quantity is changed only through Stock Movements (no silent overwrite).'
                  : 'Fast entry by default — expand Advanced Details only when needed.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product form"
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

          {/* Quick Add Section (Always Visible by Default) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="prod-name-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Product Name <span className="text-red-600">*</span>
              </label>
              <input
                id="prod-name-input"
                data-testid="prod-name-input"
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Dell Monitor 24 Inch"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="prod-selling-price"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Selling Price (₹) <span className="text-red-600">*</span>
              </label>
              <input
                id="prod-selling-price"
                data-testid="prod-selling-price"
                type="number"
                step="0.01"
                min="0"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="0.00"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="prod-purchase-price"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Purchase Price (₹) <span className="text-slate-400">(optional)</span>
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

            <div>
              <label
                htmlFor="prod-opening-stock"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {editingProduct ? 'Current Stock (read-only here)' : 'Opening Stock (optional)'}
              </label>
              <input
                id="prod-opening-stock"
                data-testid="prod-opening-stock"
                type="number"
                step="1"
                min="0"
                disabled={Boolean(editingProduct)}
                value={openingStock}
                onChange={(e) => setOpeningStock(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="prod-unit"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Unit
              </label>
              <select
                id="prod-unit"
                data-testid="prod-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Expandable Advanced Details Toggle */}
          <div className="pt-1 border-t border-slate-200">
            <button
              type="button"
              data-testid="product-advanced-toggle"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((o) => !o)}
              className="w-full py-2 flex items-center justify-between text-xs font-bold text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              <span>Advanced Details (Shortcut, Barcode, Margin, GST, Rack, Supplier)</span>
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
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Product Shortcut Number (PLU)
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
                    Product Shortcut Name (Auto-Suggested)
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
                    Barcode (unique across catalog)
                  </label>
                  <input
                    type="text"
                    data-testid="prod-barcode-input"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Scan or type barcode (e.g. 8901999)"
                    className={`w-full h-9 px-2.5 rounded-lg border font-mono text-xs text-slate-900 ${
                      duplicateBarcode ? 'border-red-500 bg-red-50' : 'border-slate-300'
                    }`}
                  />
                  {duplicateBarcode && (
                    <p
                      data-testid="duplicate-barcode-warning"
                      className="text-[11px] font-semibold text-red-600 mt-1"
                    >
                      Duplicate barcode detected — each product must have a unique barcode.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    {CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="e.g. Dell, HP, Epson"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rack Number
                  </label>
                  <input
                    type="text"
                    value={rackNumber}
                    onChange={(e) => setRackNumber(e.target.value)}
                    placeholder="e.g. R-04A"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Minimum Stock Alert
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={minStock}
                    onChange={(e) => setMinStock(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
                  />
                </div>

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
                    onChange={(e) => setGstMode(e.target.value as GstMode)}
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
                    onChange={(e) => setGstRate(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 disabled:bg-slate-100"
                  >
                    {GST_RATES.map((rate) => (
                      <option key={rate} value={rate}>
                        {rate}% GST
                      </option>
                    ))}
                  </select>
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
                    Product Image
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
                    {!image && (
                      <span className="text-[11px] text-slate-500">
                        Uses shortcut initials avatar
                      </span>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Product Description
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional specifications, warranty or packing notes..."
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
            Cancel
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
              <span>{editingProduct ? 'Save Changes' : 'Save Product'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
