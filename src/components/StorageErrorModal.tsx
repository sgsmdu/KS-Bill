import React, { useState } from 'react';
import { AlertTriangle, Download, RefreshCw, Settings } from 'lucide-react';
import { StoragePersistenceError } from '../repositories/types';

interface StorageErrorModalProps {
  error: StoragePersistenceError;
  onRetry: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onOpenStorageSettings?: () => void;
}

/**
 * Blocking "Not saved" dialog shown whenever IndexedDB persistence fails.
 * Keeps all in-memory UI state intact and offers immediate Retry or JSON Backup Export.
 */
export const StorageErrorModal: React.FC<StorageErrorModalProps> = ({
  error,
  onRetry,
  onExportBackup,
  onOpenStorageSettings,
}) => {
  const [isRetrying, setIsRetrying] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);

  const handleRetry = async () => {
    setIsRetrying(true);
    setRetryFeedback(null);
    try {
      await onRetry();
    } catch (err) {
      setRetryFeedback(
        err instanceof Error
          ? err.message
          : 'Retry failed. Please export a JSON backup before closing this tab.',
      );
    } finally {
      setIsRetrying(false);
    }
  };

  const handleExport = async () => {
    setIsExporting(true);
    setRetryFeedback(null);
    try {
      await onExportBackup();
      setRetryFeedback('Backup JSON downloaded. Keep it safe until storage space is freed.');
    } catch (err) {
      setRetryFeedback(
        err instanceof Error ? err.message : 'Unable to download backup file.',
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="storage-error-title"
      data-testid="storage-error-blocking-modal"
      className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white border-2 border-red-300 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
        <div className="bg-red-600 text-white px-5 py-4 flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 id="storage-error-title" className="text-base font-bold leading-snug">
              Not Saved — Storage Error / சேமிக்கப்படவில்லை
            </h2>
            <p className="text-xs text-red-100 mt-0.5">
              Your latest change could not be saved to device storage (IndexedDB).
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-900 space-y-1">
            <div className="font-semibold">
              Operation: <span className="font-mono">{error.operation}</span>
            </div>
            <div data-testid="storage-error-message" className="break-words">
              {error.message}
            </div>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed">
            <strong>Your current screen data is still safe in memory</strong> and has not been
            cleared. Free up browser/device storage, then click <strong>Retry Save</strong>, or
            download a <strong>JSON Backup</strong> now so no bill or stock record is lost.
          </p>

          {retryFeedback && (
            <div
              role="status"
              className="rounded-lg bg-slate-100 border border-slate-200 px-3 py-2 text-xs text-slate-800"
            >
              {retryFeedback}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              data-testid="storage-error-retry-btn"
              disabled={isRetrying}
              onClick={handleRetry}
              className="flex-1 h-10 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>{isRetrying ? 'Retrying...' : 'Retry Save / மீண்டும் சேமி'}</span>
            </button>

            <button
              type="button"
              data-testid="storage-error-export-btn"
              disabled={isExporting}
              onClick={handleExport}
              className="flex-1 h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{isExporting ? 'Exporting...' : 'Export Backup JSON'}</span>
            </button>
          </div>

          {onOpenStorageSettings && (
            <button
              type="button"
              data-testid="storage-error-open-settings-btn"
              onClick={onOpenStorageSettings}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Open Admin Storage &amp; Backup Settings</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
