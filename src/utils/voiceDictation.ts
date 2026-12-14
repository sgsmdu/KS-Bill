import { Product } from '../types/billing';
import { VoiceMatchedLine } from '../types/voice';

export const DEFAULT_DICTATION_DEBOUNCE_MS = 600;
export const DICTATION_PLACEHOLDER = 'Tap the keyboard mic and speak, e.g. laptop 2 cctv 3';

export type DictationChipKind = 'matched' | 'pick_one' | 'not_found' | 'set_qty';

export function getDictationChipKind(line: VoiceMatchedLine): DictationChipKind {
  if (line.status === 'matched') return 'matched';
  if (line.status === 'ambiguous') return 'pick_one';
  if (line.status === 'needs_qty') return 'set_qty';
  return 'not_found';
}

export function getDictationChipLabel(line: VoiceMatchedLine): string {
  switch (getDictationChipKind(line)) {
    case 'matched':
      return 'Matched';
    case 'pick_one':
      return 'Pick one';
    case 'set_qty':
      return 'Set qty';
    case 'not_found':
    default:
      return 'Not found';
  }
}

/**
 * Resolves an ambiguous or unknown dictation line to a user-chosen product.
 * Defaults quantity to 1 if missing; never modifies the cart directly.
 */
export function applyDictationCandidatePick(
  lines: VoiceMatchedLine[],
  lineId: string,
  product: Product,
): VoiceMatchedLine[] {
  return lines.map((line) =>
    line.id === lineId
      ? {
          ...line,
          matchedProduct: product,
          quantity: line.quantity && line.quantity > 0 ? line.quantity : 1,
          status: 'matched' as const,
        }
      : line,
  );
}

/**
 * Updates the editable quantity on a parsed dictation chip line.
 * Invalid / empty quantities mark the line as `needs_qty` so it cannot be
 * accidentally added until corrected.
 */
export function applyDictationQtyEdit(
  lines: VoiceMatchedLine[],
  lineId: string,
  nextQty: number | null,
): VoiceMatchedLine[] {
  return lines.map((line) => {
    if (line.id !== lineId) return line;
    const validQty =
      nextQty !== null && Number.isFinite(nextQty) && nextQty > 0 ? nextQty : null;
    return {
      ...line,
      quantity: validQty,
      status:
        line.matchedProduct && validQty !== null
          ? 'matched'
          : line.matchedProduct
            ? 'needs_qty'
            : line.status,
    };
  });
}

/**
 * Returns ONLY fully confirmed lines (`matched` + resolved product + positive qty).
 * Ambiguous (`pick_one`), `not_found`, and `needs_qty` lines are strictly excluded.
 */
export function getConfirmedDictationEntries(
  lines: VoiceMatchedLine[],
): { product: Product; qty: number }[] {
  return lines
    .filter(
      (line): line is VoiceMatchedLine & { matchedProduct: Product; quantity: number } =>
        line.status === 'matched' &&
        Boolean(line.matchedProduct) &&
        typeof line.quantity === 'number' &&
        line.quantity > 0,
    )
    .map((line) => ({
      product: line.matchedProduct,
      qty: line.quantity,
    }));
}

export interface DebouncedDictationParserOptions {
  delayMs?: number;
  onParse: (cleanText: string) => void;
  onClear?: () => void;
}

export interface DebouncedDictationParser {
  schedule: (rawText: string) => void;
  flushNow: (rawText: string) => void;
  cancel: () => void;
  hasPending: () => boolean;
}

/**
 * Live-parsing scheduler for keyboard dictation textareas.
 * - Debounces typing / incremental dictation bursts (default 600ms)
 * - Supports immediate flush on Enter key
 * - Clears state immediately if input becomes empty
 */
export function createDebouncedDictationParser(
  options: DebouncedDictationParserOptions,
): DebouncedDictationParser {
  const delayMs = options.delayMs ?? DEFAULT_DICTATION_DEBOUNCE_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = (rawText: string) => {
    cancel();
    const clean = rawText.trim();
    if (!clean) {
      options.onClear?.();
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      options.onParse(clean);
    }, delayMs);
  };

  const flushNow = (rawText: string) => {
    cancel();
    const clean = rawText.trim();
    if (!clean) {
      options.onClear?.();
      return;
    }
    options.onParse(clean);
  };

  return {
    schedule,
    flushNow,
    cancel,
    hasPending: () => timer !== null,
  };
}
