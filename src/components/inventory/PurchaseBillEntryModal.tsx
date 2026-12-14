import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Mic,
  Paperclip,
  Plus,
  QrCode,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { PricingCalcMode } from '../../types/adminSettings';
import { VendorLedgerEntry, VendorRecord } from '../../types/directory';
import {
  ManagedProduct,
  PurchaseBill,
  PurchaseBillLine,
  PurchasePaymentMode,
  PurchasePaymentSplit,
} from '../../types/inventory';
import { generateUuid } from '../../utils/money';
import {
  PurchaseBillDraftInput,
  calcPricingFromPercent,
  calcPricingFromProfit,
  calcPricingFromSalePrice,
  calculateVendorPayableBalance,
  computePurchaseBillTotals,
  computePurchasePaymentStatus,
  findDuplicateVendorBill,
  recalculatePurchaseLine,
} from '../../utils/purchaseBillLogic';
import { formatCurrency } from '../../utils/billing';

interface PurchaseBillEntryModalProps {
  isOpen: boolean;
  businessId: string;
  pricingMode: PricingCalcMode;
  products: ManagedProduct[];
  vendors: VendorRecord[];
  vendorLedger: VendorLedgerEntry[];
  existingBills: PurchaseBill[];
  editingBill?: PurchaseBill | null;
  prefillDraft?: Partial<PurchaseBillDraftInput> | null;
  onClose: () => void;
  onQuickAddVendor: (vendor: {
    name: string;
    phone: string;
    gstin: string;
    address: string;
  }) => VendorRecord;
  onOpenBarcodeScanner: (onScanned: (code: string) => void) => void;
  onOpenVoiceAdd?: (onVoiceItems: (items: { product: ManagedProduct; qty: number }[]) => void) => void;
  onSaveDraft: (input: PurchaseBillDraftInput) => void;
  onSaveAndConfirm: (input: PurchaseBillDraftInput, editReason?: string) => void;
}

const PAYMENT_MODES: PurchasePaymentMode[] = [
  'Cash',
  'UPI',
  'Bank transfer',
  'Cheque',
  'Card',
  'Credit',
];

const UNIT_OPTIONS = ['Nos', 'Box', 'Pack', 'Set', 'Kg', 'g', 'Litre', 'ml', 'Mtr'];
const GST_OPTIONS = [0, 5, 12, 18, 28];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(baseIso: string, days: number): string {
  const date = new Date(baseIso || todayIso());
  if (Number.isNaN(date.getTime())) return todayIso();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function createEmptyLine(
  product?: ManagedProduct,
  pricingMode: PricingCalcMode = 'margin',
): PurchaseBillLine {
  const purchaseRate = product ? product.purchasePrice || 0 : 0;
  const existingSale = product && product.price > 0 ? product.price : undefined;
  const calc =
    existingSale !== undefined
      ? calcPricingFromSalePrice(purchaseRate, existingSale, pricingMode)
      : undefined;

  return recalculatePurchaseLine({
    id: generateUuid(),
    productId: product?.id,
    isNewProduct: !product,
    itemName: product?.name || '',
    barcode: product?.barcode || '',
    hsnCode: product?.hsnCode || '',
    qty: 1,
    unit: product?.unitConfig?.purchaseUnit || product?.unit || 'Nos',
    purchaseRate,
    discountType: 'percent',
    discountValue: 0,
    gstRate: product?.taxRate ?? 18,
    taxInclusive: product?.gstMode === 'inclusive',
    taxableAmount: 0,
    gstAmount: 0,
    lineTotal: 0,
    setPricingNow: existingSale !== undefined,
    salePrice: calc?.salePrice,
    pricingPercent: calc?.percent,
    profitPerUnit: calc?.profitPerUnit,
    pendingSalePrice: existingSale === undefined,
    pendingRack: !(product?.rackNumber?.trim()),
    pendingStockPutAway: false,
    rackNumber: product?.rackNumber || '',
    putAwayLocation: product?.putAwayLocation || '',
  });
}

export const PurchaseBillEntryModal: React.FC<PurchaseBillEntryModalProps> = ({
  isOpen,
  businessId,
  pricingMode,
  products,
  vendors,
  vendorLedger,
  existingBills,
  editingBill,
  prefillDraft,
  onClose,
  onQuickAddVendor,
  onOpenBarcodeScanner,
  onOpenVoiceAdd,
  onSaveDraft,
  onSaveAndConfirm,
}) => {
  const initialVendorId = editingBill?.vendorId || prefillDraft?.vendorId || '';
  const initialVendor = vendors.find((v) => v.id === initialVendorId) || null;

  const [vendorId, setVendorId] = useState(initialVendorId);
  const [vendorSearch, setVendorSearch] = useState(
    editingBill?.vendorName || prefillDraft?.vendorName || initialVendor?.name || '',
  );
  const [vendorDropdownOpen, setVendorDropdownOpen] = useState(false);

  const [showQuickVendor, setShowQuickVendor] = useState(false);
  const [qvName, setQvName] = useState('');
  const [qvPhone, setQvPhone] = useState('');
  const [qvGstin, setQvGstin] = useState('');
  const [qvAddress, setQvAddress] = useState('');

  const [billNumber, setBillNumber] = useState(
    editingBill?.billNumber || prefillDraft?.billNumber || '',
  );
  const [billDate, setBillDate] = useState(
    editingBill?.billDate || prefillDraft?.billDate || todayIso(),
  );
  const [entryDate, setEntryDate] = useState(
    editingBill?.entryDate || prefillDraft?.entryDate || todayIso(),
  );
  const [dueDate, setDueDate] = useState(
    editingBill?.dueDate || prefillDraft?.dueDate || addDaysIso(todayIso(), 15),
  );
  const [notes, setNotes] = useState(editingBill?.notes || prefillDraft?.notes || '');
  const [attachmentDataUrl, setAttachmentDataUrl] = useState<string | undefined>(
    editingBill?.attachmentDataUrl || prefillDraft?.attachmentDataUrl,
  );
  const [attachmentName, setAttachmentName] = useState<string | undefined>(
    editingBill?.attachmentName || prefillDraft?.attachmentName,
  );

  const [lines, setLines] = useState<PurchaseBillLine[]>(() => {
    if (editingBill?.lines?.length) return editingBill.lines.map(recalculatePurchaseLine);
    if (prefillDraft?.lines?.length) return prefillDraft.lines.map(recalculatePurchaseLine);
    return [];
  });

  const [itemSearch, setItemSearch] = useState('');
  const [otherCharges, setOtherCharges] = useState<number>(
    editingBill?.otherCharges ?? prefillDraft?.otherCharges ?? 0,
  );
  const [enableRoundOff, setEnableRoundOff] = useState<boolean>(
    prefillDraft?.enableRoundOff ?? true,
  );
  const [payments, setPayments] = useState<PurchasePaymentSplit[]>(() => {
    if (editingBill?.payments?.length) return editingBill.payments;
    if (prefillDraft?.payments?.length) return prefillDraft.payments;
    return [
      {
        id: generateUuid(),
        mode: 'Credit',
        amount: 0,
        referenceNo: '',
        paidAt: todayIso(),
      },
    ];
  });
  const [editReason, setEditReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === vendorId) || null,
    [vendors, vendorId],
  );

  const vendorCurrentBalance = useMemo(() => {
    if (!selectedVendor) return 0;
    return calculateVendorPayableBalance(selectedVendor, vendorLedger);
  }, [selectedVendor, vendorLedger]);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    return vendors
      .filter((v) => v.status === 'active')
      .filter((v) => {
        if (!q) return true;
        return (
          v.name.toLowerCase().includes(q) ||
          v.phone.toLowerCase().includes(q) ||
          (v.gstin || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [vendors, vendorSearch]);

  const matchingProducts = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => p.status === 'active')
      .filter((p) => {
        const aliasHit = (p.aliases || []).some((a) => a.toLowerCase().includes(q));
        return (
          p.name.toLowerCase().includes(q) ||
          p.shortName.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.shortcutCode.toLowerCase().includes(q) ||
          p.plu.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          aliasHit
        );
      })
      .slice(0, 8);
  }, [products, itemSearch]);

  const duplicateBill = useMemo(
    () => findDuplicateVendorBill(existingBills, vendorId, billNumber, editingBill?.id),
    [existingBills, vendorId, billNumber, editingBill?.id],
  );

  const totals = useMemo(
    () => computePurchaseBillTotals(lines, otherCharges, enableRoundOff),
    [lines, otherCharges, enableRoundOff],
  );

  const paymentSummary = useMemo(
    () => computePurchasePaymentStatus(totals.grandTotal, payments, dueDate),
    [totals.grandTotal, payments, dueDate],
  );

  if (!isOpen) return null;

  const isEditingConfirmed = editingBill?.status === 'Confirmed';
  const percentLabel = pricingMode === 'margin' ? 'Margin %' : 'Markup %';

  const handleSelectVendor = (vendor: VendorRecord) => {
    setVendorId(vendor.id);
    setVendorSearch(vendor.name);
    setVendorDropdownOpen(false);
    if (vendor.creditPeriodDays > 0) {
      setDueDate(addDaysIso(billDate, vendor.creditPeriodDays));
    }
    setFormError(null);
  };

  const handleCreateQuickVendor = () => {
    if (!qvName.trim() || !qvPhone.trim()) {
      setFormError('Vendor name and mobile number are required.');
      return;
    }
    const created = onQuickAddVendor({
      name: qvName.trim(),
      phone: qvPhone.trim(),
      gstin: qvGstin.trim().toUpperCase(),
      address: qvAddress.trim(),
    });
    handleSelectVendor(created);
    setShowQuickVendor(false);
    setQvName('');
    setQvPhone('');
    setQvGstin('');
    setQvAddress('');
    setFormError(null);
  };

  const handleAddProductLine = (product: ManagedProduct, qty = 1) => {
    setLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.productId === product.id);
      if (existingIdx >= 0) {
        return prev.map((l, idx) =>
          idx === existingIdx ? recalculatePurchaseLine({ ...l, qty: l.qty + qty }) : l,
        );
      }
      const next = createEmptyLine(product, pricingMode);
      return [recalculatePurchaseLine({ ...next, qty }), ...prev];
    });
    setItemSearch('');
    setFormError(null);
  };

  const handleAddBlankNewProductLine = (prefillName = '', prefillBarcode = '') => {
    const blank = createEmptyLine(undefined, pricingMode);
    blank.itemName = prefillName;
    // Only set barcode if genuinely scanned/entered — never auto-generate
    blank.barcode = prefillBarcode;
    setLines((prev) => [blank, ...prev]);
    setItemSearch('');
    setFormError(null);
  };

  const handleScanBarcodeIntoBill = () => {
    onOpenBarcodeScanner((scannedCode) => {
      const clean = scannedCode.trim();
      if (!clean) return;
      const found = products.find(
        (p) => p.barcode.trim().toLowerCase() === clean.toLowerCase(),
      );
      if (found) {
        handleAddProductLine(found, 1);
      } else {
        handleAddBlankNewProductLine('', clean);
      }
    });
  };

  const handleVoiceIntoBill = () => {
    if (!onOpenVoiceAdd) return;
    onOpenVoiceAdd((voiceItems) => {
      for (const entry of voiceItems) {
        handleAddProductLine(entry.product, entry.qty);
      }
    });
  };

  const updateLine = (lineId: string, updater: (line: PurchaseBillLine) => PurchaseBillLine) => {
    setLines((prev) =>
      prev.map((line) => (line.id === lineId ? recalculatePurchaseLine(updater(line)) : line)),
    );
  };

  const removeLine = (lineId: string) => {
    setLines((prev) => prev.filter((l) => l.id !== lineId));
  };

  const handleAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFormError('Bill attachment must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachmentDataUrl(reader.result);
        setAttachmentName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const addPaymentSplit = () => {
    setPayments((prev) => [
      ...prev,
      {
        id: generateUuid(),
        mode: 'UPI',
        amount: Math.max(0, paymentSummary.balanceDue),
        referenceNo: '',
        paidAt: todayIso(),
      },
    ]);
  };

  const applyQuickPayment = (mode: PurchasePaymentMode) => {
    setPayments([
      {
        id: generateUuid(),
        mode,
        amount: mode === 'Credit' ? 0 : totals.grandTotal,
        referenceNo: '',
        paidAt: todayIso(),
      },
    ]);
  };

  const buildPayload = (): PurchaseBillDraftInput => ({
    id: editingBill?.id || prefillDraft?.id,
    businessId,
    vendorId: selectedVendor?.id || vendorId,
    vendorName: selectedVendor?.name || vendorSearch.trim() || 'Unknown Vendor',
    vendorPhone: selectedVendor?.phone || '',
    vendorGstin: selectedVendor?.gstin || '',
    billNumber: billNumber.trim(),
    billDate,
    entryDate,
    dueDate,
    notes: notes.trim(),
    attachmentDataUrl,
    attachmentName,
    source: editingBill?.source || prefillDraft?.source || 'Manual',
    pricingModeUsed: pricingMode,
    lines,
    otherCharges,
    enableRoundOff,
    payments,
  });

  const validateForSubmit = (isConfirm: boolean): boolean => {
    if (!vendorId) {
      setFormError('Please select a vendor or quick-add a new vendor.');
      return false;
    }
    if (!billNumber.trim()) {
      setFormError('Vendor bill number is required.');
      return false;
    }
    if (lines.length === 0) {
      setFormError('Add at least one item line.');
      return false;
    }
    const invalidLine = lines.find((l) => !l.itemName.trim() || l.qty <= 0 || l.purchaseRate < 0);
    if (invalidLine) {
      setFormError('Every line needs an item name and quantity greater than 0.');
      return false;
    }
    if (isConfirm && duplicateBill) {
      setFormError(
        `Duplicate bill number "${billNumber.trim()}" already exists for ${selectedVendor?.name || 'this vendor'} (${duplicateBill.billDate}). Change the bill number to continue.`,
      );
      return false;
    }
    setFormError(null);
    return true;
  };

  const handleSaveDraftClick = () => {
    if (!validateForSubmit(false)) return;
    onSaveDraft(buildPayload());
  };

  const handleConfirmClick = () => {
    if (!validateForSubmit(true)) return;
    onSaveAndConfirm(buildPayload(), isEditingConfirmed ? editReason.trim() : undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Purchase Bill Entry"
    >
      <div className="flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold sm:text-base">
              {isEditingConfirmed
                ? `Edit Confirmed Bill ${editingBill?.billNumber} · திருத்து`
                : editingBill
                  ? `Edit Draft Bill ${editingBill.billNumber}`
                  : 'New Purchase Bill Entry · கொள்முதல் பில்'}
            </h2>
            <p className="text-[11px] text-slate-300">
              Pricing mode: <strong className="text-amber-300">{percentLabel}</strong> (
              {pricingMode === 'margin' ? '(Sale − Cost) ÷ Sale' : '(Sale − Cost) ÷ Cost'})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="Close purchase bill entry"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-3 sm:p-5">
          {formError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{formError}</span>
            </div>
          )}

          {duplicateBill && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <p className="font-bold">
                  Duplicate Vendor Bill Detected · நகல் பில் எச்சரிக்கை
                </p>
                <p>
                  Vendor already has bill <strong>{duplicateBill.billNumber}</strong> dated{' '}
                  {duplicateBill.billDate} ({formatCurrency(duplicateBill.grandTotal)} ·{' '}
                  {duplicateBill.status}).
                </p>
              </div>
            </div>
          )}

          {/* 1. Vendor + Bill Details Grid */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* Vendor Picker */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 lg:col-span-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Vendor · சப்ளையர் *
                </label>
                <button
                  type="button"
                  onClick={() => setShowQuickVendor((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Quick Add
                </button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={vendorSearch}
                  onFocus={() => setVendorDropdownOpen(true)}
                  onChange={(e) => {
                    setVendorSearch(e.target.value);
                    setVendorDropdownOpen(true);
                    if (selectedVendor && e.target.value !== selectedVendor.name) {
                      setVendorId('');
                    }
                  }}
                  placeholder="Search vendor name or phone..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs font-medium text-slate-900 outline-none focus:border-blue-500"
                />
                {vendorDropdownOpen && filteredVendors.length > 0 && (
                  <div className="absolute left-0 right-0 z-20 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                    {filteredVendors.map((v) => {
                      const bal = calculateVendorPayableBalance(v, vendorLedger);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => handleSelectVendor(v)}
                          className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-blue-50"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{v.name}</p>
                            <p className="truncate text-[11px] text-slate-500">
                              {v.phone} {v.gstin ? `· ${v.gstin}` : ''}
                            </p>
                          </div>
                          <span className="shrink-0 font-bold text-rose-700">
                            Bal {formatCurrency(bal)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {selectedVendor && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px]">
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900">{selectedVendor.name}</span>
                    <span className="ml-1.5 text-slate-500">{selectedVendor.phone}</span>
                    {selectedVendor.gstin && (
                      <span className="ml-1.5 font-mono text-slate-500">
                        GSTIN: {selectedVendor.gstin}
                      </span>
                    )}
                  </div>
                  <div className="font-bold text-rose-700">
                    Current Payable: {formatCurrency(vendorCurrentBalance)}
                  </div>
                </div>
              )}

              {showQuickVendor && (
                <div className="mt-2.5 space-y-2 rounded-xl border border-blue-200 bg-white p-2.5">
                  <p className="text-[11px] font-bold text-blue-800">
                    Quick-Add Vendor · புதிய சப்ளையர்
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={qvName}
                      onChange={(e) => setQvName(e.target.value)}
                      placeholder="Vendor Name *"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                    />
                    <input
                      type="tel"
                      value={qvPhone}
                      onChange={(e) => setQvPhone(e.target.value)}
                      placeholder="Phone Number *"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                    />
                    <input
                      type="text"
                      value={qvGstin}
                      onChange={(e) => setQvGstin(e.target.value)}
                      placeholder="GSTIN (Optional)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs uppercase outline-none focus:border-blue-500"
                    />
                    <input
                      type="text"
                      value={qvAddress}
                      onChange={(e) => setQvAddress(e.target.value)}
                      placeholder="Address (Optional)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowQuickVendor(false)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleCreateQuickVendor}
                      className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-bold text-white hover:bg-blue-700"
                    >
                      Save Vendor
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Bill Details */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 lg:col-span-7">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                Bill Details · பில் விவரங்கள்
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Vendor Bill No *
                  </label>
                  <input
                    type="text"
                    value={billNumber}
                    onChange={(e) => setBillNumber(e.target.value)}
                    placeholder="e.g. SUP-1042"
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-xs font-semibold outline-none ${
                      duplicateBill
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-300 bg-white text-slate-900 focus:border-blue-500'
                    }`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Bill Date
                  </label>
                  <input
                    type="date"
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Entry Date
                  </label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional notes / transport LR / remarks..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleAttachmentChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    {attachmentName ? 'Change Photo' : 'Attach Bill Photo'}
                  </button>
                  {attachmentDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setAttachmentDataUrl(undefined);
                        setAttachmentName(undefined);
                      }}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600"
                      title="Remove attachment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {attachmentName && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800">
                  <Camera className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-medium">Attached: {attachmentName}</span>
                </div>
              )}
            </div>
          </div>

          {/* 2. Add Item Lines Toolbar */}
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Item Lines ({lines.length}) · பொருட்கள்
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleScanBarcodeIntoBill}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  Scan Barcode
                </button>
                {onOpenVoiceAdd && (
                  <button
                    type="button"
                    onClick={handleVoiceIntoBill}
                    className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-100"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    Voice Add
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleAddBlankNewProductLine(itemSearch.trim())}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Product
                </button>
              </div>
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                placeholder="Search existing product by name, shortcut, barcode or SKU..."
                className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-8 pr-3 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
              />
              {itemSearch.trim() && (
                <div className="absolute left-0 right-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                  {matchingProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleAddProductLine(p, 1)}
                      className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-blue-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{p.name}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          Stock: {p.stock} {p.unit} · Buy {formatCurrency(p.purchasePrice)} · Sale{' '}
                          {p.price > 0 ? formatCurrency(p.price) : 'Pending'}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-700">
                        + Add
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleAddBlankNewProductLine(itemSearch.trim())}
                    className="flex w-full items-center gap-2 bg-slate-50 px-3 py-2.5 text-left text-xs font-bold text-slate-800 hover:bg-slate-100"
                  >
                    <Plus className="h-4 w-4 text-blue-600" />
                    Add "{itemSearch.trim()}" as a new product (no auto-generated barcode)
                  </button>
                </div>
              )}
            </div>

            {lines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                Search an existing product, scan a barcode, use voice, or click{' '}
                <strong>+ New Product</strong> to add purchase lines.
              </div>
            ) : (
              <div className="space-y-3">
                {lines.map((line, idx) => (
                  <div
                    key={line.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          #{idx + 1}
                        </span>
                        <input
                          type="text"
                          value={line.itemName}
                          onChange={(e) =>
                            updateLine(line.id, (l) => ({ ...l, itemName: e.target.value }))
                          }
                          placeholder="Item Name *"
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                        />
                        {line.isNewProduct && (
                          <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            New Product
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeLine(line.id)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Remove line"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Core purchase numbers */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-6 lg:grid-cols-8">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          Qty *
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={line.qty}
                          onChange={(e) =>
                            updateLine(line.id, (l) => ({
                              ...l,
                              qty: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold outline-none focus:border-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          Unit
                        </label>
                        <select
                          value={line.unit}
                          onChange={(e) =>
                            updateLine(line.id, (l) => ({ ...l, unit: e.target.value }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-xs outline-none focus:border-blue-500"
                        >
                          {UNIT_OPTIONS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          Purchase Rate ₹
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.purchaseRate}
                          onChange={(e) => {
                            const rate = Math.max(0, Number(e.target.value) || 0);
                            updateLine(line.id, (l) => {
                              if (l.setPricingNow && typeof l.salePrice === 'number') {
                                const calc = calcPricingFromSalePrice(rate, l.salePrice, pricingMode);
                                return {
                                  ...l,
                                  purchaseRate: rate,
                                  pricingPercent: calc.percent,
                                  profitPerUnit: calc.profitPerUnit,
                                };
                              }
                              return { ...l, purchaseRate: rate };
                            });
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold outline-none focus:border-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          Discount
                        </label>
                        <div className="flex">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.discountValue}
                            onChange={(e) =>
                              updateLine(line.id, (l) => ({
                                ...l,
                                discountValue: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                            className="w-full min-w-0 rounded-l-lg border border-slate-300 bg-white px-1.5 py-1 text-xs outline-none focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateLine(line.id, (l) => ({
                                ...l,
                                discountType: l.discountType === 'percent' ? 'amount' : 'percent',
                              }))
                            }
                            className="rounded-r-lg border border-l-0 border-slate-300 bg-slate-100 px-1.5 text-[10px] font-bold text-slate-700"
                            title="Toggle % or ₹ discount"
                          >
                            {line.discountType === 'percent' ? '%' : '₹'}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          GST %
                        </label>
                        <select
                          value={line.gstRate}
                          onChange={(e) =>
                            updateLine(line.id, (l) => ({
                              ...l,
                              gstRate: Number(e.target.value) || 0,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-xs outline-none focus:border-blue-500"
                        >
                          {GST_OPTIONS.map((g) => (
                            <option key={g} value={g}>
                              {g}%
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          Tax Mode
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateLine(line.id, (l) => ({ ...l, taxInclusive: !l.taxInclusive }))
                          }
                          className={`w-full rounded-lg border px-2 py-1 text-[11px] font-bold ${
                            line.taxInclusive
                              ? 'border-blue-300 bg-blue-50 text-blue-700'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          {line.taxInclusive ? 'Inclusive' : 'Exclusive'}
                        </button>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          HSN / Barcode
                        </label>
                        <input
                          type="text"
                          value={line.hsnCode}
                          onChange={(e) =>
                            updateLine(line.id, (l) => ({ ...l, hsnCode: e.target.value }))
                          }
                          placeholder="HSN"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
                        />
                      </div>
                      <div className="flex flex-col justify-end text-right">
                        <span className="text-[10px] text-slate-500">
                          Tax {formatCurrency(line.gstAmount)}
                        </span>
                        <span className="text-sm font-black text-slate-900">
                          {formatCurrency(line.lineTotal)}
                        </span>
                      </div>
                    </div>

                    {/* Optional Sale Pricing (Set Now vs Set Later) & Pending Setup Flags */}
                    <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-slate-200/80 pt-2.5 lg:grid-cols-12">
                      <div className="lg:col-span-7">
                        <div className="mb-1.5 flex flex-wrap items-center gap-3">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-800">
                            <input
                              type="checkbox"
                              checked={line.setPricingNow}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                updateLine(line.id, (l) => {
                                  if (!checked) {
                                    return {
                                      ...l,
                                      setPricingNow: false,
                                      pendingSalePrice: true,
                                    };
                                  }
                                  const seedSale =
                                    l.salePrice && l.salePrice > 0
                                      ? l.salePrice
                                      : l.purchaseRate > 0
                                        ? calcPricingFromPercent(l.purchaseRate, 20, pricingMode)
                                            .salePrice
                                        : 0;
                                  const calc = calcPricingFromSalePrice(
                                    l.purchaseRate,
                                    seedSale,
                                    pricingMode,
                                  );
                                  return {
                                    ...l,
                                    setPricingNow: true,
                                    salePrice: calc.salePrice,
                                    pricingPercent: calc.percent,
                                    profitPerUnit: calc.profitPerUnit,
                                    pendingSalePrice: calc.salePrice <= 0,
                                  };
                                });
                              }}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                            />
                            Set Sale Price Now · விற்பனை விலை அமை
                          </label>
                          {!line.setPricingNow && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              Marked Pending Sale Price (blocked from billing until priced)
                            </span>
                          )}
                        </div>

                        {line.setPricingNow && (
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500">
                                Sale Price ₹
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={line.salePrice ?? ''}
                                onChange={(e) => {
                                  const val = Math.max(0, Number(e.target.value) || 0);
                                  const calc = calcPricingFromSalePrice(
                                    line.purchaseRate,
                                    val,
                                    pricingMode,
                                  );
                                  updateLine(line.id, (l) => ({
                                    ...l,
                                    salePrice: calc.salePrice,
                                    pricingPercent: calc.percent,
                                    profitPerUnit: calc.profitPerUnit,
                                    pendingSalePrice: calc.salePrice <= 0,
                                  }));
                                }}
                                className="w-full rounded-lg border border-emerald-300 bg-white px-2 py-1 text-xs font-bold text-emerald-900 outline-none focus:border-emerald-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500">
                                {percentLabel}
                              </label>
                              <input
                                type="number"
                                step="0.1"
                                value={line.pricingPercent ?? ''}
                                onChange={(e) => {
                                  const val = Number(e.target.value) || 0;
                                  const calc = calcPricingFromPercent(
                                    line.purchaseRate,
                                    val,
                                    pricingMode,
                                  );
                                  updateLine(line.id, (l) => ({
                                    ...l,
                                    salePrice: calc.salePrice,
                                    pricingPercent: calc.percent,
                                    profitPerUnit: calc.profitPerUnit,
                                    pendingSalePrice: calc.salePrice <= 0,
                                  }));
                                }}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500">
                                Profit / Unit ₹
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                value={line.profitPerUnit ?? ''}
                                onChange={(e) => {
                                  const val = Number(e.target.value) || 0;
                                  const calc = calcPricingFromProfit(
                                    line.purchaseRate,
                                    val,
                                    pricingMode,
                                  );
                                  updateLine(line.id, (l) => ({
                                    ...l,
                                    salePrice: calc.salePrice,
                                    pricingPercent: calc.percent,
                                    profitPerUnit: calc.profitPerUnit,
                                    pendingSalePrice: calc.salePrice <= 0,
                                  }));
                                }}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-700 outline-none focus:border-blue-500"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Pending Rack & Put-Away */}
                      <div className="space-y-1.5 lg:col-span-5">
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={line.rackNumber}
                            onChange={(e) => {
                              const rack = e.target.value;
                              updateLine(line.id, (l) => ({
                                ...l,
                                rackNumber: rack,
                                pendingRack: !rack.trim(),
                              }));
                            }}
                            placeholder="Rack (optional)"
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
                          />
                          <input
                            type="text"
                            value={line.putAwayLocation}
                            onChange={(e) =>
                              updateLine(line.id, (l) => ({
                                ...l,
                                putAwayLocation: e.target.value,
                              }))
                            }
                            placeholder="Ward / Bin Location"
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                          <label className="inline-flex cursor-pointer items-center gap-1">
                            <input
                              type="checkbox"
                              checked={line.pendingRack}
                              onChange={(e) =>
                                updateLine(line.id, (l) => ({
                                  ...l,
                                  pendingRack: e.target.checked,
                                }))
                              }
                            />
                            Pending Rack
                          </label>
                          <label className="inline-flex cursor-pointer items-center gap-1">
                            <input
                              type="checkbox"
                              checked={line.pendingStockPutAway}
                              onChange={(e) =>
                                updateLine(line.id, (l) => ({
                                  ...l,
                                  pendingStockPutAway: e.target.checked,
                                }))
                              }
                            />
                            Pending Put-Away
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Payment Details & Bill Totals */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* Payments (Split Supported) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 lg:col-span-7">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Payment Details · கட்டண விவரம்
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applyQuickPayment('Cash')}
                    className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    Full Cash
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPayment('UPI')}
                    className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    Full UPI
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPayment('Credit')}
                    className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100"
                  >
                    Full Credit
                  </button>
                  <button
                    type="button"
                    onClick={addPaymentSplit}
                    className="inline-flex items-center gap-0.5 rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-blue-700"
                  >
                    <Plus className="h-3 w-3" /> Split
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {payments.map((split) => (
                  <div
                    key={split.id}
                    className="grid grid-cols-12 items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-2"
                  >
                    <select
                      value={split.mode}
                      onChange={(e) => {
                        const mode = e.target.value as PurchasePaymentMode;
                        setPayments((prev) =>
                          prev.map((p) =>
                            p.id === split.id
                              ? { ...p, mode, amount: mode === 'Credit' ? 0 : p.amount }
                              : p,
                          ),
                        );
                      }}
                      className="col-span-4 rounded-lg border border-slate-300 px-1.5 py-1 text-xs font-semibold outline-none sm:col-span-3"
                    >
                      {PAYMENT_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={split.mode === 'Credit'}
                      value={split.mode === 'Credit' ? 0 : split.amount}
                      onChange={(e) => {
                        const amount = Math.max(0, Number(e.target.value) || 0);
                        setPayments((prev) =>
                          prev.map((p) => (p.id === split.id ? { ...p, amount } : p)),
                        );
                      }}
                      placeholder="Amount ₹"
                      className="col-span-3 rounded-lg border border-slate-300 px-2 py-1 text-xs font-bold outline-none disabled:bg-slate-100 sm:col-span-3"
                    />
                    <input
                      type="text"
                      value={split.referenceNo}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((p) =>
                            p.id === split.id ? { ...p, referenceNo: e.target.value } : p,
                          ),
                        )
                      }
                      placeholder="UTR / Cheque / Ref No."
                      className="col-span-4 rounded-lg border border-slate-300 px-2 py-1 text-xs outline-none sm:col-span-5"
                    />
                    <button
                      type="button"
                      disabled={payments.length <= 1}
                      onClick={() =>
                        setPayments((prev) => prev.filter((p) => p.id !== split.id))
                      }
                      className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600 disabled:opacity-30"
                      aria-label="Remove payment split"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs">
                <span>
                  Paid Now:{' '}
                  <strong className="text-emerald-700">
                    {formatCurrency(paymentSummary.paidAmount)}
                  </strong>
                </span>
                <span>
                  Balance Payable:{' '}
                  <strong className="text-rose-700">
                    {formatCurrency(paymentSummary.balanceDue)}
                  </strong>
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                    paymentSummary.paymentStatus === 'Paid'
                      ? 'bg-emerald-100 text-emerald-800'
                      : paymentSummary.paymentStatus === 'Overdue'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {paymentSummary.paymentStatus}
                </span>
              </div>
            </div>

            {/* Totals Box */}
            <div className="rounded-xl border border-slate-200 bg-slate-900 p-3.5 text-white lg:col-span-5">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>Taxable Subtotal</span>
                  <span>{formatCurrency(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Line Discounts</span>
                  <span>− {formatCurrency(totals.discountTotal)}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>GST Total</span>
                  <span>{formatCurrency(totals.gstTotal)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-slate-300">
                  <span>Other Charges (Freight/Packing)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={otherCharges}
                    onChange={(e) => setOtherCharges(Math.max(0, Number(e.target.value) || 0))}
                    className="w-24 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-right text-xs font-bold text-white outline-none focus:border-blue-400"
                  />
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={enableRoundOff}
                      onChange={(e) => setEnableRoundOff(e.target.checked)}
                    />
                    Round Off
                  </label>
                  <span>
                    {totals.roundOff >= 0 ? '+' : ''}
                    {totals.roundOff.toFixed(2)}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between border-t border-slate-700 pt-2">
                  <span className="text-sm font-bold">Grand Total</span>
                  <span className="text-xl font-black text-emerald-400">
                    {formatCurrency(totals.grandTotal)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {isEditingConfirmed && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <label className="mb-1 block text-xs font-bold text-amber-900">
                Edit Audit Reason · திருத்தத்திற்கான காரணம்
              </label>
              <input
                type="text"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="e.g. Corrected supplier unit rate / updated freight charges"
                className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-amber-500"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {!isEditingConfirmed && (
              <button
                type="button"
                onClick={handleSaveDraftClick}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                Save Draft · வரைவு
              </button>
            )}
            <button
              type="button"
              onClick={handleConfirmClick}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              {isEditingConfirmed
                ? 'Save Confirmed Edit'
                : 'Save & Confirm (Update Stock + Ledger)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
