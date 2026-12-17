import {
  MoneyFlowBusinessBucket,
} from '../types/moneyFlow';
import {
  createDefaultMoneyFlowBucket,
  getDefaultBankAccountId,
  getDefaultCashAccountId,
  getDefaultOfficeExpenseCategoryId,
} from '../utils/moneyFlowLogic';

export interface MoneyFlowStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const MONEY_FLOW_BUCKET_KEY_PREFIX = 'ks_billing_money_flow_v1';

export function loadMoneyFlowBucket(
  businessId: string,
  storage?: MoneyFlowStorageLike,
): MoneyFlowBusinessBucket {
  const defaults = createDefaultMoneyFlowBucket(businessId);
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(`${MONEY_FLOW_BUCKET_KEY_PREFIX}:${businessId}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<MoneyFlowBusinessBucket>;

    const accounts =
      Array.isArray(parsed.accounts) && parsed.accounts.length > 0
        ? parsed.accounts
            .filter((a) => !a.businessId || a.businessId === businessId)
            .map((a) => ({ ...a, businessId }))
        : defaults.accounts;

    // Ensure at least 1 Cash account and 1 Office Expense default exist
    const hasCash = accounts.some((a) => a.type === 'cash');
    const finalAccounts = hasCash
      ? accounts
      : [
          accounts.find((a) => a.id === getDefaultCashAccountId(businessId)) ??
            defaults.accounts[0],
          ...accounts,
        ];

    const mappings =
      Array.isArray(parsed.mappings) && parsed.mappings.length > 0
        ? parsed.mappings
            .filter((m) => !m.businessId || m.businessId === businessId)
            .map((m) => ({ ...m, businessId }))
        : defaults.mappings;

    const rawCategories = Array.isArray(parsed.categories)
      ? parsed.categories
          .filter((c) => !c.businessId || c.businessId === businessId)
          .map((c) => ({ ...c, businessId }))
      : [];
    const hasOffice = rawCategories.some(
      (c) =>
        c.id === getDefaultOfficeExpenseCategoryId(businessId) ||
        c.name.trim().toLowerCase() === 'office expense',
    );
    const categories = hasOffice
      ? rawCategories
      : [defaults.categories[0], ...rawCategories];

    const entries = Array.isArray(parsed.entries)
      ? parsed.entries
          .filter((e) => !e.businessId || e.businessId === businessId)
          .map((e) => ({ ...e, businessId }))
      : [];

    const auditLogs = Array.isArray(parsed.auditLogs)
      ? parsed.auditLogs
          .filter((a) => !a.businessId || a.businessId === businessId)
          .map((a) => ({ ...a, businessId }))
      : [];

    // Ensure default bank account exists if mappings still point to it and nothing replaced it
    const hasBank = finalAccounts.some((a) => a.type === 'bank');
    if (!hasBank) {
      finalAccounts.push({
        ...defaults.accounts[1],
        id: getDefaultBankAccountId(businessId),
      });
    }

    return {
      businessId,
      accounts: finalAccounts,
      mappings,
      categories,
      entries,
      auditLogs,
    };
  } catch {
    return defaults;
  }
}

export function saveMoneyFlowBucket(
  businessId: string,
  bucket: MoneyFlowBusinessBucket,
  storage?: MoneyFlowStorageLike,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const scoped: MoneyFlowBusinessBucket = {
      businessId,
      accounts: bucket.accounts.map((a) => ({ ...a, businessId })),
      mappings: bucket.mappings.map((m) => ({ ...m, businessId })),
      categories: bucket.categories.map((c) => ({ ...c, businessId })),
      entries: bucket.entries.map((e) => ({ ...e, businessId })),
      auditLogs: bucket.auditLogs.map((a) => ({ ...a, businessId })),
    };
    store?.setItem(`${MONEY_FLOW_BUCKET_KEY_PREFIX}:${businessId}`, JSON.stringify(scoped));
  } catch {
    // Ignore storage quota / SSR errors
  }
}
