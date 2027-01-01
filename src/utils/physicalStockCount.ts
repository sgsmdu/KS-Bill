/**
 * Pure whole-integer helpers for Physical Stock Count inputs.
 * Ensures Counted Qty always uses step="1" integer progression (1 -> 2 -> 3 and 3 -> 2 -> 1).
 */

export function sanitizeIntegerCountInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-') return trimmed;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return trimmed.replace(/[^\d-]/g, '');
  }
  return String(Math.trunc(parsed));
}

export function stepIntegerCountValue(
  currentRaw: string,
  delta: 1 | -1,
  fallbackStock = 0,
): string {
  const parsed = Number(currentRaw.trim());
  const base = Number.isFinite(parsed) && currentRaw.trim() !== '' ? Math.round(parsed) : Math.round(fallbackStock);
  return String(base + delta);
}

export function parseIntegerCountValue(raw: string, fallback = 0): number {
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || raw.trim() === '') {
    return Math.round(fallback);
  }
  return Math.trunc(parsed);
}
