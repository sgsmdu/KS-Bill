/**
 * Money & UUID utilities.
 * All money persisted in repository storage is stored strictly as integer paise
 * (1 INR = 100 paise) and converted cleanly at the repository boundary.
 */

export function rupeesToPaise(rupees: number): number {
  const safe = Number.isFinite(rupees) ? rupees : 0;
  return Math.round((safe + Number.EPSILON) * 100);
}

export function paiseToRupees(paise: number): number {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  return safe / 100;
}

export function formatPaise(paise: number): string {
  const rupees = paiseToRupees(paise);
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Generates an RFC4122 v4 UUID suitable for browser and Node test runtimes.
 */
export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
