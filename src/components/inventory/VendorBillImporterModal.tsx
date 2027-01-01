import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Layers,
  Monitor,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  Split,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PricingCalcMode } from '../../types/adminSettings';
import { VendorRecord } from '../../types/directory';
import { ManagedProduct, PurchaseBill, PurchasePaymentMode } from '../../types/inventory';
import {
  VendorBillPreviewHandle,
  releaseVendorBillPreview,
  storeVendorBillPreviewFile,
} from '../../services/vendorBillPreviewDb';
import { formatCurrency } from '../../utils/billing';
import { generateUuid } from '../../utils/money';
import {
  computePurchaseBillTotals,
  computePurchaseLineTotals,
  findDuplicateVendorBill,
} from '../../utils/purchaseBillLogic';
import {
  VendorBillImportInput,
  VendorBillImportResult,
  VendorImporterDraftRow,
  VendorImporterMergeUndo,
  applyCatalogSelectionOrMergeRow,
  applyRackCodeToRows,
  applyTaxInclusiveModeToRows,
  buildPurchaseDraftInputFromImport,
  collectStoreRackOptions,
  createEmptyImporterRow,
  formatOcrSelectableOutput,
  isVendorImporterSupportedViewport,
  mergeConflictingRowIntoExisting,
  parseBulkVendorLinesToRows,
  searchBusinessCatalogItems,
} from '../../utils/vendorBillImporter';

interface VendorBillImporterModalProps {
  isOpen: boolean;
  businessId: string;
  pricingMode: PricingCalcMode;
  products: ManagedProduct[];
  vendors: VendorRecord[];
  existingBills: PurchaseBill[];
  isGstBusiness: boolean;
  onQuickAddVendor: (input: { name: string; phone: string; gstin?: string }) => VendorRecord;
  onImportAndConfirm: (
    input: VendorBillImportInput,
  ) => Pick<VendorBillImportResult, 'ok' | 'error' | 'duplicateBlocked'>;
  onClose: () => void;
}

export const VendorBillImporterModal: React.FC<VendorBillImporterModalProps> = ({
  isOpen,
  businessId,
  pricingMode,
  products,
  vendors,
  existingBills,
  isGstBusiness,
  onQuickAddVendor,
  onImportAndConfirm,
  onClose,
}) => {
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  const [previewHandle, setPreviewHandle] = useState<VendorBillPreviewHandle | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Viewer Controls
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panOriginRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const [pdfPage, setPdfPage] = useState<number>(1);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // OCR Output (Selectable / Clickable for manual copy-paste ONLY; never auto-fills rows)
  const [ocrRawText, setOcrRawText] = useState<string>('');
  const [ocrBusy, setOcrBusy] = useState<boolean>(false);
  const [ocrStatusMsg, setOcrStatusMsg] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  // Vendor & Bill Header
  const [vendorId, setVendorId] = useState<string>(() => vendors[0]?.id ?? '');
  const [billNumber, setBillNumber] = useState<string>('');
  const [billDate, setBillDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [paymentMode, setPaymentMode] = useState<PurchasePaymentMode>('Credit');
  const [paidAmount, setPaidAmount] = useState<string>('0');
  const [notes, setNotes] = useState<string>('');
  const [submissionKey, setSubmissionKey] = useState<string>(() => generateUuid());

  // Quick Add Vendor Inline
  const [addingVendor, setAddingVendor] = useState(false);
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorPhone, setNewVendorPhone] = useState('');
  const [newVendorGstin, setNewVendorGstin] = useState('');

  // Bulk Paste + Draft Rows + Merge/Undo State
  const [billTaxInclusive, setBillTaxInclusive] = useState<boolean>(false);
  const [bulkText, setBulkText] = useState<string>('');
  const [rows, setRows] = useState<VendorImporterDraftRow[]>(() => [createEmptyImporterRow()]);
  const [globalRackCode, setGlobalRackCode] = useState<string>('');
  const [activeAutocompleteRowId, setActiveAutocompleteRowId] = useState<string | null>(null);
  const [mergeUndo, setMergeUndo] = useState<VendorImporterMergeUndo | null>(null);
  const [rateConflictPrompt, setRateConflictPrompt] = useState<{
    sourceRowId: string;
    existingRowId: string;
    itemName: string;
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setVendorId((prev) => prev || vendors[0]?.id || '');
    setBillNumber('');
    setBillDate(new Date().toISOString().slice(0, 10));
    setPaymentMode('Credit');
    setPaidAmount('0');
    setNotes('');
    setBillTaxInclusive(false);
    setBulkText('');
    setRows([createEmptyImporterRow({ gstRate: isGstBusiness ? 5 : 0, taxInclusive: false })]);
    setGlobalRackCode('');
    setOcrRawText('');
    setOcrBusy(false);
    setOcrStatusMsg(null);
    setCopyFeedback(null);
    setMergeUndo(null);
    setRateConflictPrompt(null);
    setSubmitError(null);
    setIsSubmitting(false);
    setSubmissionKey(generateUuid());
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
    setPdfPage(1);
  }, [isOpen, isGstBusiness, vendors]);

  useEffect(() => {
    return () => {
      if (previewHandle) {
        void releaseVendorBillPreview(previewHandle);
      }
    };
  }, [previewHandle]);

  const isSupportedViewport = isVendorImporterSupportedViewport(viewportWidth);
  const ocrOutput = useMemo(() => formatOcrSelectableOutput(ocrRawText), [ocrRawText]);

  const rackOptions = useMemo(
    () => collectStoreRackOptions(products, existingBills, businessId),
    [products, existingBills, businessId],
  );

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === vendorId) ?? null,
    [vendors, vendorId],
  );

  const duplicateBill = useMemo(
    () =>
      findDuplicateVendorBill(
        existingBills.filter((b) => !b.businessId || b.businessId === businessId),
        vendorId,
        billNumber,
      ),
    [existingBills, businessId, vendorId, billNumber],
  );

  const billTotals = useMemo(() => {
    const draft = buildPurchaseDraftInputFromImport({
      businessId,
      vendorId: vendorId || 'tmp',
      vendorName: selectedVendor?.name || '',
      vendorPhone: selectedVendor?.phone || '',
      vendorGstin: selectedVendor?.gstin || '',
      billNumber: billNumber || 'TMP',
      billDate,
      pricingModeUsed: pricingMode,
      rows,
    });
    return computePurchaseBillTotals(draft.lines, 0, true);
  }, [billDate, billNumber, businessId, pricingMode, rows, selectedVendor, vendorId]);

  if (!isOpen) return null;

  if (!isSupportedViewport) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vendor-importer-mobile-title"
        data-testid="vendor-bill-importer-modal"
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div
          data-testid="importer-mobile-unsupported"
          className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 text-center space-y-3 shadow-2xl"
        >
          <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
            <Monitor className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 id="vendor-importer-mobile-title" className="text-base font-extrabold text-slate-900">
            Supported on PC &amp; Tablet only
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            The Side-by-Side Vendor Bill OCR Importer requires a Tablet or PC screen (&ge; 768px) to view invoice pages alongside bulk row entry.
          </p>
          <button
            type="button"
            data-testid="importer-mobile-close-btn"
            onClick={onClose}
            className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setPreviewError(null);
    setOcrStatusMsg(null);
    if (file.size > 25 * 1024 * 1024) {
      setPreviewError('File exceeds 25 MB limit.');
      return;
    }
    try {
      const next = await storeVendorBillPreviewFile(file, {
        businessId,
        fileName: file.name,
        mimeType: file.type,
      });
      if (previewHandle) {
        await releaseVendorBillPreview(previewHandle);
      }
      setPreviewHandle(next);
      setZoom(1);
      setRotation(0);
      setPan({ x: 0, y: 0 });
      setPdfPage(1);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to load preview file.');
    }
  };

  const handleRunRawOcr = async () => {
    if (!previewHandle) {
      setOcrStatusMsg('Upload an invoice image first to extract OCR text.');
      return;
    }
    if (previewHandle.kind === 'pdf') {
      setOcrStatusMsg(
        'PDF uploaded — copy text directly from the PDF viewer or upload an image snapshot to run on-device OCR.',
      );
      return;
    }
    setOcrBusy(true);
    setOcrStatusMsg('Extracting selectable text on-device (manual copy-paste only)...');
    try {
      const tesseract = await import('tesseract.js');
      const result = await tesseract.recognize(previewHandle.objectUrl, 'eng+tam');
      const extracted = formatOcrSelectableOutput(result.data.text || '');
      // IMPORTANT: Never auto-fill rows from OCR. Output only into selectable text box.
      setOcrRawText(extracted.rawText);
      setOcrStatusMsg(
        extracted.lines.length > 0
          ? `Extracted ${extracted.lines.length} line(s). Select & copy text below into Bulk Paste or line inputs.`
          : 'No readable text detected. Try rotating or zooming the image.',
      );
    } catch (err) {
      setOcrStatusMsg(
        err instanceof Error ? err.message : 'On-device OCR failed to read this image.',
      );
    } finally {
      setOcrBusy(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    if (!text.trim()) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopyFeedback(`${label} copied — paste into Bulk Paste or any field`);
      window.setTimeout(() => setCopyFeedback(null), 2200);
    } catch {
      setCopyFeedback('Select text manually and press Ctrl+C');
    }
  };

  const handleSplitBulkRows = () => {
    if (!bulkText.trim()) return;
    const parsed = parseBulkVendorLinesToRows(bulkText, {
      defaultGstRate: isGstBusiness ? 5 : 0,
      defaultTaxInclusive: billTaxInclusive,
    });
    if (parsed.length === 0) return;
    setRows((prev) => {
      const hasOnlyBlankRow =
        prev.length === 1 && !prev[0].itemName.trim() && prev[0].purchaseRate === 0;
      return hasOnlyBlankRow ? parsed : [...prev, ...parsed];
    });
    setBulkText('');
    setSubmitError(null);
  };

  const handlePickCatalogProduct = (rowId: string, prod: ManagedProduct) => {
    const res = applyCatalogSelectionOrMergeRow({
      rows,
      targetRowId: rowId,
      product: prod,
      businessId,
      defaultTaxInclusive: billTaxInclusive,
    });
    setRows(res.rows);
    setActiveAutocompleteRowId(null);
    if (res.merged && res.undoSnapshot) {
      setMergeUndo(res.undoSnapshot);
      setRateConflictPrompt(null);
    } else if (res.requiresRateSplitChoice && res.conflictingRowId) {
      setRateConflictPrompt({
        sourceRowId: rowId,
        existingRowId: res.conflictingRowId,
        itemName: prod.name,
      });
    } else {
      setRateConflictPrompt(null);
    }
  };

  const handleConfirmSave = () => {
    if (isSubmitting) return;
    setSubmitError(null);
    if (!selectedVendor) {
      setSubmitError('Please select or add a vendor.');
      return;
    }
    setIsSubmitting(true);
    const res = onImportAndConfirm({
      businessId,
      vendorId: selectedVendor.id,
      vendorName: selectedVendor.name,
      vendorPhone: selectedVendor.phone,
      vendorGstin: selectedVendor?.gstin || '',
      billNumber,
      billDate,
      notes,
      attachmentName: previewHandle?.fileName,
      paymentMode,
      paidAmount: paymentMode === 'Credit' ? 0 : parseFloat(paidAmount) || 0,
      pricingModeUsed: pricingMode,
      importSubmissionKey: submissionKey,
      rows,
    });
    if (!res.ok) {
      setSubmitError(res.error || 'Could not save imported vendor bill.');
      setIsSubmitting(false);
      return;
    }
    setIsSubmitting(false);
    onClose();
  };

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vendor-importer-title"
      data-testid="vendor-bill-importer-modal"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-[1440px] h-[94dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="vendor-importer-title" className="text-sm sm:text-base font-extrabold text-slate-900">
                Side-by-Side Vendor Bill OCR &amp; Stock Entry (PC &amp; Tablet)
              </h2>
              <span
                data-testid="importer-gst-mode-badge"
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${
                  isGstBusiness
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {isGstBusiness ? 'With-GST Mode' : 'Without-GST Mode (0% Non-GST)'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Left: Invoice PDF/Image + Selectable OCR Text (copy-paste only, no auto-fill) · Right: Bulk Paste &amp; Line Entry · IndexedDB previews
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Bill Tax Mode"
              className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[11px] font-bold"
            >
              <button
                type="button"
                data-testid="importer-header-tax-exclusive"
                onClick={() => {
                  setBillTaxInclusive(false);
                  setRows((prev) => applyTaxInclusiveModeToRows(prev, false));
                }}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  !billTaxInclusive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Tax Exclusive
              </button>
              <button
                type="button"
                data-testid="importer-header-tax-inclusive"
                onClick={() => {
                  setBillTaxInclusive(true);
                  setRows((prev) => applyTaxInclusiveModeToRows(prev, true));
                }}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  billTaxInclusive
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Tax Inclusive
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Vendor Bill Importer"
              className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Strict Side-by-Side Body (PC & Tablet >= 768px) */}
        <div className="flex-1 min-h-0 grid grid-cols-12 overflow-hidden">
          {/* LEFT PANEL: PREVIEW + SELECTABLE OCR OUTPUT BOX */}
          <div
            data-testid="importer-preview-panel"
            className="col-span-5 h-full min-h-0 border-r border-slate-200 bg-slate-900 text-white flex flex-col overflow-hidden"
          >
            {/* Viewer Toolbar */}
            <div className="shrink-0 px-3 py-2 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  data-testid="importer-file-input"
                  onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid="importer-upload-btn"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{previewHandle ? 'Change File' : 'Upload PDF / Image'}</span>
                </button>
                <button
                  type="button"
                  data-testid="importer-run-ocr-btn"
                  disabled={!previewHandle || ocrBusy}
                  onClick={() => void handleRunRawOcr()}
                  className="h-7 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{ocrBusy ? 'Scanning...' : 'Extract OCR Text'}</span>
                </button>
              </div>

              {previewHandle && (
                <div className="flex items-center gap-1">
                  {previewHandle.kind === 'pdf' && (
                    <>
                      <button
                        type="button"
                        data-testid="importer-pdf-prev"
                        disabled={pdfPage <= 1}
                        onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                        className="h-7 px-1.5 rounded border border-slate-700 bg-slate-800 disabled:opacity-40 cursor-pointer"
                        title="Previous page"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span
                        data-testid="importer-pdf-page-label"
                        className="px-1.5 font-mono text-[11px] text-slate-200"
                      >
                        P.{pdfPage}/{previewHandle.pageCount}
                      </span>
                      <button
                        type="button"
                        data-testid="importer-pdf-next"
                        disabled={pdfPage >= previewHandle.pageCount}
                        onClick={() =>
                          setPdfPage((p) => Math.min(previewHandle.pageCount, p + 1))
                        }
                        className="h-7 px-1.5 rounded border border-slate-700 bg-slate-800 disabled:opacity-40 cursor-pointer"
                        title="Next page"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    data-testid="importer-zoom-out"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
                    className="h-7 px-1.5 rounded border border-slate-700 bg-slate-800 cursor-pointer"
                    title="Zoom Out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-[11px] px-1">{zoomPercent}%</span>
                  <button
                    type="button"
                    data-testid="importer-zoom-in"
                    onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.2).toFixed(2))))}
                    className="h-7 px-1.5 rounded border border-slate-700 bg-slate-800 cursor-pointer"
                    title="Zoom In"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>

                  {previewHandle.kind === 'image' && (
                    <button
                      type="button"
                      data-testid="importer-rotate-90"
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      className="h-7 px-1.5 rounded border border-slate-700 bg-slate-800 cursor-pointer"
                      title="Rotate 90 deg"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="importer-viewer-reset"
                    onClick={() => {
                      setZoom(1);
                      setRotation(0);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="h-7 px-1.5 rounded border border-slate-700 bg-slate-800 cursor-pointer"
                    title="Reset View"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {previewError && (
              <div className="px-3 py-2 bg-rose-900/80 text-rose-100 text-xs">{previewError}</div>
            )}

            {/* Viewer Canvas */}
            <div className="flex-1 min-h-0 relative overflow-hidden flex items-center justify-center bg-slate-900">
              {!previewHandle ? (
                <div className="text-center p-6 space-y-2 max-w-xs">
                  <div className="flex justify-center gap-2 text-slate-400">
                    <FileText className="w-8 h-8" />
                    <ImageIcon className="w-8 h-8" />
                  </div>
                  <p className="text-xs font-semibold text-slate-200">
                    Upload Vendor Bill PDF or Image
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Preview PDF pages or image zoom/pan/rotate here, and extract copy-pasteable OCR text below.
                  </p>
                </div>
              ) : previewHandle.kind === 'pdf' ? (
                <div className="w-full h-full flex flex-col">
                  <iframe
                    key={`${previewHandle.blobId}-${pdfPage}-${zoomPercent}`}
                    title={`Vendor Bill PDF Page ${pdfPage}`}
                    src={`${previewHandle.objectUrl}#page=${pdfPage}&zoom=${zoomPercent}&view=FitH`}
                    className="w-full flex-1 border-0 bg-white"
                  />
                  <div className="shrink-0 px-3 py-1 bg-slate-950 text-[10.5px] text-slate-400 flex items-center justify-between">
                    <span>
                      Page {pdfPage} of {previewHandle.pageCount}
                    </span>
                    <a
                      href={previewHandle.objectUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-400 hover:text-blue-300 inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open in tab</span>
                    </a>
                  </div>
                </div>
              ) : (
                <div
                  onPointerDown={(e) => {
                    setIsPanning(true);
                    panOriginRef.current = {
                      x: e.clientX,
                      y: e.clientY,
                      origX: pan.x,
                      origY: pan.y,
                    };
                  }}
                  onPointerMove={(e) => {
                    if (!isPanning || !panOriginRef.current) return;
                    setPan({
                      x: panOriginRef.current.origX + (e.clientX - panOriginRef.current.x),
                      y: panOriginRef.current.origY + (e.clientY - panOriginRef.current.y),
                    });
                  }}
                  onPointerUp={() => {
                    setIsPanning(false);
                    panOriginRef.current = null;
                  }}
                  onPointerLeave={() => {
                    setIsPanning(false);
                    panOriginRef.current = null;
                  }}
                  className={`w-full h-full flex items-center justify-center select-none ${
                    isPanning ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                >
                  <img
                    src={previewHandle.objectUrl}
                    alt={previewHandle.fileName}
                    draggable={false}
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                      transition: isPanning ? 'none' : 'transform 120ms ease',
                    }}
                    className="max-w-full max-h-full object-contain pointer-events-none"
                  />
                </div>
              )}
            </div>

            {/* Selectable / Clickable OCR Text Output Box (NO Auto-Fill) */}
            <div
              data-testid="importer-ocr-panel"
              className="shrink-0 border-t border-slate-800 bg-slate-950 p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-200">
                  OCR Text Output (Select / Click to Copy — Manual Paste Only, No Auto-Fill)
                </span>
                <button
                  type="button"
                  data-testid="importer-ocr-copy-btn"
                  disabled={!ocrOutput.rawText}
                  onClick={() => void handleCopyText(ocrOutput.rawText, 'All OCR text')}
                  className="h-6 px-2 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[10.5px] font-bold text-slate-100 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy All</span>
                </button>
              </div>

              {ocrStatusMsg && (
                <div className="text-[10.5px] text-amber-300">{ocrStatusMsg}</div>
              )}
              {copyFeedback && (
                <div className="text-[10.5px] text-emerald-400 font-semibold">{copyFeedback}</div>
              )}

              <textarea
                rows={4}
                readOnly
                data-testid="importer-ocr-raw-text"
                value={ocrRawText}
                onClick={(e) => e.currentTarget.select()}
                placeholder="Click 'Extract OCR Text' after uploading an image to display selectable text for manual copy-paste into Bulk Paste or line inputs..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-100 text-[11px] font-mono select-all focus:border-blue-500 focus:outline-none"
              />

              {ocrOutput.lines.length > 0 && (
                <div className="max-h-20 overflow-y-auto ks-scroll-y flex flex-wrap gap-1 pt-0.5">
                  {ocrOutput.lines.slice(0, 12).map((line, i) => (
                    <button
                      key={`${i}-${line.slice(0, 12)}`}
                      type="button"
                      onClick={() => void handleCopyText(line, `Line ${i + 1}`)}
                      title="Click to copy line for manual paste"
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-blue-700 text-[10px] font-mono text-slate-200 truncate max-w-full cursor-pointer"
                    >
                      {line}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANEL: BULK PASTE + LINE-ITEM ENTRY */}
          <div
            data-testid="importer-entry-panel"
            className="col-span-7 h-full min-h-0 flex flex-col overflow-hidden bg-white"
          >
            <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y p-3 sm:p-4 space-y-3">
              {/* Vendor + Bill Header Fields */}
              <div className="grid grid-cols-4 gap-2.5">
                <div className="col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-700">Vendor *</label>
                    <button
                      type="button"
                      onClick={() => setAddingVendor((v) => !v)}
                      className="text-[10.5px] font-bold text-blue-700 hover:underline cursor-pointer"
                    >
                      {addingVendor ? 'Cancel' : '+ Quick Vendor'}
                    </button>
                  </div>
                  <select
                    data-testid="importer-vendor-select"
                    value={vendorId}
                    onChange={(e) => setVendorId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  >
                    <option value="">-- Select Vendor --</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} {v.gstin ? `(${v.gstin})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Vendor Bill No. *
                  </label>
                  <input
                    type="text"
                    data-testid="importer-bill-number"
                    value={billNumber}
                    onChange={(e) => {
                      setBillNumber(e.target.value);
                      setSubmitError(null);
                    }}
                    placeholder="INV-2026-01"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Bill Date
                  </label>
                  <input
                    type="date"
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              {addingVendor && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-2.5 grid grid-cols-4 gap-2 items-end">
                  <input
                    type="text"
                    value={newVendorName}
                    onChange={(e) => setNewVendorName(e.target.value)}
                    placeholder="Vendor name *"
                    className="h-8 px-2 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    value={newVendorPhone}
                    onChange={(e) => setNewVendorPhone(e.target.value)}
                    placeholder="Phone"
                    className="h-8 px-2 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    value={newVendorGstin}
                    onChange={(e) => setNewVendorGstin(e.target.value)}
                    placeholder="GSTIN (optional)"
                    className="h-8 px-2 rounded border border-slate-300 bg-white text-xs uppercase font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newVendorName.trim()) return;
                      const v = onQuickAddVendor({
                        name: newVendorName.trim(),
                        phone: newVendorPhone.trim(),
                        gstin: newVendorGstin.trim() || undefined,
                      });
                      setVendorId(v.id);
                      setAddingVendor(false);
                      setNewVendorName('');
                      setNewVendorPhone('');
                      setNewVendorGstin('');
                    }}
                    className="h-8 px-3 rounded bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Create Vendor
                  </button>
                </div>
              )}

              {duplicateBill && (
                <div
                  role="alert"
                  data-testid="importer-duplicate-warning"
                  className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900 flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    <strong>Duplicate Bill Blocked:</strong> Vendor bill{' '}
                    <strong>{duplicateBill.billNumber}</strong> ({duplicateBill.billDate}) already
                    exists. Idempotent save will not double-add stock.
                  </span>
                </div>
              )}

              {/* Bulk Paste + Split Into Rows Helper */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Scissors className="w-3.5 h-3.5 text-blue-700" />
                    <span>Bulk Paste Copied Text &rarr; Split into Rows</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="importer-split-rows-btn"
                      onClick={handleSplitBulkRows}
                      disabled={!bulkText.trim()}
                      className="h-7 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Split into rows
                    </button>
                    <button
                      type="button"
                      data-testid="importer-add-row-btn"
                      onClick={() =>
                        setRows((prev) => [
                          ...prev,
                          createEmptyImporterRow({
                            gstRate: isGstBusiness ? 5 : 0,
                            taxInclusive: billTaxInclusive,
                          }),
                        ])
                      }
                      className="h-7 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>+ Add Row</span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={2}
                  data-testid="importer-bulk-paste-input"
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={
                    'Paste text copied from OCR box or PDF/spreadsheet (Name, Qty, Rate, GST%):\ne.g. Ponni Rice 25kg, 10, 1250, 5%'
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />

                {/* Optional Rack Master Apply to All + Payment / Notes */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <input
                      type="text"
                      list="importer-rack-datalist"
                      data-testid="importer-global-rack-input"
                      value={globalRackCode}
                      onChange={(e) => setGlobalRackCode(e.target.value)}
                      placeholder="Optional Rack (e.g. R-A1)"
                      className="flex-1 min-w-0 h-7 px-2 rounded border border-slate-300 bg-white text-[11px]"
                    />
                    <datalist id="importer-rack-datalist">
                      {rackOptions.map((rk) => (
                        <option key={rk} value={rk} />
                      ))}
                    </datalist>
                    <button
                      type="button"
                      data-testid="importer-apply-rack-all-btn"
                      onClick={() => setRows((prev) => applyRackCodeToRows(prev, globalRackCode))}
                      className="h-7 px-2 rounded bg-blue-50 border border-blue-200 hover:bg-blue-100 text-blue-800 text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                    >
                      Apply to all
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value as PurchasePaymentMode)}
                      className="h-7 px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold"
                    >
                      {(
                        ['Credit', 'Cash', 'UPI', 'Bank transfer', 'Cheque', 'Card'] as PurchasePaymentMode[]
                      ).map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    {paymentMode !== 'Credit' && (
                      <input
                        type="number"
                        min={0}
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(e.target.value)}
                        placeholder="Paid ₹"
                        className="w-24 h-7 px-2 rounded border border-slate-300 bg-white text-[11px] font-mono"
                      />
                    )}
                  </div>

                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Bill notes (plain text)..."
                    className="h-7 px-2 rounded border border-slate-300 bg-white text-[11px]"
                  />
                </div>
              </div>

              {/* Merge Undo / Rate Diff Banners */}
              {mergeUndo && (
                <div
                  data-testid="importer-merge-banner"
                  className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-950 flex items-center justify-between gap-2"
                >
                  <span>
                    Merged <strong>+{mergeUndo.addedQty} qty</strong> into existing row{' '}
                    <strong>{mergeUndo.mergedItemName}</strong>.
                  </span>
                  <button
                    type="button"
                    data-testid="importer-undo-merge-btn"
                    onClick={() => {
                      setRows(mergeUndo.prevRows);
                      setMergeUndo(null);
                    }}
                    className="h-7 px-2.5 rounded border border-emerald-400 bg-white hover:bg-emerald-100 text-emerald-900 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>Undo Merge</span>
                  </button>
                </div>
              )}

              {rateConflictPrompt && (
                <div
                  data-testid="importer-rate-conflict-banner"
                  className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    <strong>{rateConflictPrompt.itemName}</strong> already exists in draft with a
                    different rate/GST%. Merge quantity or keep split rows?
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const res = mergeConflictingRowIntoExisting({
                          rows,
                          sourceRowId: rateConflictPrompt.sourceRowId,
                          targetRowId: rateConflictPrompt.existingRowId,
                        });
                        setRows(res.rows);
                        if (res.undoSnapshot) setMergeUndo(res.undoSnapshot);
                        setRateConflictPrompt(null);
                      }}
                      className="h-7 px-2.5 rounded bg-amber-700 text-white font-bold cursor-pointer"
                    >
                      Merge Qty
                    </button>
                    <button
                      type="button"
                      data-testid="importer-split-rate-keep-btn"
                      onClick={() => setRateConflictPrompt(null)}
                      className="h-7 px-2.5 rounded border border-amber-400 bg-white text-amber-950 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Split className="w-3 h-3" />
                      <span>Keep Split Row</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Draft Line Items Table */}
              <div className="border border-slate-200 rounded-xl overflow-visible">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 text-left">
                      <th className="py-2 px-2 w-7">#</th>
                      <th className="py-2 px-2 min-w-[155px]">Item (Catalog Autocomplete) *</th>
                      <th className="py-2 px-1.5 w-20">HSN</th>
                      <th className="py-2 px-1.5 w-14 text-right">Qty *</th>
                      <th className="py-2 px-1.5 w-20 text-right">Rate (₹)</th>
                      <th className="py-2 px-1.5 w-14 text-right">GST%</th>
                      <th className="py-2 px-1.5 w-14 text-center">Tax</th>
                      <th className="py-2 px-1.5 w-20">Rack (Opt.)</th>
                      <th className="py-2 px-1.5 w-20">Note</th>
                      <th className="py-2 px-2 w-20 text-right">Total</th>
                      <th className="py-2 px-1.5 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row, idx) => {
                      const lineCalc = computePurchaseLineTotals({
                        qty: row.qty,
                        purchaseRate: row.purchaseRate,
                        discountType: 'amount',
                        discountValue: 0,
                        gstRate: row.gstRate,
                        taxInclusive: row.taxInclusive,
                      });
                      const matches =
                        activeAutocompleteRowId === row.id
                          ? searchBusinessCatalogItems(products, businessId, row.itemName, 6)
                          : [];

                      return (
                        <tr
                          key={row.id}
                          className={row.ambiguous ? 'bg-amber-50/60' : 'hover:bg-slate-50/60'}
                        >
                          <td className="py-1.5 px-2 font-mono text-slate-400 align-top pt-2.5">
                            {idx + 1}
                          </td>
                          <td className="py-1.5 px-2 relative align-top">
                            <input
                              type="text"
                              data-testid={`importer-row-name-${idx}`}
                              value={row.itemName}
                              onFocus={() => setActiveAutocompleteRowId(row.id)}
                              onChange={(e) => {
                                const val = e.target.value;
                                setActiveAutocompleteRowId(row.id);
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? {
                                          ...r,
                                          itemName: val,
                                          productId: undefined,
                                          ambiguous: false,
                                          ambiguousReason: undefined,
                                        }
                                      : r,
                                  ),
                                );
                              }}
                              placeholder="Search catalog or type new..."
                              className="w-full h-8 px-2 rounded border border-slate-300 bg-white text-xs font-semibold"
                            />
                            {row.ambiguous && (
                              <div className="text-[10px] font-bold text-amber-800 mt-0.5">
                                Needs review: {row.ambiguousReason}
                              </div>
                            )}
                            {matches.length > 0 && activeAutocompleteRowId === row.id && (
                              <div className="absolute left-2 right-2 top-10 z-30 bg-white border border-slate-300 rounded-lg shadow-xl max-h-44 overflow-y-auto ks-scroll-y">
                                {matches.map((prod) => (
                                  <button
                                    key={prod.id}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handlePickCatalogProduct(row.id, prod);
                                    }}
                                    className="w-full px-2.5 py-1.5 text-left hover:bg-blue-50 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-2 cursor-pointer"
                                  >
                                    <span className="truncate font-semibold text-slate-900">
                                      {prod.name}
                                      <span className="ml-1 font-mono text-[10px] text-slate-400">
                                        ({prod.shortcutCode} · Stock {prod.stock})
                                      </span>
                                    </span>
                                    <span className="font-mono text-[11px] font-bold text-blue-700 shrink-0">
                                      ₹{prod.purchasePrice}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 align-top">
                            <input
                              type="text"
                              data-testid={`importer-row-hsn-${idx}`}
                              value={row.hsnCode}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, hsnCode: e.target.value } : r,
                                  ),
                                )
                              }
                              placeholder="HSN"
                              className="w-full h-8 px-1.5 rounded border border-slate-300 bg-white font-mono text-[11px]"
                            />
                          </td>
                          <td className="py-1.5 px-1.5 align-top">
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              data-testid={`importer-row-qty-${idx}`}
                              value={row.qty}
                              onChange={(e) => {
                                const q = parseFloat(e.target.value);
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, qty: Number.isFinite(q) ? q : 0, ambiguous: false }
                                      : r,
                                  ),
                                );
                              }}
                              className="w-full h-8 px-1.5 rounded border border-slate-300 bg-white font-mono text-right"
                            />
                          </td>
                          <td className="py-1.5 px-1.5 align-top">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              data-testid={`importer-row-rate-${idx}`}
                              value={row.purchaseRate}
                              onChange={(e) => {
                                const rt = parseFloat(e.target.value);
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? {
                                          ...r,
                                          purchaseRate: Number.isFinite(rt) ? rt : 0,
                                          ambiguous: false,
                                        }
                                      : r,
                                  ),
                                );
                              }}
                              className="w-full h-8 px-1.5 rounded border border-slate-300 bg-white font-mono text-right"
                            />
                          </td>
                          <td className="py-1.5 px-1.5 align-top">
                            <input
                              type="number"
                              min={0}
                              max={40}
                              step="0.5"
                              data-testid={`importer-row-gst-${idx}`}
                              value={row.gstRate}
                              onChange={(e) => {
                                const g = parseFloat(e.target.value);
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, gstRate: Number.isFinite(g) ? g : 0 }
                                      : r,
                                  ),
                                );
                              }}
                              className="w-full h-8 px-1.5 rounded border border-slate-300 bg-white font-mono text-right"
                            />
                          </td>
                          <td className="py-1.5 px-1.5 align-top text-center">
                            <button
                              type="button"
                              data-testid={`importer-row-tax-mode-${idx}`}
                              onClick={() =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, taxInclusive: !r.taxInclusive }
                                      : r,
                                  ),
                                )
                              }
                              title={
                                row.taxInclusive
                                  ? 'Rate includes GST (click for Exclusive)'
                                  : 'GST added on top of Rate (click for Inclusive)'
                              }
                              className={`w-full h-8 px-1 rounded border text-[10.5px] font-bold cursor-pointer ${
                                row.taxInclusive
                                  ? 'bg-blue-50 border-blue-300 text-blue-800'
                                  : 'bg-slate-50 border-slate-300 text-slate-700'
                              }`}
                            >
                              {row.taxInclusive ? 'Incl' : 'Excl'}
                            </button>
                          </td>
                          <td className="py-1.5 px-1.5 align-top">
                            <input
                              type="text"
                              list="importer-rack-datalist"
                              value={row.rackNumber}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, rackNumber: e.target.value } : r,
                                  ),
                                )
                              }
                              placeholder="Optional"
                              className="w-full h-8 px-1.5 rounded border border-slate-300 bg-white text-[11px]"
                            />
                          </td>
                          <td className="py-1.5 px-1.5 align-top">
                            <input
                              type="text"
                              value={row.note}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, note: e.target.value } : r,
                                  ),
                                )
                              }
                              placeholder="Note..."
                              className="w-full h-8 px-1.5 rounded border border-slate-300 bg-white text-[11px]"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900 align-top pt-2.5">
                            {formatCurrency(lineCalc.lineTotal)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right align-top pt-2">
                            <button
                              type="button"
                              onClick={() =>
                                setRows((prev) =>
                                  prev.length <= 1 ? prev : prev.filter((r) => r.id !== row.id),
                                )
                              }
                              aria-label="Delete row"
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer Totals & Save */}
            <div className="shrink-0 px-4 py-3 border-t border-slate-200 bg-slate-50 space-y-2">
              {submitError && (
                <div
                  role="alert"
                  data-testid="importer-submit-error"
                  className="px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-xs font-semibold text-rose-900"
                >
                  {submitError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-700">
                  <span>Rows: {rows.length}</span>
                  <span>Sub: {formatCurrency(billTotals.subtotal)}</span>
                  <span>GST: {formatCurrency(billTotals.gstTotal)}</span>
                  <span className="text-sm font-extrabold text-slate-900">
                    Total: {formatCurrency(billTotals.grandTotal)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="importer-save-btn"
                    disabled={isSubmitting || Boolean(duplicateBill)}
                    onClick={handleConfirmSave}
                    className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Save &amp; Add Stock</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
