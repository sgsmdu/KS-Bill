/**
 * Salted Web Crypto (SHA-256) PIN/Password helpers for local Table Servant
 * and Kitchen Master sub-accounts.
 * Uses `${salt}:${pin}` over standard FIPS 180-4 SHA-256 so both async Web Crypto
 * (`crypto.subtle.digest`) and synchronous verification produce identical digests
 * without storing plain-text secrets in localStorage.
 */
import { computeSha256Hex } from './databaseBackup';
import { generateUuid } from './money';

export function generateStaffPinSalt(): string {
  try {
    const g = globalThis as { crypto?: Crypto };
    if (g.crypto?.getRandomValues) {
      const bytes = new Uint8Array(16);
      g.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fallback below
  }
  return generateUuid().replace(/-/g, '');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Synchronous salted SHA-256 hash matching `crypto.subtle.digest('SHA-256', ...)`.
 */
export function hashStaffPinSync(pinOrPassword: string, salt: string): string {
  const cleanSalt = salt.trim();
  return `sha256$${cleanSalt}$${computeSha256Hex(`${cleanSalt}:${pinOrPassword}`)}`;
}

/**
 * Async Web Crypto API salted SHA-256 hash (`globalThis.crypto.subtle.digest`).
 * Falls back cleanly to `hashStaffPinSync` if `crypto.subtle` is unavailable in an environment.
 */
export async function hashStaffPinWebCrypto(
  pinOrPassword: string,
  salt: string,
): Promise<string> {
  const cleanSalt = salt.trim();
  try {
    const g = globalThis as { crypto?: Crypto };
    if (g.crypto?.subtle && typeof TextEncoder !== 'undefined') {
      const payload = new TextEncoder().encode(`${cleanSalt}:${pinOrPassword}`);
      const digest = await g.crypto.subtle.digest('SHA-256', payload);
      const hex = Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
      return `sha256$${cleanSalt}$${hex}`;
    }
  } catch {
    // Fallback below
  }
  return hashStaffPinSync(pinOrPassword, cleanSalt);
}

export function createSaltedPinHashRecord(pinOrPassword: string): {
  pinSalt: string;
  pinHash: string;
} {
  const pinSalt = generateStaffPinSalt();
  return {
    pinSalt,
    pinHash: hashStaffPinSync(pinOrPassword, pinSalt),
  };
}

export function verifyStaffPinSync(
  pinOrPassword: string,
  stored: { pinSalt?: string; pinHash?: string; pinOrPassword?: string },
): boolean {
  if (stored.pinSalt && stored.pinHash) {
    const computed = hashStaffPinSync(pinOrPassword, stored.pinSalt);
    return timingSafeHexEqual(computed, stored.pinHash);
  }
  if (stored.pinOrPassword) {
    return timingSafeHexEqual(pinOrPassword, stored.pinOrPassword);
  }
  return false;
}

export async function verifyStaffPinWebCrypto(
  pinOrPassword: string,
  stored: { pinSalt?: string; pinHash?: string; pinOrPassword?: string },
): Promise<boolean> {
  if (stored.pinSalt && stored.pinHash) {
    const computed = await hashStaffPinWebCrypto(pinOrPassword, stored.pinSalt);
    return timingSafeHexEqual(computed, stored.pinHash);
  }
  if (stored.pinOrPassword) {
    return timingSafeHexEqual(pinOrPassword, stored.pinOrPassword);
  }
  return false;
}
