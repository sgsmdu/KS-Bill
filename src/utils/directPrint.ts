import { BusinessInvoiceConfig, InvoiceFormat } from '../types/adminSettings';
import { KotBusinessBucket } from '../types/kot';
import { StorageLike } from '../services/platformStore';

export const DIRECT_PRINT_PREFS_PREFIX = 'ks_billing_direct_print_v1';

export interface LocalDirectPrintPrefs {
  businessId: string;
  counterPrinterName: string;
  directPrintEnabled: boolean;
  stationPrinters: Record<string, string>;
}

export interface DirectPrintTransport {
  printSilent?: (params: {
    printerName: string;
    content: string;
    target: 'counter' | 'kitchen_station';
  }) => boolean;
  browserPrint?: () => void;
}

export interface DirectPrintResult {
  ok: boolean;
  printed: boolean;
  bypassedPreview: boolean;
  printerName: string;
  error?: string;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadDirectPrintPrefs(
  businessId: string,
  config?: BusinessInvoiceConfig,
  kotBucket?: KotBusinessBucket,
  storage?: StorageLike,
): LocalDirectPrintPrefs {
  const defaultCounter =
    config?.printer.counterPrinterName ||
    config?.printer.defaultDevicePrinter ||
    (config?.defaultFormat === 'a4'
      ? config.printer.a4Printer
      : config?.defaultFormat === 'thermal58'
        ? config.printer.thermal58Printer
        : config?.printer.thermal80Printer) ||
    'System Print Dialog (80mm Roll)';
  const fallback: LocalDirectPrintPrefs = {
    businessId,
    counterPrinterName: defaultCounter,
    directPrintEnabled: Boolean(config?.printer.directPrintEnabled),
    stationPrinters: { ...(kotBucket?.settings.stationPrinters ?? {}) },
  };
  const store = storage ?? getDefaultStorage();
  if (!store) return fallback;
  try {
    const raw = store.getItem(`${DIRECT_PRINT_PREFS_PREFIX}:${businessId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LocalDirectPrintPrefs>;
    return {
      businessId,
      counterPrinterName:
        typeof parsed.counterPrinterName === 'string' && parsed.counterPrinterName.trim()
          ? parsed.counterPrinterName
          : fallback.counterPrinterName,
      directPrintEnabled:
        typeof parsed.directPrintEnabled === 'boolean'
          ? parsed.directPrintEnabled
          : fallback.directPrintEnabled,
      stationPrinters:
        parsed.stationPrinters && typeof parsed.stationPrinters === 'object'
          ? { ...fallback.stationPrinters, ...parsed.stationPrinters }
          : fallback.stationPrinters,
    };
  } catch {
    return fallback;
  }
}

export function saveDirectPrintPrefs(
  businessId: string,
  prefs: LocalDirectPrintPrefs,
  storage?: StorageLike,
): void {
  const store = storage ?? getDefaultStorage();
  if (!store) return;
  try {
    store.setItem(
      `${DIRECT_PRINT_PREFS_PREFIX}:${businessId}`,
      JSON.stringify({ ...prefs, businessId }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveCounterPrinterName(
  config: BusinessInvoiceConfig,
  formatOverride?: InvoiceFormat,
): string {
  const fmt = formatOverride ?? config.defaultFormat;
  if (config.printer.counterPrinterName?.trim()) {
    return config.printer.counterPrinterName.trim();
  }
  if (config.printer.defaultDevicePrinter?.trim()) {
    return config.printer.defaultDevicePrinter.trim();
  }
  if (fmt === 'a4') return config.printer.a4Printer;
  if (fmt === 'thermal58') return config.printer.thermal58Printer;
  return config.printer.thermal80Printer;
}

/**
 * Triggers direct click-to-print for counter receipts or kitchen station KOTs:
 * - Returns clear error when printer is unmapped/empty.
 * - Uses silent hardware/desktop transport when available & enabled (bypassing print dialog).
 * - Falls back safely to browser print (`try/catch`, never crashes billing flows).
 */
export function triggerDirectPrint(params: {
  target: 'counter' | 'kitchen_station';
  printerName?: string;
  content: string;
  directPrintEnabled?: boolean;
  transport?: DirectPrintTransport;
}): DirectPrintResult {
  const printerName = (params.printerName || '').trim();
  if (!printerName || printerName.toLowerCase() === 'unmapped') {
    return {
      ok: false,
      printed: false,
      bypassedPreview: false,
      printerName: '',
      error: `Printer is not mapped for ${
        params.target === 'counter' ? 'Counter' : 'Kitchen Station'
      }. Bind a printer in Shop Settings.`,
    };
  }

  const globalSilent =
    typeof window !== 'undefined'
      ? (
          window as unknown as {
            ksDirectPrint?: DirectPrintTransport['printSilent'];
          }
        ).ksDirectPrint
      : undefined;
  const silentFn = params.transport?.printSilent ?? globalSilent;

  if (params.directPrintEnabled !== false && typeof silentFn === 'function') {
    try {
      const ok = silentFn({
        printerName,
        content: params.content,
        target: params.target,
      });
      if (ok) {
        return {
          ok: true,
          printed: true,
          bypassedPreview: true,
          printerName,
        };
      }
    } catch {
      // Fall through safely to browser fallback below
    }
  }

  const printFn =
    params.transport?.browserPrint ??
    (typeof window !== 'undefined' && typeof window.print === 'function'
      ? () => window.print()
      : undefined);

  if (!printFn) {
    return {
      ok: false,
      printed: false,
      bypassedPreview: false,
      printerName,
      error: `Direct print unavailable for "${printerName}" in this environment.`,
    };
  }

  try {
    printFn();
    return {
      ok: true,
      printed: true,
      bypassedPreview: false,
      printerName,
    };
  } catch (err) {
    return {
      ok: false,
      printed: false,
      bypassedPreview: false,
      printerName,
      error:
        err instanceof Error
          ? err.message
          : `Print failed for "${printerName}".`,
    };
  }
}
