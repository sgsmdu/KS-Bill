import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { OcrProviderType, PricingCalcMode } from '../../types/adminSettings';
import { VendorRecord } from '../../types/directory';
import {
  ManagedProduct,
  OcrInvoiceDraft,
  OcrLineItem,
  OcrMatchAction,
  OfflineOcrQueueItem,
  PurchaseBill,
} from '../../types/inventory';
import { formatCurrency } from '../../utils/billing';
import { calculateOcrTotals, roundMoney } from '../../utils/inventoryLogic';
import { generateUuid } from '../../utils/money';
import {
  ApiQuotaOrAuthError,
  OcrImagePage,
  OcrQuotaSummary,
  convertOcrDraftToPurchaseBillInput,
  createOcrProvider,
  preprocessOcrFile,
  validateOcrExtraction,
} from '../../utils/ocrProviders';
import {
  AuthUserSummary,
  signInWithGoogle,
  signOutFirebaseUser,
  subscribeAuthUser,
} from '../../lib/firebaseClient';
import {
  PurchaseBillDraftInput,
  calcPricingFromPercent,
  calcPricingFromSalePrice,
} from '../../utils/purchaseBillLogic';

interface PurchaseInvoiceOcrModalProps {
  isOpen: boolean;
  businessId: string;
  defaultProvider: OcrProviderType;
  pricingMode: PricingCalcMode;
  products: ManagedProduct[];
  vendors: VendorRecord[];
  existingBills: PurchaseBill[];
  offlineQueue: OfflineOcrQueueItem[];
  onQuickAddVendor: (vendor: {
    name: string;
    phone: string;
    gstin: string;
    address: string;
  }) => VendorRecord;
  onSaveToOfflineQueue: (item: OfflineOcrQueueItem) => void;
  onRemoveFromOfflineQueue: (queueId: string) => void;
  onHandoffToPurchaseBill: (input: PurchaseBillDraftInput) => void;
  onSaveOcrAsDraft: (input: PurchaseBillDraftInput) => void;
  onClose: () => void;
}

export const PurchaseInvoiceOcrModal: React.FC<PurchaseInvoiceOcrModalProps> = ({
  isOpen,
  businessId,
  defaultProvider,
  pricingMode,
  products,
  vendors,
  existingBills,
  offlineQueue,
  onQuickAddVendor,
  onSaveToOfflineQueue,
  onRemoveFromOfflineQueue,
  onHandoffToPurchaseBill,
  onSaveOcrAsDraft,
  onClose,
}) => {
  const [step, setStep] = useState<'input' | 'processing' | 'verify'>('input');
  const [selectedProvider, setSelectedProvider] = useState<OcrProviderType>(defaultProvider);
  const [pages, setPages] = useState<OcrImagePage[]>([]);
  const [sourceMethod, setSourceMethod] = useState<'camera' | 'upload'>('upload');
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);

  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [quotaInfo, setQuotaInfo] = useState<OcrQuotaSummary | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserSummary | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [preparingFiles, setPreparingFiles] = useState(false);

  const [draft, setDraft] = useState<OcrInvoiceDraft | null>(null);
  const [vendorSearch, setVendorSearch] = useState('');
  const [showAddVendorInline, setShowAddVendorInline] = useState(false);
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorPhone, setNewVendorPhone] = useState('');
  const [newVendorGstin, setNewVendorGstin] = useState('');
  const [newVendorAddress, setNewVendorAddress] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;

  useEffect(() => {
    setSelectedProvider(defaultProvider);
  }, [defaultProvider]);

  useEffect(() => {
    return subscribeAuthUser((u) => setAuthUser(u));
  }, []);

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
    }
  }, [isOpen]);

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
    () => (draft ? validateOcrExtraction(draft, existingBills) : []),
    [draft, existingBills],
  );

  const totals = useMemo(() => (draft ? calculateOcrTotals(draft) : null), [draft]);

  if (!isOpen) return null;

  const hasBlockingError = warnings.some((w) => w.severity === 'error');
  const pricingLabel = pricingMode === 'margin' ? 'Margin %' : 'Markup %';

  const handleFilesSelected = async (
    fileList: FileList | null,
    method: 'camera' | 'upload',
  ) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setPreparingFiles(true);
    setSourceMethod(method);
    try {
      const incoming = Array.from(fileList).slice(0, Math.max(1, 10 - pages.length));
      const processed: OcrImagePage[] = [];
      for (const file of incoming) {
        const page = await preprocessOcrFile(file);
        processed.push(page);
      }
      setPages((prev) => [...prev, ...processed].slice(0, 10));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not prepare the selected invoice file(s). Please try another image or PDF.',
      );
    } finally {
      setPreparingFiles(false);
    }
  };

  const handleRemovePage = (pageId: string) => {
    setPages((prev) => prev.filter((p) => p.id !== pageId));
  };

  const handleQueueForLater = () => {
    if (pages.length === 0) return;
    const item: OfflineOcrQueueItem = {
      id: generateUuid(),
      businessId,
      createdAt: new Date().toISOString(),
      sourceMethod,
      sourceLabel:
        pages.length > 1
          ? `${pages[0].name} (+${pages.length - 1} pages)`
          : pages[0].name,
      provider: selectedProvider,
      status: 'Queued',
      pages: pages.map((p) => ({
        name: p.name,
        mimeType: p.mimeType,
        dataUrl: p.dataUrl,
      })),
    };
    onSaveToOfflineQueue(item);
    setPages([]);
    setErrorMsg(null);
  };

  const runOcrExtraction = async (
    targetPages: OcrImagePage[],
    providerOverride?: OcrProviderType,
    methodOverride?: 'camera' | 'upload',
    queueId?: string | null,
  ) => {
    if (targetPages.length === 0) {
      setErrorMsg('Upload or capture at least one invoice page first.');
      return;
    }

    const activeProviderType = providerOverride ?? selectedProvider;
    if (activeProviderType === 'gemini' && isOfflineNow) {
      setErrorMsg(
        'You are currently offline. Switch to "Basic (offline)" OCR for image photos, or click "Save to Offline Queue" to scan with Gemini AI once internet returns.',
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setErrorStatus(null);
    setProgressPct(6);
    setProgressStage('Starting OCR extraction...');
    setStep('processing');
    setActiveQueueId(queueId ?? null);

    try {
      const provider = createOcrProvider(activeProviderType);
      const extracted = await provider.extract(targetPages, {
        signal: controller.signal,
        businessId,
        existingProducts: products,
        method: methodOverride ?? sourceMethod,
        onQuotaInfo: (info) => setQuotaInfo(info),
        onProgress: (pct, stage) => {
          setProgressPct(pct);
          setProgressStage(stage);
        },
      });

      // Auto-link vendor by GSTIN or name match if found in existing vendors
      const matchedVendor = vendors.find(
        (v) =>
          (extracted.vendorGstin &&
            v.gstin &&
            v.gstin.trim().toLowerCase() === extracted.vendorGstin.trim().toLowerCase()) ||
          (extracted.vendorName &&
            v.name.trim().toLowerCase() === extracted.vendorName.trim().toLowerCase()),
      );

      const hydratedDraft: OcrInvoiceDraft = matchedVendor
        ? {
            ...extracted,
            vendorId: matchedVendor.id,
            vendorName: matchedVendor.name,
            vendorGstin: matchedVendor.gstin || extracted.vendorGstin,
          }
        : extracted;

      setDraft(hydratedDraft);
      setVendorSearch(hydratedDraft.vendorName);
      setStep('verify');

      if (queueId) {
        onRemoveFromOfflineQueue(queueId);
        setActiveQueueId(null);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStep('input');
        setErrorMsg('OCR extraction cancelled.');
        setErrorStatus(null);
        return;
      }
      setStep('input');
      if (err instanceof ApiQuotaOrAuthError) {
        setErrorStatus(err.status);
        setErrorMsg(err.message);
      } else {
        setErrorStatus(null);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'OCR extraction failed. Check your connection and retry, or switch to Basic (offline).',
        );
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setErrorMsg(null);
    setErrorStatus(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google Sign-In did not complete. Please retry.',
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleProcessQueuedItem = (queued: OfflineOcrQueueItem) => {
    const restoredPages: OcrImagePage[] = queued.pages.map((p) => {
      const base64Data = p.dataUrl.split(',')[1] || '';
      return {
        id: generateUuid(),
        name: p.name,
        mimeType: p.mimeType,
        base64Data,
        dataUrl: p.dataUrl,
        sizeBytes: Math.round((base64Data.length * 3) / 4),
      };
    });
    setPages(restoredPages);
    void runOcrExtraction(restoredPages, queued.provider, 'upload', queued.id);
  };

  const handleCancelProcessing = () => {
    abortRef.current?.abort();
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

  const handleAddEmptyVerifyRow = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      const newRow: OcrLineItem = {
        id: generateUuid(),
        extractedName: '',
        barcode: '',
        hsnCode: '',
        quantity: 1,
        unit: 'Nos',
        purchasePrice: 0,
        discountType: 'amount',
        discountValue: 0,
        gstRate: 18,
        gstAmount: 0,
        lineTotal: 0,
        matchAction: 'create_new',
        confidence: 'medium',
        lowConfidenceFields: [],
        setPricingNow: false,
        pendingSalePrice: true,
        pendingRack: true,
        pendingStockPutAway: true,
      };
      return { ...prev, items: [...prev.items, newRow] };
    });
  };

  const handleDeleteVerifyRow = (itemId: string) => {
    setDraft((prev) =>
      prev ? { ...prev, items: prev.items.filter((i) => i.id !== itemId) } : prev,
    );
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
    const created = onQuickAddVendor({
      name: newVendorName.trim(),
      phone: newVendorPhone.trim(),
      gstin: newVendorGstin.trim().toUpperCase(),
      address: newVendorAddress.trim(),
    });
    handleSelectVendor(created);
    setShowAddVendorInline(false);
    setNewVendorName('');
    setNewVendorPhone('');
    setNewVendorGstin('');
    setNewVendorAddress('');
  };

  const buildDraftHandoff = (): PurchaseBillDraftInput | null => {
    if (!draft) return null;
    let vendorId = draft.vendorId || '';
    let vendorName = draft.vendorName.trim();
    let vendorPhone = draft.vendorPhone || '';
    let vendorGstin = draft.vendorGstin || '';

    const matchedVendor = vendorId
      ? vendors.find((v) => v.id === vendorId)
      : vendors.find(
          (v) => v.name.trim().toLowerCase() === vendorName.toLowerCase(),
        );

    if (matchedVendor) {
      vendorId = matchedVendor.id;
      vendorName = matchedVendor.name;
      vendorPhone = matchedVendor.phone;
      vendorGstin = matchedVendor.gstin || vendorGstin;
    } else if (vendorName) {
      const created = onQuickAddVendor({
        name: vendorName,
        phone: vendorPhone,
        gstin: vendorGstin,
        address: '',
      });
      vendorId = created.id;
      vendorName = created.name;
      vendorPhone = created.phone;
      vendorGstin = created.gstin || '';
    }

    return convertOcrDraftToPurchaseBillInput({
      draft,
      businessId,
      pricingMode,
      products,
      vendorId,
      vendorName,
      vendorPhone,
      vendorGstin,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-ocr-title"
      data-testid="purchase-ocr-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-5xl max-h-[94vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 id="purchase-ocr-title" className="text-sm sm:text-base font-bold text-slate-900">
              Purchase Invoice OCR / கொள்முதல் ரசீது ஸ்கேன்
            </h2>
            <p className="text-[11px] text-slate-500">
              {step === 'input'
                ? 'Upload multi-page photos or PDFs. Stock & Vendor Ledger NEVER change until you review and confirm the Purchase Bill.'
                : step === 'processing'
                  ? 'Extracting vendor header, line items, HSN, GST & totals...'
                  : `Verifying ${draft?.sourceLabel} (${draft?.provider === 'tesseract' ? 'Basic Offline OCR' : 'Gemini AI OCR'}).`}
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
        <div className="p-3.5 sm:p-5 overflow-y-auto ks-scroll-y flex-1 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              data-testid="ocr-error-banner"
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-start justify-between gap-2 ${
                errorStatus === 429
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    errorStatus === 429 ? 'text-amber-600' : 'text-red-600'
                  }`}
                  aria-hidden="true"
                />
                <div>
                  {errorStatus === 429 && (
                    <span className="font-bold mr-1">Quota / Rate Limit (429):</span>
                  )}
                  <span>{errorMsg}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {errorStatus === 401 && (
                  <button
                    type="button"
                    data-testid="ocr-signin-inline-btn"
                    disabled={authBusy}
                    onClick={() => void handleGoogleSignIn()}
                    className="h-7 px-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    {authBusy ? 'Signing in...' : 'Sign in with Google'}
                  </button>
                )}
                {errorStatus === 429 && selectedProvider === 'gemini' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProvider('tesseract');
                      setErrorMsg(null);
                      setErrorStatus(null);
                    }}
                    className="h-7 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Switch to Offline OCR
                  </button>
                )}
                {pages.length > 0 && step === 'input' && (
                  <button
                    type="button"
                    data-testid="ocr-retry-btn"
                    onClick={() => void runOcrExtraction(pages)}
                    className="h-7 px-2.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STEP 1: INPUT */}
          {step === 'input' && (
            <>
              {/* Provider Selector Bar */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-bold text-slate-900">
                    OCR Engine / OCR இயந்திரம்
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Default follows Admin Settings. Switch here anytime for this bill.
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="ocr-provider-gemini"
                    onClick={() => setSelectedProvider('gemini')}
                    className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                      selectedProvider === 'gemini'
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Gemini AI OCR
                  </button>
                  <button
                    type="button"
                    data-testid="ocr-provider-tesseract"
                    onClick={() => setSelectedProvider('tesseract')}
                    className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                      selectedProvider === 'tesseract'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Basic (offline)
                  </button>
                </div>
              </div>

              {/* Firebase Auth & Daily Quota Strip for Gemini AI OCR */}
              {selectedProvider === 'gemini' && (
                <div
                  data-testid="ocr-auth-strip"
                  className="rounded-xl border border-blue-200 bg-blue-50/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    {authUser ? (
                      <div className="text-slate-800">
                        <span className="font-bold text-emerald-800">Authenticated:</span>{' '}
                        <span className="font-mono">{authUser.email || authUser.displayName || authUser.uid}</span>
                        {quotaInfo && (
                          <span className="ml-2 font-mono text-[11px] text-blue-800">
                            · Daily OCR quota: {quotaInfo.remainingPages}/{quotaInfo.dailyLimit} pages left
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-slate-800">
                        <span className="font-bold text-blue-900">Sign-In Required for Cloud AI OCR:</span>{' '}
                        Verified Firebase Auth protects API quotas. Offline OCR needs no sign-in.
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {authUser ? (
                      <button
                        type="button"
                        onClick={() => void signOutFirebaseUser()}
                        className="h-7 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        Sign Out
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="ocr-google-signin-btn"
                        disabled={authBusy}
                        onClick={() => void handleGoogleSignIn()}
                        className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                      >
                        {authBusy ? 'Signing in...' : 'Sign in with Google'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isOfflineNow && selectedProvider === 'gemini' && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex items-center gap-2">
                  <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                  <span>
                    Device is offline. You can save invoice photos to the{' '}
                    <strong>Offline Queue</strong> below or switch to{' '}
                    <strong>Basic (offline)</strong> OCR right now.
                  </span>
                </div>
              )}

              {/* Upload / Camera Capture Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                      <Camera className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">
                      1. Capture Invoice Photo / கேமரா படம்
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Snap one or multiple pages using your rear camera. Images are auto-rotated,
                      resized, and compressed on-device before extraction.
                    </p>
                  </div>
                  <label
                    data-testid="ocr-camera-input-label"
                    className="h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    <span>Capture Camera Photo</span>
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => {
                        void handleFilesSelected(e.target.files, 'camera');
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                      <FileUp className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">
                      2. Upload PDF or Multi-Page Images / கோப்பு பதிவேற்றம்
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Select supplier PDF, JPG, PNG, or WebP files (up to 10 pages per invoice).
                      Extracts vendor GSTIN, bill no, HSN, rates, discounts &amp; GST.
                    </p>
                  </div>
                  <label
                    data-testid="ocr-upload-file-label"
                    className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileUp className="w-4 h-4" aria-hidden="true" />
                    <span>Select PDF / Photos</span>
                    <input
                      ref={fileInputRef}
                      data-testid="ocr-file-input"
                      type="file"
                      multiple
                      accept=".pdf,image/*"
                      onChange={(e) => {
                        void handleFilesSelected(e.target.files, 'upload');
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {/* Staged Multi-Page Preview */}
              {preparingFiles && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Auto-rotating &amp; compressing selected invoice pages...</span>
                </div>
              )}

              {pages.length > 0 && (
                <div
                  data-testid="ocr-staged-pages"
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900">
                      Selected Pages ({pages.length} / 10)
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="ocr-save-offline-queue-btn"
                        onClick={handleQueueForLater}
                        className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                        <span>Save to Offline Queue</span>
                      </button>
                      <button
                        type="button"
                        data-testid="ocr-run-extract-btn"
                        onClick={() => void runOcrExtraction(pages)}
                        className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          Extract with {selectedProvider === 'tesseract' ? 'Basic (offline)' : 'Gemini AI'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {pages.map((page, idx) => (
                      <div
                        key={page.id}
                        className="rounded-lg border border-slate-200 bg-white p-2 flex flex-col gap-1.5 relative"
                      >
                        <button
                          type="button"
                          onClick={() => handleRemovePage(page.id)}
                          aria-label={`Remove page ${page.name}`}
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-white/90 border border-slate-200 hover:bg-red-50 hover:text-red-700 flex items-center justify-center text-slate-500 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                        {page.mimeType.startsWith('image/') ? (
                          <img
                            src={page.dataUrl}
                            alt={`Invoice page ${idx + 1}`}
                            className="w-full h-24 object-cover rounded border border-slate-100 bg-slate-50"
                          />
                        ) : (
                          <div className="w-full h-24 rounded border border-slate-100 bg-slate-50 flex flex-col items-center justify-center text-slate-500 gap-1">
                            <FileText className="w-6 h-6 text-blue-700" aria-hidden="true" />
                            <span className="text-[10px] font-bold">PDF Document</span>
                          </div>
                        )}
                        <div className="text-[11px] font-semibold text-slate-800 truncate">
                          P{idx + 1}: {page.name}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {Math.max(1, Math.round(page.sizeBytes / 1024))} KB
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Offline OCR Queue List */}
              {offlineQueue.length > 0 && (
                <div
                  data-testid="ocr-offline-queue-section"
                  className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-amber-700" aria-hidden="true" />
                      <span>
                        Offline OCR Queue / வரிசையில் உள்ள ரசீதுகள் ({offlineQueue.length})
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {offlineQueue.map((q) => (
                      <div
                        key={q.id}
                        className="rounded-lg border border-amber-200 bg-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            {q.sourceLabel}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {q.pages.length} page(s) · Saved{' '}
                            {new Date(q.createdAt).toLocaleString([], {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`process-queued-ocr-${q.id}`}
                            onClick={() => handleProcessQueuedItem(q)}
                            className="h-8 px-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Process Now
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveFromOfflineQueue(q.id)}
                            aria-label={`Remove queued invoice ${q.sourceLabel}`}
                            className="h-8 px-2 rounded-lg border border-slate-200 hover:bg-red-50 hover:text-red-700 text-slate-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* STEP 2: PROCESSING PROGRESS + CANCEL */}
          {step === 'processing' && (
            <div
              data-testid="ocr-processing-state"
              className="py-10 px-4 flex flex-col items-center justify-center text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-md">
                <h3 className="text-sm font-bold text-slate-900">
                  Extracting Purchase Invoice ({progressPct}%)
                </h3>
                <p className="text-xs text-slate-600">{progressStage}</p>
              </div>
              <div className="w-full max-w-md h-2.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-700 transition-all duration-300"
                  style={{ width: `${Math.max(5, Math.min(100, progressPct))}%` }}
                />
              </div>
              <button
                type="button"
                data-testid="ocr-cancel-extract-btn"
                onClick={handleCancelProcessing}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel Extraction
              </button>
            </div>
          )}

          {/* STEP 3: VERIFY SCREEN */}
          {step === 'verify' && draft && totals && (
            <div data-testid="ocr-verification-screen" className="space-y-4">
              {/* Warnings Banner */}
              {warnings.length > 0 && (
                <div
                  data-testid="ocr-warnings-panel"
                  className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-amber-700" aria-hidden="true" />
                    <span>
                      Verify Before Continuing ({warnings.length} alert
                      {warnings.length === 1 ? '' : 's'})
                    </span>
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

              {/* Vendor & Invoice Header */}
              <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Vendor &amp; Bill Header / விற்பனையாளர் &amp; பில் விவரம்
                  </h3>
                  <button
                    type="button"
                    data-testid="ocr-add-new-vendor-toggle"
                    onClick={() => setShowAddVendorInline((s) => !s)}
                    className="text-xs font-semibold text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Quick Add Vendor</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Vendor Name (Search or Type)
                      {draft.lowConfidenceHeaderFields.includes('vendorName') && (
                        <span className="ml-1 text-amber-700">(Low confidence)</span>
                      )}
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
                            prev
                              ? {
                                  ...prev,
                                  vendorId: undefined,
                                  vendorName: e.target.value,
                                  lowConfidenceHeaderFields: prev.lowConfidenceHeaderFields.filter(
                                    (f) => f !== 'vendorName',
                                  ),
                                }
                              : prev,
                          );
                        }}
                        placeholder="Search vendor by name or phone..."
                        className={`w-full h-9 pl-8 pr-2.5 rounded-lg border text-xs text-slate-900 ${
                          draft.lowConfidenceHeaderFields.includes('vendorName')
                            ? 'border-amber-400 bg-amber-50'
                            : 'border-slate-300 bg-white'
                        }`}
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
                      className={`w-full h-9 px-2.5 rounded-lg border font-mono text-xs text-slate-900 ${
                        draft.lowConfidenceHeaderFields.includes('vendorGstin')
                          ? 'border-amber-400 bg-amber-50'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Vendor Bill Number *
                      {draft.lowConfidenceHeaderFields.includes('invoiceNumber') && (
                        <span className="ml-1 text-amber-700">(Verify)</span>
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
                      Bill Date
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
                      Other Charges (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={draft.otherCharges ?? 0}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev
                            ? { ...prev, otherCharges: parseFloat(e.target.value) || 0 }
                            : prev,
                        )
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Printed Bill Total (₹)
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

                {showAddVendorInline && (
                  <div className="p-3 rounded-lg bg-white border border-blue-200 grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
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
                        Phone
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
                        GSTIN
                      </label>
                      <input
                        type="text"
                        value={newVendorGstin}
                        onChange={(e) => setNewVendorGstin(e.target.value)}
                        placeholder="33XXXXX..."
                        className="w-full h-8 px-2 rounded border border-slate-300 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Address
                      </label>
                      <input
                        type="text"
                        value={newVendorAddress}
                        onChange={(e) => setNewVendorAddress(e.target.value)}
                        placeholder="City / Street"
                        className="w-full h-8 px-2 rounded border border-slate-300 text-xs"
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

              {/* Editable Line Items + Matching + Set Pricing Now vs Later */}
              <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Extracted Items ({draft.items.length}) — Match Existing or Create New
                  </span>
                  <button
                    type="button"
                    onClick={handleAddEmptyVerifyRow}
                    className="h-7 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>Add Row</span>
                  </button>
                </div>

                <div className="divide-y divide-slate-200">
                  {draft.items.map((item) => {
                    const priceCalc =
                      item.setPricingNow && typeof item.salePrice === 'number' && item.salePrice > 0
                        ? calcPricingFromSalePrice(item.purchasePrice, item.salePrice, pricingMode)
                        : null;

                    return (
                      <div
                        key={item.id}
                        className={`p-3 space-y-2.5 text-xs ${
                          item.confidence === 'low' ? 'bg-amber-50/40' : 'bg-white'
                        }`}
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                          <div className="sm:col-span-4 space-y-1">
                            <label className="block text-[10px] font-semibold text-slate-500">
                              Extracted Item Name · Confidence:{' '}
                              <span
                                className={
                                  item.confidence === 'low'
                                    ? 'text-amber-700 font-bold'
                                    : 'text-emerald-700 font-semibold'
                                }
                              >
                                {item.confidence}
                              </span>
                            </label>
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
                              placeholder="Product name"
                              className={`w-full h-8 px-2 rounded border text-xs ${
                                item.lowConfidenceFields.includes('name')
                                  ? 'border-amber-400 bg-amber-50'
                                  : 'border-slate-300 bg-white'
                              }`}
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                value={item.barcode || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    barcode: e.target.value,
                                  }))
                                }
                                placeholder="Barcode (if printed)"
                                className="h-7 px-2 rounded border border-slate-200 font-mono text-[11px]"
                              />
                              <input
                                type="text"
                                value={item.hsnCode || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    hsnCode: e.target.value,
                                  }))
                                }
                                placeholder="HSN"
                                className="h-7 px-2 rounded border border-slate-200 font-mono text-[11px]"
                              />
                            </div>
                          </div>

                          <div className="sm:col-span-3 space-y-1">
                            <label className="block text-[10px] font-semibold text-slate-500">
                              Catalog Match
                            </label>
                            <select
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
                              <option value="map_existing">Map to Existing Product</option>
                              <option value="create_new">Create New (No Fake Barcode)</option>
                            </select>
                            {item.matchAction !== 'create_new' && (
                              <select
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
                                    #{p.plu} {p.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          <div className="sm:col-span-4 grid grid-cols-4 gap-1.5">
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500">
                                Qty
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={item.quantity}
                                onChange={(e) =>
                                  updateItem(item.id, (prev) => ({
                                    ...prev,
                                    quantity: Math.max(0.01, parseFloat(e.target.value) || 1),
                                    lowConfidenceFields: prev.lowConfidenceFields.filter(
                                      (f) => f !== 'qty',
                                    ),
                                  }))
                                }
                                className={`w-full h-8 px-1.5 rounded border font-mono text-right text-xs ${
                                  item.lowConfidenceFields.includes('qty')
                                    ? 'border-amber-400 bg-amber-50'
                                    : 'border-slate-300 bg-white'
                                }`}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500">
                                Rate ₹
                              </label>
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
                                className={`w-full h-8 px-1.5 rounded border font-mono text-right text-xs ${
                                  item.lowConfidenceFields.includes('purchasePrice')
                                    ? 'border-amber-400 bg-amber-50'
                                    : 'border-slate-300 bg-white'
                                }`}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500">
                                GST %
                              </label>
                              <div className="flex items-center gap-0.5">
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
                                  className="w-full h-8 px-1.5 rounded border border-slate-300 font-mono text-right text-xs"
                                />
                                <button
                                  type="button"
                                  title="Recalculate GST"
                                  onClick={() => handleRecalculateItemGst(item.id)}
                                  className="h-8 px-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer shrink-0"
                                >
                                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500">
                                Line Total
                              </label>
                              <div className="h-8 px-1.5 rounded bg-slate-50 border border-slate-200 font-mono font-bold text-slate-900 flex items-center justify-end text-[11px]">
                                {formatCurrency(item.lineTotal)}
                              </div>
                            </div>
                          </div>

                          <div className="sm:col-span-1 flex justify-end pt-4">
                            <button
                              type="button"
                              onClick={() => handleDeleteVerifyRow(item.id)}
                              aria-label={`Remove ${item.extractedName || 'row'}`}
                              className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-red-50 hover:text-red-700 flex items-center justify-center text-slate-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {/* Pricing: Set Now vs Set Later (Pending Items) */}
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(item.setPricingNow)}
                              onChange={(e) =>
                                updateItem(item.id, (prev) => ({
                                  ...prev,
                                  setPricingNow: e.target.checked,
                                  pendingSalePrice: !e.target.checked,
                                }))
                              }
                            />
                            <span>Set selling price now</span>
                          </label>

                          {item.setPricingNow ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="number"
                                step="0.01"
                                placeholder="Sale Price ₹"
                                value={item.salePrice ?? ''}
                                onChange={(e) => {
                                  const sp = parseFloat(e.target.value);
                                  updateItem(item.id, (prev) => {
                                    if (!Number.isFinite(sp) || sp <= 0) {
                                      return { ...prev, salePrice: undefined, pendingSalePrice: true };
                                    }
                                    const calc = calcPricingFromSalePrice(
                                      prev.purchasePrice,
                                      sp,
                                      pricingMode,
                                    );
                                    return {
                                      ...prev,
                                      salePrice: calc.salePrice,
                                      pricingPercent: calc.percent,
                                      pendingSalePrice: false,
                                    };
                                  });
                                }}
                                className="w-24 h-7 px-2 rounded border border-slate-300 font-mono text-[11px]"
                              />
                              <input
                                type="number"
                                step="0.1"
                                placeholder={pricingLabel}
                                value={item.pricingPercent ?? ''}
                                onChange={(e) => {
                                  const pct = parseFloat(e.target.value);
                                  updateItem(item.id, (prev) => {
                                    if (!Number.isFinite(pct)) {
                                      return { ...prev, pricingPercent: undefined };
                                    }
                                    const calc = calcPricingFromPercent(
                                      prev.purchasePrice,
                                      pct,
                                      pricingMode,
                                    );
                                    return {
                                      ...prev,
                                      salePrice: calc.salePrice,
                                      pricingPercent: calc.percent,
                                      pendingSalePrice: false,
                                    };
                                  });
                                }}
                                className="w-24 h-7 px-2 rounded border border-slate-300 font-mono text-[11px]"
                              />
                              {priceCalc && (
                                <span className="text-[11px] font-mono text-emerald-700 font-semibold">
                                  Profit {formatCurrency(priceCalc.profitPerUnit)}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded font-medium">
                              Set later → Pending Items (Sale price &amp; rack stay pending; blocked
                              from billing until set)
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Summary Strip */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="text-slate-600">
                  Stock and Vendor Ledger update{' '}
                  <strong className="text-slate-900">only after</strong> you confirm the Purchase
                  Bill.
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
                    Total:{' '}
                    {formatCurrency(
                      roundMoney(totals.calculatedGrandTotal + (draft.otherCharges || 0)),
                    )}
                  </div>
                </div>
              </div>
            </div>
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
              Back / Scan Another
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Close
            </button>
          )}

          {step === 'verify' && draft && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="ocr-save-draft-btn"
                disabled={hasBlockingError}
                onClick={() => {
                  const input = buildDraftHandoff();
                  if (!input) return;
                  onSaveOcrAsDraft(input);
                  onClose();
                }}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-45 text-slate-800 text-xs font-bold cursor-pointer"
              >
                Save Draft Bill
              </button>
              <button
                type="button"
                data-testid="ocr-handoff-purchase-btn"
                disabled={hasBlockingError}
                onClick={() => {
                  const input = buildDraftHandoff();
                  if (!input) return;
                  onHandoffToPurchaseBill(input);
                  onClose();
                }}
                className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>Open in Purchase Bill Entry</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
