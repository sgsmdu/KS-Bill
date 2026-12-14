import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  Download,
  Eye,
  FileText,
  Keyboard,
  MessageCircle,
  MonitorSmartphone,
  Printer,
  Save,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  AdminSettingsStore,
  AdminSettingsTab,
  BusinessInvoiceConfig,
  InvoiceFormat,
  InvoiceLanguage,
} from '../../types/adminSettings';
import { HybridSyncStatus } from '../../types/hybrid';
import {
  createSamplePreviewInvoice,
  detectDeviceCapabilities,
  getFormatLabel,
  resetBusinessTemplates,
} from '../../utils/adminSettings';
import {
  downloadPdfBlob,
  generateInvoicePdf,
  shareOrDownloadInvoicePdf,
} from '../../utils/invoicePdf';
import { BusinessPresetSettingsPage } from './BusinessPresetSettingsPage';
import { DeviceSettingsPage } from './DeviceSettingsPage';
import { InvoiceDocumentPreview } from './InvoiceDocumentPreview';
import { InvoiceTemplateSettings } from './InvoiceTemplateSettings';
import { PdfDocumentSettingsPage } from './PdfDocumentSettingsPage';
import { PrinterSettingsPage } from './PrinterSettingsPage';
import { ShortcutsSettingsPage } from './ShortcutsSettingsPage';
import { WhatsAppSettingsPage } from './WhatsAppSettingsPage';
import {
  DesktopShortcutsMap,
  getDefaultDesktopShortcuts,
} from '../../utils/desktopShortcuts';

interface AdminSettingsPanelProps {
  store: AdminSettingsStore;
  onSaveStore: (nextStore: AdminSettingsStore) => void;
  onBackToBilling: () => void;
  hybridStatus?: HybridSyncStatus;
  pendingSyncCount?: number;
  unresolvedConflictCount?: number;
  onOpenHybridManager?: () => void;
  initialTab?: AdminSettingsTab;
  onBackupImported?: () => void;
  desktopShortcuts?: DesktopShortcutsMap;
  onChangeDesktopShortcuts?: (next: DesktopShortcutsMap) => void;
}

const NAV_ITEMS: {
  id: AdminSettingsTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  desktopOnly?: boolean;
}[] = [
  { id: 'presets', label: 'Business Setup & Presets', shortLabel: 'Presets', icon: Building2 },
  { id: 'templates', label: 'Invoice Template Settings', shortLabel: 'Templates', icon: FileText },
  { id: 'printer', label: 'Printer Settings', shortLabel: 'Printer', icon: Printer },
  { id: 'whatsapp', label: 'WhatsApp Sharing Settings', shortLabel: 'WhatsApp', icon: MessageCircle },
  { id: 'pdf', label: 'PDF & Document Settings', shortLabel: 'PDF & Docs', icon: Download },
  { id: 'device', label: 'Device & Storage', shortLabel: 'Device', icon: MonitorSmartphone },
  { id: 'shortcuts', label: 'Shortcuts', shortLabel: 'Shortcuts', icon: Keyboard, desktopOnly: true },
];

export const AdminSettingsPanel: React.FC<AdminSettingsPanelProps> = ({
  store,
  onSaveStore,
  onBackToBilling,
  hybridStatus,
  pendingSyncCount = 0,
  unresolvedConflictCount = 0,
  onOpenHybridManager,
  initialTab,
  onBackupImported,
  desktopShortcuts,
  onChangeDesktopShortcuts,
}) => {
  const [draftStore, setDraftStore] = useState<AdminSettingsStore>(() =>
    JSON.parse(JSON.stringify(store)) as AdminSettingsStore,
  );
  const [activeTab, setActiveTab] = useState<AdminSettingsTab>(initialTab ?? 'templates');
  const [mobilePane, setMobilePane] = useState<'settings' | 'preview'>('settings');
  const [resetScope, setResetScope] = useState<InvoiceFormat | 'all' | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const activeConfig: BusinessInvoiceConfig =
    draftStore.businesses[draftStore.activeBusinessId] ??
    Object.values(draftStore.businesses)[0];

  const [previewFormat, setPreviewFormat] = useState<InvoiceFormat>(activeConfig.defaultFormat);
  const [previewLanguage, setPreviewLanguage] = useState<InvoiceLanguage>(
    activeConfig.defaultLanguage,
  );

  const sampleInvoice = useMemo(() => createSamplePreviewInvoice(), []);
  const capabilities = useMemo(() => detectDeviceCapabilities(), []);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draftStore) !== JSON.stringify(store),
    [draftStore, store],
  );

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const updateActiveBusiness = (
    updater: (prev: BusinessInvoiceConfig) => BusinessInvoiceConfig,
  ) => {
    setDraftStore((prev) => {
      const current = prev.businesses[prev.activeBusinessId];
      if (!current) return prev;
      const updated = {
        ...updater(current),
        updatedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        businesses: {
          ...prev.businesses,
          [prev.activeBusinessId]: updated,
        },
      };
    });
  };

  const handleSelectBusiness = (businessId: string) => {
    const nextBiz = draftStore.businesses[businessId];
    if (!nextBiz) return;
    setDraftStore((prev) => ({ ...prev, activeBusinessId: businessId }));
    setPreviewFormat(nextBiz.defaultFormat);
    setPreviewLanguage(nextBiz.defaultLanguage);
  };

  const handleSave = () => {
    onSaveStore(draftStore);
    flashNotice(`Saved Invoice & Device Settings for ${activeConfig.businessName}.`);
  };

  const handleCancel = () => {
    const restored = JSON.parse(JSON.stringify(store)) as AdminSettingsStore;
    setDraftStore(restored);
    const restoredBiz =
      restored.businesses[restored.activeBusinessId] ??
      Object.values(restored.businesses)[0];
    setPreviewLanguage(restoredBiz.defaultLanguage);
    flashNotice('Discarded unsaved changes.');
  };

  const handleConfirmReset = () => {
    if (!resetScope) return;
    updateActiveBusiness((prev) => resetBusinessTemplates(prev, resetScope));
    const scopeLabel =
      resetScope === 'all' ? 'all templates' : `${getFormatLabel(resetScope)} template`;
    setResetScope(null);
    flashNotice(`Reset ${scopeLabel} to defaults. Click Save Changes to persist.`);
  };

  const handleDownloadPdf = async (format: InvoiceFormat, language: InvoiceLanguage) => {
    setIsExportingPdf(true);
    try {
      const { blob, fileName } = await generateInvoicePdf({
        config: activeConfig,
        invoice: sampleInvoice,
        format,
        language,
      });
      downloadPdfBlob(blob, fileName);
      flashNotice(`Downloaded ${fileName}`);
    } catch {
      flashNotice('Unable to generate PDF in this browser. Use Browser Print instead.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleSharePdf = async (
    format: InvoiceFormat,
    language: InvoiceLanguage,
    message: string,
  ) => {
    setIsExportingPdf(true);
    try {
      const { blob, fileName } = await generateInvoicePdf({
        config: activeConfig,
        invoice: sampleInvoice,
        format,
        language,
      });
      const result = await shareOrDownloadInvoicePdf({
        blob,
        fileName,
        title: `${activeConfig.businessName} — ${sampleInvoice.invoiceNumber}`,
        text: message,
      });
      flashNotice(result.message);
    } catch {
      flashNotice('Unable to prepare PDF file. Try Download PDF or Browser Print.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintNow = () => {
    window.print();
  };

  const businessList = Object.values(draftStore.businesses);

  return (
    <div
      data-testid="admin-settings-panel"
      className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900"
    >
      {/* Top Admin Header Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              data-testid="admin-back-to-billing"
              onClick={onBackToBilling}
              className="h-8 sm:h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Billing</span>
            </button>

            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Invoice &amp; Device Settings
              </h1>
              <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-500">
                <span>Admin Panel</span>
                <span>·</span>
                <span
                  data-testid="admin-active-template-badge"
                  className="font-semibold text-emerald-700"
                >
                  Active: {getFormatLabel(activeConfig.defaultFormat)} (
                  {activeConfig.defaultLanguage === 'ta' ? 'தமிழ்' : 'English'})
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            {/* Business Switcher */}
            <div className="flex items-center gap-1.5 h-8 sm:h-9 px-2 rounded-lg border border-slate-200 bg-slate-50">
              <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <select
                aria-label="Select business profile"
                data-testid="admin-business-select"
                value={draftStore.activeBusinessId}
                onChange={(e) => handleSelectBusiness(e.target.value)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none max-w-[155px] sm:max-w-[200px]"
              >
                {businessList.map((biz) => (
                  <option key={biz.businessId} value={biz.businessId}>
                    {biz.businessName}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              data-testid="admin-cancel-btn"
              disabled={!hasUnsavedChanges}
              onClick={handleCancel}
              className="h-8 sm:h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              data-testid="admin-save-btn"
              onClick={handleSave}
              className="h-8 sm:h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {hasUnsavedChanges ? (
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{hasUnsavedChanges ? 'Save Changes' : 'Saved'}</span>
            </button>
          </div>
        </div>

        {/* 5-Page Admin Navigation Tabs */}
        <div className="border-t border-slate-100 bg-slate-50/80">
          <div className="max-w-[1600px] mx-auto px-3 sm:px-5 py-1.5 overflow-x-auto">
            <nav
              aria-label="Admin invoice and device settings sections"
              className="flex items-center gap-1 min-w-max"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`admin-nav-${item.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                      item.desktopOnly ? 'hidden lg:flex' : 'flex'
                    } ${
                      active
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden md:inline">{item.label}</span>
                    <span className="md:hidden">{item.shortLabel}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      {/* Mobile Settings / Preview Switcher (Settings first, Preview in separate tab) */}
      <div className="lg:hidden sticky top-[98px] z-20 bg-[#F6F7F9] px-3 pt-2.5 pb-1">
        <div className="grid grid-cols-2 gap-1 p-1 bg-white border border-slate-200 rounded-xl">
          <button
            type="button"
            data-testid="admin-mobile-tab-settings"
            onClick={() => setMobilePane('settings')}
            className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              mobilePane === 'settings'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            data-testid="admin-mobile-tab-preview"
            onClick={() => setMobilePane('preview')}
            className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              mobilePane === 'preview'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Live Preview</span>
          </button>
        </div>
      </div>

      {/* Main Content Grid: Desktop side-by-side Settings + Live Preview */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-5 py-3 sm:py-4">
        {statusNotice && (
          <div
            role="status"
            aria-live="polite"
            data-testid="admin-status-notice"
            className="mb-3 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-medium flex items-center justify-between gap-2"
          >
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss message"
              className="text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Column: Active Settings Page */}
          <section
            className={`lg:col-span-7 min-w-0 ${
              mobilePane === 'preview' ? 'hidden lg:block' : 'block'
            }`}
          >
            {activeTab === 'presets' && (
              <BusinessPresetSettingsPage
                business={activeConfig}
                onUpdateFeatureFlags={(patch) =>
                  updateActiveBusiness((prev) => ({
                    ...prev,
                    featureFlags: {
                      ...prev.featureFlags,
                      ...patch,
                    },
                  }))
                }
              />
            )}

            {activeTab === 'templates' && (
              <InvoiceTemplateSettings
                config={activeConfig}
                previewFormat={previewFormat}
                previewLanguage={previewLanguage}
                onPreviewFormatChange={setPreviewFormat}
                onPreviewLanguageChange={setPreviewLanguage}
                onUpdateConfig={updateActiveBusiness}
                onRequestReset={(scope) => setResetScope(scope)}
              />
            )}

            {activeTab === 'printer' && (
              <PrinterSettingsPage
                config={activeConfig}
                capabilities={capabilities}
                onUpdateConfig={updateActiveBusiness}
                onPreviewFormatChange={setPreviewFormat}
                onPrintTest={handlePrintNow}
                onOpenPrintPreview={() => setPreviewModalOpen(true)}
              />
            )}

            {activeTab === 'whatsapp' && (
              <WhatsAppSettingsPage
                config={activeConfig}
                sampleInvoice={sampleInvoice}
                capabilities={capabilities}
                onUpdateConfig={updateActiveBusiness}
                onPreviewFormatChange={setPreviewFormat}
                onPreviewLanguageChange={setPreviewLanguage}
                onSharePdf={handleSharePdf}
                onDownloadPdf={handleDownloadPdf}
                isExportingPdf={isExportingPdf}
              />
            )}

            {activeTab === 'pdf' && (
              <PdfDocumentSettingsPage
                config={activeConfig}
                capabilities={capabilities}
                previewLanguage={previewLanguage}
                onUpdateConfig={updateActiveBusiness}
                onPreviewFormatChange={setPreviewFormat}
                onOpenPreviewModal={() => setPreviewModalOpen(true)}
                onDownloadPdf={handleDownloadPdf}
                onSharePdf={handleSharePdf}
                isExportingPdf={isExportingPdf}
              />
            )}

            {activeTab === 'device' && (
              <DeviceSettingsPage
                config={activeConfig}
                capabilities={capabilities}
                onUpdateConfig={updateActiveBusiness}
                hybridStatus={hybridStatus}
                pendingSyncCount={pendingSyncCount}
                unresolvedConflictCount={unresolvedConflictCount}
                onOpenHybridManager={onOpenHybridManager}
                onBackupImported={onBackupImported}
              />
            )}

            {activeTab === 'shortcuts' && (
              <ShortcutsSettingsPage
                shortcuts={desktopShortcuts ?? getDefaultDesktopShortcuts()}
                onChangeShortcuts={(next) => {
                  onChangeDesktopShortcuts?.(next);
                  flashNotice('Saved desktop keyboard shortcuts for this device.');
                }}
              />
            )}
          </section>

          {/* Right Column: Live Invoice Preview */}
          <aside
            aria-label="Live invoice preview"
            className={`lg:col-span-5 lg:sticky lg:top-[112px] min-w-0 ${
              mobilePane === 'settings' ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              {/* Preview Toolbar */}
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">Live Preview</span>
                    <span
                      data-testid="sample-preview-badge"
                      className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold"
                    >
                      Sample Preview Data
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handlePrintNow}
                      title="Browser Print"
                      className="h-7 px-2 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3 h-3" aria-hidden="true" />
                      <span>Print</span>
                    </button>
                    <button
                      type="button"
                      disabled={isExportingPdf}
                      onClick={() => handleDownloadPdf(previewFormat, previewLanguage)}
                      title="Download Sample PDF"
                      className="h-7 px-2 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      <span>PDF</span>
                    </button>
                  </div>
                </div>

                {/* Quick Format & Language Preview Toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70">
                    {(
                      [
                        { id: 'a4', label: 'A4' },
                        { id: 'thermal80', label: '80mm' },
                        { id: 'thermal58', label: '58mm' },
                      ] as { id: InvoiceFormat; label: string }[]
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        data-testid={`preview-switch-${f.id}`}
                        onClick={() => setPreviewFormat(f.id)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                          previewFormat === f.id
                            ? 'bg-white text-blue-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70">
                    {(
                      [
                        { id: 'en', label: 'EN' },
                        { id: 'ta', label: 'தமிழ்' },
                      ] as { id: InvoiceLanguage; label: string }[]
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        data-testid={`preview-lang-${l.id}`}
                        onClick={() => setPreviewLanguage(l.id)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                          previewLanguage === l.id
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Scrollable Preview Surface */}
              <div className="p-3 sm:p-4 bg-slate-100/80 max-h-[calc(100vh-230px)] overflow-y-auto ks-scroll-y">
                <InvoiceDocumentPreview
                  config={activeConfig}
                  invoice={sampleInvoice}
                  format={previewFormat}
                  language={previewLanguage}
                  printableId={!previewModalOpen ? 'ks-admin-print-area' : undefined}
                />
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* Reset Template Confirmation Dialog */}
      {resetScope && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-confirm-title"
          data-testid="reset-confirm-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm shadow-xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 id="reset-confirm-title" className="text-sm font-bold text-slate-900">
                  Reset {resetScope === 'all' ? 'All Templates' : getFormatLabel(resetScope)}?
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  This will restore header, body, and footer fields for{' '}
                  <strong>{activeConfig.businessName}</strong> back to factory defaults. Other
                  business profiles will not be affected.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                data-testid="reset-cancel-btn"
                onClick={() => setResetScope(null)}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="reset-confirm-btn"
                onClick={handleConfirmReset}
                className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pre-Share / Full Invoice Print Preview Modal */}
      {previewModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-preview-modal-title"
          data-testid="admin-preview-modal"
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 id="admin-preview-modal-title" className="text-sm font-bold text-slate-900">
                  Invoice Print &amp; PDF Preview ({getFormatLabel(previewFormat)})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Sample preview data — verify layout and Tamil/English typography before printing
                  or sharing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                aria-label="Close preview modal"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-4 sm:p-6 bg-slate-100 overflow-y-auto ks-scroll-y flex-1">
              <InvoiceDocumentPreview
                config={activeConfig}
                invoice={sampleInvoice}
                format={previewFormat}
                language={previewLanguage}
                printableId="ks-admin-print-area"
              />
            </div>

            <div className="px-4 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handlePrintNow}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Print Now</span>
              </button>
              <button
                type="button"
                disabled={isExportingPdf}
                onClick={() => handleDownloadPdf(previewFormat, previewLanguage)}
                className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                disabled={isExportingPdf}
                onClick={() =>
                  handleSharePdf(
                    previewFormat,
                    previewLanguage,
                    `Invoice ${sampleInvoice.invoiceNumber} from ${activeConfig.businessName}`,
                  )
                }
                className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Share PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
