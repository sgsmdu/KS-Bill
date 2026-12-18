import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightCircle,
  Check,
  Edit3,
  FileText,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { BusinessInvoiceConfig } from '../../types/adminSettings';
import { BillDiscount, CartItem, Customer } from '../../types/billing';
import { CustomerRecord } from '../../types/directory';
import { ManagedProduct } from '../../types/inventory';
import { QuotationRecord, QuotationStatus } from '../../types/quotation';
import { calculateBillSummary, formatCurrency } from '../../utils/billing';
import { addDaysToDateStr, toIsoDateOnly } from '../../utils/licenceLogic';
import {
  deleteQuotationRecord,
  quotationToPreviewInvoiceData,
  upsertQuotationRecord,
} from '../../utils/quotationLogic';
import { InvoiceDocumentPreview } from '../admin/InvoiceDocumentPreview';

interface QuotationModuleProps {
  businessId: string;
  businessName: string;
  businessConfig: BusinessInvoiceConfig;
  isWithGst: boolean;
  quotations: QuotationRecord[];
  items: ManagedProduct[];
  customers: CustomerRecord[];
  writable: boolean;
  readOnlyReason?: string;
  actorName: string;
  onUpdateQuotations: (next: QuotationRecord[]) => void;
  onConvertToBillDraft: (quotation: QuotationRecord) => void;
}

const WALKIN_CUSTOMER: Customer = {
  id: 'walkin-quote',
  name: 'Walk-in / Prospect',
  phone: '',
  type: 'Cash Bill',
};

export const QuotationModule: React.FC<QuotationModuleProps> = ({
  businessId,
  businessName,
  businessConfig,
  isWithGst,
  quotations,
  items,
  customers,
  writable,
  readOnlyReason,
  actorName,
  onUpdateQuotations,
  onConvertToBillDraft,
}) => {
  const defaultValidUntil = useMemo(
    () => addDaysToDateStr(toIsoDateOnly(new Date()), 15),
    [],
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customName, setCustomName] = useState('Walk-in / Prospect');
  const [customPhone, setCustomPhone] = useState('');
  const [validUntil, setValidUntil] = useState(defaultValidUntil);
  const [draftStatus, setDraftStatus] = useState<QuotationStatus>('Draft');
  const [draftItems, setDraftItems] = useState<CartItem[]>([]);
  const [billDiscount, setBillDiscount] = useState<BillDiscount>({
    type: 'percent',
    value: 0,
  });
  const [taxEnabled, setTaxEnabled] = useState<boolean>(isWithGst);
  const [roundOffEnabled, setRoundOffEnabled] = useState<boolean>(true);
  const [note, setNote] = useState('');
  const [addProductId, setAddProductId] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [previewQuote, setPreviewQuote] = useState<QuotationRecord | null>(null);

  const sellableItems = useMemo(
    () => items.filter((i) => i.status === 'active' && i.sellable),
    [items],
  );

  const liveSummary = useMemo(
    () => calculateBillSummary(draftItems, billDiscount, taxEnabled, roundOffEnabled),
    [billDiscount, draftItems, roundOffEnabled, taxEnabled],
  );

  const openNewForm = () => {
    setEditingId(null);
    setSelectedCustomerId('');
    setCustomName('Walk-in / Prospect');
    setCustomPhone('');
    setValidUntil(defaultValidUntil);
    setDraftStatus('Draft');
    setDraftItems([]);
    setBillDiscount({ type: 'percent', value: 0 });
    setTaxEnabled(isWithGst);
    setRoundOffEnabled(true);
    setNote('');
    setAddProductId(sellableItems[0]?.id ?? '');
    setFormError('');
    setFormOpen(true);
  };

  const openEditForm = (q: QuotationRecord) => {
    setEditingId(q.id);
    const matchingCust = customers.find((c) => c.id === q.customer.id);
    setSelectedCustomerId(matchingCust ? matchingCust.id : '');
    setCustomName(q.customer.name);
    setCustomPhone(q.customer.phone);
    setValidUntil(q.validUntil);
    setDraftStatus(q.status === 'Converted' ? 'Draft' : q.status);
    setDraftItems(q.items.map((i) => ({ ...i })));
    setBillDiscount({ ...q.billDiscount });
    setTaxEnabled(q.taxEnabled);
    setRoundOffEnabled(q.roundOffEnabled);
    setNote(q.note);
    setAddProductId(sellableItems[0]?.id ?? '');
    setFormError('');
    setFormOpen(true);
  };

  const handleAddProduct = () => {
    const prod = sellableItems.find((p) => p.id === addProductId);
    if (!prod) return;
    setDraftItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === prod.id && i.rate === prod.price);
      if (idx >= 0) {
        return prev.map((row, i) =>
          i === idx ? { ...row, qty: Number((row.qty + 1).toFixed(2)) } : row,
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          plu: prod.plu,
          shortcutCode: prod.shortcutCode,
          sku: prod.sku,
          barcode: prod.barcode,
          name: prod.name,
          shortName: prod.shortName,
          tamilName: prod.tamilName,
          unit: prod.unit,
          rate: prod.price,
          qty: 1,
          discountPercent: 0,
          taxRate: prod.taxRate,
          categoryId: prod.categoryId,
        },
      ];
    });
  };

  const handleSaveQuotation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!writable) return;
    setFormError('');
    try {
      const custRecord = customers.find((c) => c.id === selectedCustomerId);
      const customer: Customer = custRecord
        ? {
            id: custRecord.id,
            name: custRecord.name,
            phone: custRecord.phone,
            gstin: custRecord.gstin,
            city: custRecord.city,
            type: custRecord.customerType === 'Business' ? 'Business' : 'Retail',
          }
        : {
            ...WALKIN_CUSTOMER,
            name: customName.trim() || 'Walk-in / Prospect',
            phone: customPhone.trim(),
          };

      const { nextList } = upsertQuotationRecord(quotations, {
        id: editingId ?? undefined,
        businessId,
        validUntil,
        customer,
        items: draftItems,
        billDiscount,
        taxEnabled,
        roundOffEnabled,
        note,
        status: draftStatus,
        actorName,
      });
      onUpdateQuotations(nextList);
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save quotation.');
    }
  };

  return (
    <div data-testid="quotation-module" className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-700" />
            Quotations &amp; Estimates — {businessName}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Create, edit, print/PDF with your Quotation template, and convert into an editable bill
            draft. Stock deducts ONLY when Save Bill / OK is clicked.
          </p>
        </div>

        <button
          type="button"
          data-testid="quotation-new-btn"
          disabled={!writable}
          onClick={openNewForm}
          className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Quotation</span>
        </button>
      </div>

      {!writable && (
        <div
          data-testid="quotation-readonly-banner"
          className="px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            Read-only mode: {readOnlyReason} Existing quotations remain viewable and printable;
            creating or editing quotations is disabled.
          </span>
        </div>
      )}

      {/* Quotation Builder / Editor Form */}
      {formOpen && (
        <form
          data-testid="quotation-editor-form"
          onSubmit={handleSaveQuotation}
          className="bg-white border border-blue-200 rounded-xl p-4 space-y-4 text-xs shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h2 className="text-sm font-bold text-slate-900">
              {editingId ? 'Edit Quotation' : 'Create Quotation'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-semibold">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Customer</label>
              <select
                value={selectedCustomerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCustomerId(id);
                  const found = customers.find((c) => c.id === id);
                  if (found) {
                    setCustomName(found.name);
                    setCustomPhone(found.phone);
                  }
                }}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Walk-in / Custom Prospect</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone || 'No phone'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Prospect Name</label>
              <input
                type="text"
                disabled={Boolean(selectedCustomerId)}
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Valid Until</label>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={draftStatus}
                onChange={(e) => setDraftStatus(e.target.value as QuotationStatus)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="Draft">Draft</option>
                <option value="Sent">Sent</option>
                <option value="Accepted">Accepted</option>
                <option value="Expired">Expired</option>
              </select>
            </div>
          </div>

          {/* Add Product Line */}
          <div className="flex flex-wrap items-end gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="flex-1 min-w-[220px]">
              <label className="block font-semibold text-slate-700 mb-1">Add Item to Quote</label>
              <select
                value={addProductId}
                onChange={(e) => setAddProductId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                {sellableItems.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — ₹{p.price} (Stock: {p.stock})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              data-testid="quotation-add-item-btn"
              onClick={handleAddProduct}
              className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
            >
              + Add Item
            </button>
          </div>

          {/* Line Items */}
          {draftItems.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                    <th className="py-2 px-3">Item</th>
                    <th className="py-2 px-2 text-right">Qty</th>
                    <th className="py-2 px-2 text-right">Rate</th>
                    <th className="py-2 px-2 text-right">Disc %</th>
                    <th className="py-2 px-2 text-right">Tax %</th>
                    <th className="py-2 px-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftItems.map((item, idx) => (
                    <tr key={`${item.productId}-${idx}`}>
                      <td className="py-2 px-3 font-semibold text-slate-900">{item.name}</td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={item.qty}
                          onChange={(e) =>
                            setDraftItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, qty: Math.max(0.01, Number(e.target.value) || 1) }
                                  : row,
                              ),
                            )
                          }
                          className="w-20 h-7 px-2 rounded border border-slate-300 text-right font-mono"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={item.rate}
                          onChange={(e) =>
                            setDraftItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, rate: Math.max(0, Number(e.target.value) || 0) }
                                  : row,
                              ),
                            )
                          }
                          className="w-24 h-7 px-2 rounded border border-slate-300 text-right font-mono"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={item.discountPercent}
                          onChange={(e) =>
                            setDraftItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      discountPercent: Math.min(
                                        100,
                                        Math.max(0, Number(e.target.value) || 0),
                                      ),
                                    }
                                  : row,
                              ),
                            )
                          }
                          className="w-16 h-7 px-2 rounded border border-slate-300 text-right font-mono"
                        />
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-600">
                        {taxEnabled ? `${item.taxRate}%` : '0%'}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={taxEnabled}
                  onChange={(e) => setTaxEnabled(e.target.checked)}
                />
                <span>Include GST</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={roundOffEnabled}
                  onChange={(e) => setRoundOffEnabled(e.target.checked)}
                />
                <span>Round Off</span>
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Quotation notes / delivery timeline"
                className="h-8 px-2.5 rounded-lg border border-slate-300 w-60"
              />
            </div>

            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-[11px] text-slate-500">Quote Total</div>
                <div className="text-base font-extrabold font-mono text-slate-900">
                  {formatCurrency(liveSummary.grandTotal)}
                </div>
              </div>
              <button
                type="submit"
                data-testid="quotation-save-btn"
                className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Quotation</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Quotations List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                <th className="py-2.5 px-4">Quote #</th>
                <th className="py-2.5 px-3">Customer</th>
                <th className="py-2.5 px-3">Date / Valid Till</th>
                <th className="py-2.5 px-3 text-right">Items</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {quotations.map((q) => (
                <tr key={q.id} data-testid={`quotation-row-${q.quotationNumber}`}>
                  <td className="py-2.5 px-4 font-mono font-bold text-slate-900">
                    {q.quotationNumber}
                    {q.convertedInvoiceNumber && (
                      <div className="text-[10px] font-normal text-emerald-700">
                        Bill: {q.convertedInvoiceNumber}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-slate-800">{q.customer.name}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-500">
                    {q.createdAt.slice(0, 10)} → {q.validUntil}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">{q.items.length}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                    {formatCurrency(q.summary.grandTotal)}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        q.status === 'Converted'
                          ? 'bg-emerald-100 text-emerald-800'
                          : q.status === 'Accepted'
                            ? 'bg-blue-100 text-blue-800'
                            : q.status === 'Expired'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {q.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewQuote(q)}
                        className="h-7 px-2 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" />
                        <span>Print</span>
                      </button>
                      {writable && (
                        <>
                          <button
                            type="button"
                            data-testid={`quotation-edit-${q.quotationNumber}`}
                            onClick={() => openEditForm(q)}
                            className="h-7 px-2 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`quotation-convert-${q.quotationNumber}`}
                            onClick={() => onConvertToBillDraft(q)}
                            className="h-7 px-2.5 rounded bg-blue-700 hover:bg-blue-800 text-white font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowRightCircle className="w-3 h-3" />
                            <span>Convert to Bill</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`quotation-delete-${q.quotationNumber}`}
                            onClick={() => onUpdateQuotations(deleteQuotationRecord(quotations, q.id))}
                            className="h-7 px-2 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {quotations.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No quotations saved for {businessName} yet. Click &quot;New Quotation&quot; to
                    create one.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quotation Print Preview Modal using separate Quotation Header/Footer/QR settings */}
      {previewQuote && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="font-bold text-sm text-slate-900">
                Quotation Preview — {previewQuote.quotationNumber}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewQuote(null)}
                  className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-100 overflow-y-auto flex-1">
              <InvoiceDocumentPreview
                config={businessConfig}
                invoice={quotationToPreviewInvoiceData(previewQuote)}
                format="a4"
                language={businessConfig.defaultLanguage}
                documentVariant="quotation"
                printableId="ks-admin-print-area"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
