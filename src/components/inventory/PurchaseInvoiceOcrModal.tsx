import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileUp,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { createSampleOcrDraft } from '../../data/sampleModules';
import { VendorRecord } from '../../types/directory';
import {
  ManagedProduct,
  OcrInvoiceDraft,
  OcrLineItem,
  OcrMatchAction,
} from '../../types/inventory';
import { formatCurrency } from '../../utils/billing';
import {
  calculateOcrTotals,
  roundMoney,
  validateOcrDraft,
} from '../../utils/inventoryLogic';

interface PurchaseInvoiceOcrModalProps {
  isOpen: boolean;
  products: ManagedProduct[];
  vendors: VendorRecord[];
  existingPurchaseInvoiceNumbers: string[];
  onQuickCreateVendor: (name: string, phone: string, gstin?: string) => VendorRecord;
  onConfirmPurchase: (draft: OcrInvoiceDraft) => void;
  onClose: () => void;
}

export const PurchaseInvoiceOcrModal: React.FC<PurchaseInvoiceOcrModalProps> = ({
  isOpen,
  products,
  vendors,
  existingPurchaseInvoiceNumbers,
  onQuickCreateVendor,
  onConfirmPurchase,
  onClose,
}) => {
  const [step, setStep] = useState<'input' | 'verify'>('input');
  const [draft, setDraft] = useState<OcrInvoiceDraft | null>(null);
  const [vendorSearch, setVendorSearch] = useState('');
  const [showAddVendorInline, setShowAddVendorInline] = useState(false);
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorPhone, setNewVendorPhone] = useState('');
  const [newVendorGstin, setNewVendorGstin] = useState('');
  const [duplicateTestMode, setDuplicateTestMode] = useState(false);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.phone.replace(/[^\d]/g, '').includes(q.replace(/[^\d]/g, '')),
    );
  }, [vendorSearch, vendors]);

  const warnings = useMemo(
    () => (draft ? validateOcrDraft(draft, existingPurchaseInvoiceNumbers) : []),
    [draft, existingPurchaseInvoiceNumbers],
  );

  const totals = useMemo(() => (draft ? calculateOcrTotals(draft) : null), [draft]);

  if (!isOpen) return null;

  const hasBlockingError = warnings.some((w) => w.severity === 'error');

  const launchExtraction = (method: 'camera' | 'upload', fileName?: string) => {
    const nextDraft = createSampleOcrDraft(method, fileName, duplicateTestMode);
    setDraft(nextDraft);
    setVendorSearch(nextDraft.vendorName);
    setStep('verify');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, method: 'camera' | 'upload') => {
    const file = e.target.files?.[0];
    if (!file) return;
    launchExtraction(method, file.name);
    e.target.value = '';
  };

  const handleCameraCaptureClick = async () => {
    setCameraNotice(null);
    // Support mobile camera capture via file input + desktop sample capture fallback
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        setCameraNotice(
          'Camera permission unavailable on this device — loaded sample Camera Capture invoice for verification.',
        );
      }
    }
    launchExtraction('camera', 'Camera Capture — Supplier Invoice Photo');
  };

  const updateItem = (itemId: string, updater: (item: OcrLineItem) => OcrLineItem) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item) => {
          if (item.id !== itemId) return item;
          const updated = updater(item);
          const base = roundMoney(updated.quantity * updated.purchasePrice);
          const lineTotal = roundMoney(base + updated.gstAmount);
          return { ...updated, lineTotal };
        }),
      };
    });
  };

  const handleRecalculateItemGst = (itemId: string) => {
    updateItem(itemId, (item) => {
      const base = roundMoney(item.quantity * item.purchasePrice);
      const gstAmount = roundMoney(base * (item.gstRate / 100));
      return {
        ...item,
        gstAmount,
        lowConfidenceFields: item.lowConfidenceFields.filter((f) => f !== 'gstRate'),
      };
    });
  };

  const handleSelectVendor = (vendor: VendorRecord) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            vendorId: vendor.id,
            vendorName: vendor.name,
            vendorGstin: vendor.gstin || prev.vendorGstin,
          }
        : prev,
    );
    setVendorSearch(vendor.name);
  };

  const handleCreateVendorInline = () => {
    if (!newVendorName.trim()) return;
    const created = onQuickCreateVendor(
      newVendorName.trim(),
      newVendorPhone.trim(),
      newVendorGstin.trim().toUpperCase(),
    );
    handleSelectVendor(created);
    setShowAddVendorInline(false);
    setNewVendorName('');
    setNewVendorPhone('');
    setNewVendorGstin('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-ocr-title"
      data-testid="purchase-ocr-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-5xl max-h-[94vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 id="purchase-ocr-title" className="text-sm sm:text-base font-bold text-slate-900">
              Purchase Invoice OCR — Camera Capture &amp; PDF/Image Upload
            </h2>
            <p className="text-[11px] text-slate-500">
              {step === 'input'
                ? 'Choose either Camera Capture or PDF/Image Upload. Stock and Vendor Ledger update only after manual verification.'
                : `Verifying extracted invoice from ${draft?.sourceLabel}. Review all warnings and product matches before confirming.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close purchase OCR modal"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto ks-scroll-y flex-1 space-y-4">
          {step === 'input' ? (
            <>
              {cameraNotice && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                  {cameraNotice}
                </div>
              )}

              {/* Both Mandatory Input Methods Side-by-Side */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Method 1: Device Camera Capture */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                      <Camera className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">
                      1. Capture Purchase Invoice (Camera)
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Snap a photo of a printed supplier bill on mobile, tablet, or webcam. Extracts
                      vendor GSTIN, invoice number, item rows, decimal rates (e.g. ₹100.10), and GST.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="ocr-camera-capture-btn"
                      onClick={handleCameraCaptureClick}
                      className="h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" aria-hidden="true" />
                      <span>Capture via Camera</span>
                    </button>
                    <label className="h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <span>Native Camera Photo</span>
                      <input
                        ref={cameraInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => handleFileChange(e, 'camera')}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>

                {/* Method 2: PDF / Image Upload */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                      <FileUp className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">
                      2. Upload Purchase Invoice (PDF / Image)
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Upload a supplier PDF, JPG, or PNG bill from your computer or phone storage.
                      Automatically checks duplicate invoice numbers, GST totals, and item matching.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <label
                      data-testid="ocr-upload-file-label"
                      className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileUp className="w-4 h-4" aria-hidden="true" />
                      <span>Upload PDF / Image</span>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,image/*"
                        onChange={(e) => handleFileChange(e, 'upload')}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="ocr-sample-upload-btn"
                      onClick={() =>
                        launchExtraction('upload', 'southern_electronics_bill_4429.pdf')
                      }
                      className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                    >
                      Load Sample PDF
                    </button>
                  </div>
                </div>
              </div>

              {/* Prototype toggle to demo duplicate invoice check */}
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">
                  Sample OCR verification never auto-saves or modifies stock until you click{' '}
                  <strong className="text-slate-900">Confirm &amp; Update Stock</strong>.
                </span>
                <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={duplicateTestMode}
                    onChange={(e) => setDuplicateTestMode(e.target.checked)}
                  />
                  <span>Simulate Duplicate Invoice Warning (PUR-2026-4410)</span>
                </label>
              </div>
            </>
          ) : (
            draft &&
            totals && (
              <div data-testid="ocr-verification-screen" className="space-y-4">
                {/* Warnings Banner */}
                {warnings.length > 0 && (
                  <div
                    data-testid="ocr-warnings-panel"
                    className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                      <AlertTriangle className="w-4 h-4 text-amber-700" aria-hidden="true" />
                      <span>Manual Verification Required ({warnings.length} alert{warnings.length === 1 ? '' : 's'})</span>
                    </div>
                    <ul className="space-y-1 text-xs text-amber-900 list-disc pl-5">
                      {warnings.map((w) => (
                        <li
                          key={w.id}
                          className={w.severity === 'error' ? 'font-bold text-red-700' : ''}
                        >
                          {w.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Vendor Search & Selection in Purchase Entry */}
                <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Vendor &amp; Invoice Header (Editable)
                    </h3>
                    <button
                      type="button"
                      data-testid="ocr-add-new-vendor-toggle"
                      onClick={() => setShowAddVendorInline((s) => !s)}
                      className="text-xs font-semibold text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add New Vendor</span>
                    </button>
                  </div>

                  {/* Vendor Search */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="sm:col-span-2 relative">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Search Vendor (Name or Mobile)
                      </label>
                      <div className="relative">
                        <Search
                          className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          data-testid="purchase-vendor-search"
                          value={vendorSearch}
                          onChange={(e) => {
                            setVendorSearch(e.target.value);
                            setDraft((prev) =>
                              prev ? { ...prev, vendorName: e.target.value } : prev,
                            );
                          }}
                          placeholder="Search vendor by name or phone..."
                          className="w-full h-9 pl-8 pr-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                        />
                      </div>
                      {vendorSearch.trim() && (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {filteredVendors.slice(0, 4).map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => handleSelectVendor(v)}
                              className={`px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                                draft.vendorId === v.id
                                  ? 'bg-blue-700 border-blue-700 text-white'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-blue-50'
                              }`}
                            >
                              {v.name} {v.phone ? `· ${v.phone}` : ''}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Vendor GSTIN
                      </label>
                      <input
                        type="text"
                        value={draft.vendorGstin}
                        onChange={(e) =>
                          setDraft((prev) =>
                            prev ? { ...prev, vendorGstin: e.target.value.toUpperCase() } : prev,
                          )
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Invoice Number{' '}
                        {draft.lowConfidenceHeaderFields.includes('invoiceNumber') && (
                          <span className="text-amber-700">(Verify)</span>
                        )}
                      </label>
                      <input
                        type="text"
                        data-testid="ocr-invoice-number-input"
                        value={draft.invoiceNumber}
                        onChange={(e) =>
                          setDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  invoiceNumber: e.target.value,
                                  lowConfidenceHeaderFields: prev.lowConfidenceHeaderFields.filter(
                                    (f) => f !== 'invoiceNumber',
                                  ),
                                }
                              : prev,
                          )
                        }
                        className={`w-full h-9 px-2.5 rounded-lg border font-mono text-xs text-slate-900 ${
                          draft.lowConfidenceHeaderFields.includes('invoiceNumber')
                            ? 'border-amber-400 bg-amber-50'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Invoice Date
                      </label>
                      <input
                        type="date"
                        value={draft.invoiceDate}
                        onChange={(e) =>
                          setDraft((prev) =>
                            prev ? { ...prev, invoiceDate: e.target.value } : prev,
                          )
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Extracted Invoice Total (₹)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={draft.declaredInvoiceTotal}
                        onChange={(e) =>
                          setDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  declaredInvoiceTotal: parseFloat(e.target.value) || 0,
                                  lowConfidenceHeaderFields: prev.lowConfidenceHeaderFields.filter(
                                    (f) => f !== 'declaredInvoiceTotal',
                                  ),
                                }
                              : prev,
                          )
                        }
                        className={`w-full h-9 px-2.5 rounded-lg border font-mono text-xs text-slate-900 ${
                          draft.lowConfidenceHeaderFields.includes('declaredInvoiceTotal')
                            ? 'border-amber-400 bg-amber-50'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Quick Inline Add New Vendor */}
                  {showAddVendorInline && (
                    <div className="p-3 rounded-lg bg-white border border-blue-200 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Vendor Name *
                        </label>
                        <input
                          type="text"
                          value={newVendorName}
                          onChange={(e) => setNewVendorName(e.target.value)}
                          placeholder="Supplier name"
                          className="w-full h-8 px-2 rounded border border-slate-300 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Mobile (optional)
                        </label>
                        <input
                          type="text"
                          value={newVendorPhone}
                          onChange={(e) => setNewVendorPhone(e.target.value)}
                          placeholder="98XXXXXXXX"
                          className="w-full h-8 px-2 rounded border border-slate-300 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          GSTIN (optional)
                        </label>
                        <input
                          type="text"
                          value={newVendorGstin}
                          onChange={(e) => setNewVendorGstin(e.target.value)}
                          placeholder="33XXXXX..."
                          className="w-full h-8 px-2 rounded border border-slate-300 font-mono text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleCreateVendorInline}
                        className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Save Vendor</span>
                      </button>
                    </div>
                  )}
                </section>

                {/* Editable Line Items + Product Matching */}
                <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Extracted Line Items &amp; Product Matching
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Supports decimal rates (e.g. ₹100.10)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 text-left">
                          <th className="py-2 px-3">Extracted Item Name</th>
                          <th className="py-2 px-2">Product Match</th>
                          <th className="py-2 px-2 text-right">Qty</th>
                          <th className="py-2 px-2">Unit</th>
                          <th className="py-2 px-2 text-right">Purchase ₹</th>
                          <th className="py-2 px-2 text-right">GST %</th>
                          <th className="py-2 px-2 text-right">GST ₹</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {draft.items.map((item) => (
                          <tr
                            key={item.id}
                            className={item.confidence === 'low' ? 'bg-amber-50/40' : ''}
                          >
                            <td className="py-2 px-3 min-w-[180px]">
                              <input
                                type="text"
                                value={item.extractedName}
                                onChange={(e) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    extractedName: e.target.value,
                                    lowConfidenceFields: prev.lowConfidenceFields.filter(
                                      (f) => f !== 'name',
                                    ),
                                  }))
                                }
                                className={`w-full h-8 px-2 rounded border text-xs ${
                                  item.lowConfidenceFields.includes('name')
                                    ? 'border-amber-400 bg-amber-50'
                                    : 'border-slate-300 bg-white'
                                }`}
                              />
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                OCR confidence:{' '}
                                <span
                                  className={
                                    item.confidence === 'low'
                                      ? 'font-bold text-amber-700'
                                      : 'font-semibold text-emerald-700'
                                  }
                                >
                                  {item.confidence}
                                </span>
                              </div>
                            </td>

                            <td className="py-2 px-2 min-w-[200px] space-y-1">
                              <select
                                aria-label={`Match action for ${item.extractedName}`}
                                value={item.matchAction}
                                onChange={(e) => {
                                  const nextAction = e.target.value as OcrMatchAction;
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    matchAction: nextAction,
                                    matchedProductId:
                                      nextAction === 'create_new'
                                        ? undefined
                                        : prev.matchedProductId || products[0]?.id,
                                  }));
                                }}
                                className="w-full h-8 px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold"
                              >
                                <option value="matched">Match Existing Product</option>
                                <option value="map_existing">Map Unknown to Existing</option>
                                <option value="create_new">Create New Product</option>
                              </select>

                              {item.matchAction !== 'create_new' && (
                                <select
                                  aria-label={`Select catalog product for ${item.extractedName}`}
                                  value={item.matchedProductId || ''}
                                  onChange={(e) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      matchedProductId: e.target.value || undefined,
                                    }))
                                  }
                                  className="w-full h-7 px-2 rounded border border-slate-200 bg-slate-50 text-[11px]"
                                >
                                  <option value="">Select catalog item...</option>
                                  {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      #{p.plu} {p.shortName}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>

                            <td className="py-2 px-2">
                              <input
                                type="number"
                                step="1"
                                min="1"
                                value={item.quantity}
                                onChange={(e) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    quantity: Math.max(1, parseFloat(e.target.value) || 1),
                                  }))
                                }
                                className="w-16 h-8 px-2 rounded border border-slate-300 font-mono text-right text-xs"
                              />
                            </td>

                            <td className="py-2 px-2">
                              <input
                                type="text"
                                value={item.unit}
                                onChange={(e) =>
                                  updateItem(item.id, (prev) => ({ ...prev, unit: e.target.value }))
                                }
                                className="w-14 h-8 px-2 rounded border border-slate-300 text-xs"
                              />
                            </td>

                            <td className="py-2 px-2">
                              <input
                                type="number"
                                step="0.01"
                                value={item.purchasePrice}
                                onChange={(e) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    purchasePrice: parseFloat(e.target.value) || 0,
                                    lowConfidenceFields: prev.lowConfidenceFields.filter(
                                      (f) => f !== 'purchasePrice',
                                    ),
                                  }))
                                }
                                className={`w-24 h-8 px-2 rounded border font-mono text-right text-xs ${
                                  item.lowConfidenceFields.includes('purchasePrice')
                                    ? 'border-amber-400 bg-amber-50'
                                    : 'border-slate-300 bg-white'
                                }`}
                              />
                            </td>

                            <td className="py-2 px-2">
                              <input
                                type="number"
                                step="1"
                                value={item.gstRate}
                                onChange={(e) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    gstRate: parseFloat(e.target.value) || 0,
                                  }))
                                }
                                className="w-14 h-8 px-2 rounded border border-slate-300 font-mono text-right text-xs"
                              />
                            </td>

                            <td className="py-2 px-2 text-right">
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={item.gstAmount}
                                  onChange={(e) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      gstAmount: parseFloat(e.target.value) || 0,
                                    }))
                                  }
                                  className="w-20 h-8 px-2 rounded border border-slate-300 font-mono text-right text-xs"
                                />
                                <button
                                  type="button"
                                  title="Auto-calculate GST from rate"
                                  onClick={() => handleRecalculateItemGst(item.id)}
                                  className="h-8 px-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                                >
                                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            </td>

                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                              {formatCurrency(item.lineTotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Calculated Summary */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="text-slate-600">
                    Confirming posts a <strong className="text-slate-900">Confirmed Purchase</strong>{' '}
                    movement to Stock History and adds a Purchase Bill strictly to the{' '}
                    <strong className="text-slate-900">Vendor Ledger</strong>.
                  </div>
                  <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500">Subtotal: </span>
                      <span className="font-semibold text-slate-900">
                        {formatCurrency(totals.subtotal)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">GST: </span>
                      <span className="font-semibold text-slate-900">
                        {formatCurrency(totals.enteredGstTotal)}
                      </span>
                    </div>
                    <div className="text-sm font-extrabold text-blue-800">
                      Total: {formatCurrency(totals.calculatedGrandTotal)}
                    </div>
                  </div>
                </div>
              </div>
            )
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {step === 'verify' ? (
            <button
              type="button"
              onClick={() => {
                setStep('input');
                setDraft(null);
              }}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Choose Different Invoice
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
          )}

          {step === 'verify' && draft && (
            <button
              type="button"
              data-testid="ocr-confirm-purchase-btn"
              disabled={hasBlockingError}
              onClick={() => {
                onConfirmPurchase(draft);
                onClose();
              }}
              className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Confirm &amp; Update Stock + Vendor Ledger</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
