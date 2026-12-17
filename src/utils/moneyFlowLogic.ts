import { jsPDF } from 'jspdf';
import { CompletedBill } from '../types/billing';
import { CustomerLedgerEntry } from '../types/directory';
import { PurchaseBill } from '../types/inventory';
import {
  AccountBalanceSummary,
  AccountStatementResult,
  AccountStatementRow,
  CashFlowPeriodSummary,
  ExpenseCategoryNode,
  ExpenseCategorySummary,
  ManualMoneyFlowEntry,
  ManualMoneyFlowEntryType,
  MoneyFlowAccount,
  MoneyFlowAuditEntry,
  MoneyFlowBusinessBucket,
  MoneyFlowDashboardSummary,
  MoneyFlowLedgerRow,
  MoneyFlowPaymentMode,
  PaymentModeMappingRule,
} from '../types/moneyFlow';
import { roundMoney } from './inventoryLogic';
import { downloadPdfBlob } from './invoicePdf';
import { toIsoDateOnly } from './licenceLogic';
import { generateUuid } from './money';

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

export const MONEY_FLOW_PAYMENT_MODES: readonly MoneyFlowPaymentMode[] = [
  'Cash',
  'UPI',
  'Card',
  'Bank',
] as const;

export function extractMoneyFlowDateOnly(
  rawDate: string | undefined,
  fallback: Date = new Date(),
): string {
  const trimmed = (rawDate || '').trim();
  if (!trimmed) return toIsoDateOnly(fallback);
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  if (/^today/i.test(trimmed)) {
    return toIsoDateOnly(fallback);
  }
  const m = trimmed.match(/(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/);
  if (m) {
    const day = m[1].padStart(2, '0');
    const monthNum = MONTH_INDEX[m[2].toLowerCase()];
    if (monthNum !== undefined) {
      return `${m[3]}-${String(monthNum + 1).padStart(2, '0')}-${day}`;
    }
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return toIsoDateOnly(parsed);
  }
  return toIsoDateOnly(fallback);
}

export function normalizeToMoneyFlowMode(
  rawMode: string | undefined,
): MoneyFlowPaymentMode | null {
  const cleaned = (rawMode || '').trim().toLowerCase();
  if (!cleaned || cleaned === 'credit') return null;
  if (cleaned === 'cash') return 'Cash';
  if (cleaned === 'upi' || cleaned.includes('qr')) return 'UPI';
  if (cleaned === 'card' || cleaned.includes('pos')) return 'Card';
  if (
    cleaned === 'bank' ||
    cleaned.includes('bank') ||
    cleaned === 'cheque' ||
    cleaned === 'neft' ||
    cleaned === 'rtgs' ||
    cleaned === 'imps'
  ) {
    return 'Bank';
  }
  if (cleaned === 'split') return 'Cash';
  return 'Cash';
}

export function getDefaultCashAccountId(businessId: string): string {
  return `mf-acct-cash-${businessId}`;
}

export function getDefaultBankAccountId(businessId: string): string {
  return `mf-acct-bank-${businessId}`;
}

export function getDefaultOfficeExpenseCategoryId(businessId: string): string {
  return `mf-cat-office-${businessId}`;
}

export function createDefaultMoneyFlowBucket(
  businessId: string,
  referenceDate: Date = new Date(),
): MoneyFlowBusinessBucket {
  const nowIso = referenceDate.toISOString();
  const cashId = getDefaultCashAccountId(businessId);
  const bankId = getDefaultBankAccountId(businessId);
  const defaultEffectiveFrom = '2000-01-01';

  const accounts: MoneyFlowAccount[] = [
    {
      id: cashId,
      businessId,
      name: 'Cash Drawer',
      type: 'cash',
      openingBalance: 0,
      active: true,
      isDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: bankId,
      businessId,
      name: 'Primary Bank Account',
      type: 'bank',
      bankName: 'Primary Bank',
      openingBalance: 0,
      active: true,
      isDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const mappings: PaymentModeMappingRule[] = [
    {
      id: `mf-map-cash-${businessId}`,
      businessId,
      mode: 'Cash',
      accountId: cashId,
      effectiveFrom: defaultEffectiveFrom,
      createdAt: nowIso,
      createdBy: 'system',
      note: 'Default Cash -> Cash Drawer mapping',
    },
    {
      id: `mf-map-upi-${businessId}`,
      businessId,
      mode: 'UPI',
      accountId: bankId,
      effectiveFrom: defaultEffectiveFrom,
      createdAt: nowIso,
      createdBy: 'system',
      note: 'Default UPI -> Primary Bank mapping',
    },
    {
      id: `mf-map-card-${businessId}`,
      businessId,
      mode: 'Card',
      accountId: bankId,
      effectiveFrom: defaultEffectiveFrom,
      createdAt: nowIso,
      createdBy: 'system',
      note: 'Default Card -> Primary Bank mapping',
    },
    {
      id: `mf-map-bank-${businessId}`,
      businessId,
      mode: 'Bank',
      accountId: bankId,
      effectiveFrom: defaultEffectiveFrom,
      createdAt: nowIso,
      createdBy: 'system',
      note: 'Default Bank -> Primary Bank mapping',
    },
  ];

  const categories: ExpenseCategoryNode[] = [
    {
      id: getDefaultOfficeExpenseCategoryId(businessId),
      businessId,
      name: 'Office Expense',
      parentId: null,
      level: 1,
      active: true,
      isDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  return {
    businessId,
    accounts,
    mappings,
    categories,
    entries: [],
    auditLogs: [],
  };
}

function makeAudit(params: Omit<MoneyFlowAuditEntry, 'id' | 'timestamp'>): MoneyFlowAuditEntry {
  return {
    ...params,
    id: `mf-aud-${generateUuid().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
  };
}

export function addBankAccountToBucket(
  bucket: MoneyFlowBusinessBucket,
  input: {
    name: string;
    bankName?: string;
    accountLast4?: string;
    openingBalance: number;
    actor: string;
    reason?: string;
  },
): MoneyFlowBusinessBucket {
  const name = input.name.trim();
  if (!name) throw new Error('Account name is required.');
  if (!Number.isFinite(input.openingBalance) || input.openingBalance < 0) {
    throw new Error('Opening balance must be 0 or greater.');
  }
  const nowIso = new Date().toISOString();
  const account: MoneyFlowAccount = {
    id: `mf-acct-${generateUuid().slice(0, 8)}`,
    businessId: bucket.businessId,
    name,
    type: 'bank',
    bankName: input.bankName?.trim() || undefined,
    accountLast4: input.accountLast4?.trim().slice(-4) || undefined,
    openingBalance: roundMoney(input.openingBalance),
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const audit = makeAudit({
    businessId: bucket.businessId,
    entityType: 'account',
    entityId: account.id,
    action: 'Created',
    actor: input.actor,
    reason: (input.reason || '').trim() || 'Added bank account',
    summary: `Created bank account "${account.name}" with opening balance ₹${account.openingBalance.toFixed(2)}`,
  });
  return {
    ...bucket,
    accounts: [...bucket.accounts, account],
    auditLogs: [audit, ...bucket.auditLogs],
  };
}

export function updateAccountInBucket(
  bucket: MoneyFlowBusinessBucket,
  input: {
    accountId: string;
    name: string;
    bankName?: string;
    accountLast4?: string;
    openingBalance: number;
    active?: boolean;
    actor: string;
    reason: string;
  },
): MoneyFlowBusinessBucket {
  const existing = bucket.accounts.find((a) => a.id === input.accountId);
  if (!existing) throw new Error('Account not found.');
  const name = input.name.trim();
  if (!name) throw new Error('Account name is required.');
  if (!Number.isFinite(input.openingBalance) || input.openingBalance < 0) {
    throw new Error('Opening balance must be 0 or greater.');
  }
  const reason = input.reason.trim();
  if (!reason) throw new Error('Audit reason is required when modifying an account.');

  const nextOpening = roundMoney(input.openingBalance);
  const openingChanged = existing.openingBalance !== nextOpening;
  const nowIso = new Date().toISOString();

  const updated: MoneyFlowAccount = {
    ...existing,
    name,
    bankName: existing.type === 'bank' ? input.bankName?.trim() || undefined : undefined,
    accountLast4:
      existing.type === 'bank' ? input.accountLast4?.trim().slice(-4) || undefined : undefined,
    openingBalance: nextOpening,
    active: input.active ?? existing.active,
    updatedAt: nowIso,
  };

  const audit = makeAudit({
    businessId: bucket.businessId,
    entityType: 'account',
    entityId: existing.id,
    action: openingChanged ? 'OpeningBalanceChanged' : 'Updated',
    actor: input.actor,
    reason,
    summary: `Updated "${existing.name}" -> "${updated.name}", opening balance ₹${existing.openingBalance.toFixed(2)} -> ₹${updated.openingBalance.toFixed(2)}`,
  });

  return {
    ...bucket,
    accounts: bucket.accounts.map((a) => (a.id === existing.id ? updated : a)),
    auditLogs: [audit, ...bucket.auditLogs],
  };
}

/**
 * Adds a forward-only payment mode mapping rule effective from `effectiveFrom`.
 * Historical transactions prior to `effectiveFrom` continue resolving to prior rules.
 */
export function addPaymentModeMappingRule(
  bucket: MoneyFlowBusinessBucket,
  input: {
    mode: MoneyFlowPaymentMode;
    accountId: string;
    effectiveFrom: string;
    actor: string;
    note?: string;
  },
): MoneyFlowBusinessBucket {
  const effectiveFrom = (input.effectiveFrom || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
    throw new Error('Effective from date must be YYYY-MM-DD.');
  }
  const targetAccount = bucket.accounts.find((a) => a.id === input.accountId && a.active);
  if (!targetAccount) {
    throw new Error('Selected target account is missing or inactive.');
  }
  if (input.mode === 'Cash' && targetAccount.type !== 'cash') {
    throw new Error('Cash payment mode must map to a Cash account.');
  }
  if (input.mode !== 'Cash' && targetAccount.type !== 'bank') {
    throw new Error(`${input.mode} payment mode must map to a Bank account.`);
  }

  const nowIso = new Date().toISOString();
  const rule: PaymentModeMappingRule = {
    id: `mf-map-${generateUuid().slice(0, 8)}`,
    businessId: bucket.businessId,
    mode: input.mode,
    accountId: targetAccount.id,
    effectiveFrom,
    createdAt: nowIso,
    createdBy: input.actor,
    note: input.note?.trim() || undefined,
  };

  // Replace only if a rule already exists for the exact same (mode, effectiveFrom)
  const filtered = bucket.mappings.filter(
    (m) => !(m.mode === input.mode && m.effectiveFrom === effectiveFrom),
  );
  const nextMappings = [...filtered, rule].sort((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom) || a.createdAt.localeCompare(b.createdAt),
  );

  const audit = makeAudit({
    businessId: bucket.businessId,
    entityType: 'mapping',
    entityId: rule.id,
    action: 'MappingAdded',
    actor: input.actor,
    reason: input.note?.trim() || `Forward mapping effective ${effectiveFrom}`,
    summary: `Mapped ${input.mode} -> ${targetAccount.name} effective from ${effectiveFrom}`,
  });

  return {
    ...bucket,
    mappings: nextMappings,
    auditLogs: [audit, ...bucket.auditLogs],
  };
}

export function resolveAccountForPaymentMode(
  mode: MoneyFlowPaymentMode,
  txnDate: string,
  bucket: MoneyFlowBusinessBucket,
): MoneyFlowAccount {
  const modeRules = bucket.mappings
    .filter((m) => m.mode === mode)
    .sort(
      (a, b) =>
        a.effectiveFrom.localeCompare(b.effectiveFrom) ||
        a.createdAt.localeCompare(b.createdAt),
    );

  const eligible = modeRules.filter((m) => m.effectiveFrom <= txnDate);
  const pickedRule =
    eligible.length > 0 ? eligible[eligible.length - 1] : modeRules[0];

  if (pickedRule) {
    const matched = bucket.accounts.find((a) => a.id === pickedRule.accountId);
    if (matched) return matched;
  }

  // Fallback to default Cash or Primary Bank
  const fallback =
    mode === 'Cash'
      ? bucket.accounts.find((a) => a.type === 'cash')
      : bucket.accounts.find((a) => a.type === 'bank');
  return fallback ?? bucket.accounts[0];
}

export function getCategoryBreadcrumb(
  categories: ExpenseCategoryNode[],
  categoryId: string | undefined,
): string {
  if (!categoryId) return 'Uncategorized';
  const map = new Map(categories.map((c) => [c.id, c]));
  const parts: string[] = [];
  let cursor = map.get(categoryId);
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    parts.unshift(cursor.name);
    cursor = cursor.parentId ? map.get(cursor.parentId) : undefined;
  }
  return parts.length > 0 ? parts.join(' > ') : 'Uncategorized';
}

export function getTopLevelCategory(
  categories: ExpenseCategoryNode[],
  categoryId: string | undefined,
): ExpenseCategoryNode | null {
  if (!categoryId) return null;
  const map = new Map(categories.map((c) => [c.id, c]));
  let cursor = map.get(categoryId);
  const seen = new Set<string>();
  while (cursor && cursor.parentId && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    cursor = map.get(cursor.parentId);
  }
  return cursor ?? null;
}

export function createExpenseCategory(
  bucket: MoneyFlowBusinessBucket,
  input: {
    name: string;
    parentId: string | null;
    actor: string;
  },
): MoneyFlowBusinessBucket {
  const name = input.name.trim();
  if (!name) throw new Error('Category name is required.');

  let level: 1 | 2 | 3 = 1;
  if (input.parentId) {
    const parent = bucket.categories.find((c) => c.id === input.parentId);
    if (!parent) throw new Error('Parent category not found.');
    if (parent.level >= 3) {
      throw new Error(
        'Maximum nesting is 3 levels (Category > Subcategory > Sub-subcategory).',
      );
    }
    level = parent.level === 1 ? 2 : 3;
  }

  const duplicate = bucket.categories.find(
    (c) =>
      c.parentId === input.parentId &&
      c.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) {
    throw new Error(`"${name}" already exists under this level.`);
  }

  const nowIso = new Date().toISOString();
  const node: ExpenseCategoryNode = {
    id: `mf-cat-${generateUuid().slice(0, 8)}`,
    businessId: bucket.businessId,
    name,
    parentId: input.parentId,
    level,
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const nextCategories = [...bucket.categories, node];
  const audit = makeAudit({
    businessId: bucket.businessId,
    entityType: 'category',
    entityId: node.id,
    action: 'Created',
    actor: input.actor,
    reason: 'Created expense category',
    summary: `Added category level ${level}: ${getCategoryBreadcrumb(nextCategories, node.id)}`,
  });

  return {
    ...bucket,
    categories: nextCategories,
    auditLogs: [audit, ...bucket.auditLogs],
  };
}

export function updateExpenseCategory(
  bucket: MoneyFlowBusinessBucket,
  input: {
    categoryId: string;
    name: string;
    active?: boolean;
    actor: string;
    reason?: string;
  },
): MoneyFlowBusinessBucket {
  const existing = bucket.categories.find((c) => c.id === input.categoryId);
  if (!existing) throw new Error('Category not found.');
  const name = input.name.trim();
  if (!name) throw new Error('Category name is required.');

  const duplicate = bucket.categories.find(
    (c) =>
      c.id !== existing.id &&
      c.parentId === existing.parentId &&
      c.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) {
    throw new Error(`Sibling category "${name}" already exists.`);
  }

  const nextActive = input.active ?? existing.active;
  const nowIso = new Date().toISOString();
  const updated: ExpenseCategoryNode = {
    ...existing,
    name,
    active: nextActive,
    updatedAt: nowIso,
  };

  const action =
    nextActive === existing.active
      ? 'Updated'
      : nextActive
        ? 'Reactivated'
        : 'Deactivated';

  const audit = makeAudit({
    businessId: bucket.businessId,
    entityType: 'category',
    entityId: existing.id,
    action,
    actor: input.actor,
    reason: (input.reason || '').trim() || `Category ${action.toLowerCase()}`,
    summary: `Category "${existing.name}" -> "${updated.name}" (${nextActive ? 'Active' : 'Inactive'})`,
  });

  return {
    ...bucket,
    categories: bucket.categories.map((c) => (c.id === existing.id ? updated : c)),
    auditLogs: [audit, ...bucket.auditLogs],
  };
}

export function addManualMoneyFlowEntry(
  bucket: MoneyFlowBusinessBucket,
  input: {
    type: ManualMoneyFlowEntryType;
    date: string;
    amount: number;
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    partyOrSource?: string;
    note: string;
    attachmentName?: string;
    attachmentDataUrl?: string;
    actor: string;
  },
): MoneyFlowBusinessBucket {
  const date = (input.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Entry date must be YYYY-MM-DD.');
  }
  const amount = roundMoney(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  const fromAcc = bucket.accounts.find((a) => a.id === input.accountId && a.active);
  if (!fromAcc) {
    throw new Error('Selected account is missing or inactive.');
  }

  let toAccountId: string | undefined;
  if (input.type === 'transfer') {
    const toAcc = bucket.accounts.find((a) => a.id === input.toAccountId && a.active);
    if (!toAcc) throw new Error('Destination transfer account is required.');
    if (toAcc.id === fromAcc.id) {
      throw new Error('Source and destination accounts cannot be the same.');
    }
    toAccountId = toAcc.id;
  }

  let categoryId: string | undefined;
  if (input.type === 'expense') {
    const cat = bucket.categories.find((c) => c.id === input.categoryId && c.active);
    if (!cat) throw new Error('Active expense category is required.');
    categoryId = cat.id;
  }

  const nowIso = new Date().toISOString();
  const entry: ManualMoneyFlowEntry = {
    id: `mf-ent-${generateUuid().slice(0, 8)}`,
    businessId: bucket.businessId,
    type: input.type,
    date,
    amount,
    accountId: fromAcc.id,
    toAccountId,
    categoryId,
    partyOrSource: input.partyOrSource?.trim() || undefined,
    note: input.note.trim(),
    attachmentName: input.attachmentName?.trim() || undefined,
    attachmentDataUrl: input.attachmentDataUrl || undefined,
    status: 'Active',
    createdAt: nowIso,
    createdBy: input.actor,
  };

  const audit = makeAudit({
    businessId: bucket.businessId,
    entityType: 'entry',
    entityId: entry.id,
    action: 'Created',
    actor: input.actor,
    reason: 'Manual entry created',
    summary: `Created ${entry.type} ₹${entry.amount.toFixed(2)} on ${entry.date} (${fromAcc.name})`,
  });

  return {
    ...bucket,
    entries: [entry, ...bucket.entries],
    auditLogs: [audit, ...bucket.auditLogs],
  };
}

export function updateManualMoneyFlowEntry(
  bucket: MoneyFlowBusinessBucket,
  input: {
    entryId: string;
    date: string;
    amount: number;
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    partyOrSource?: string;
    note: string;
    attachmentName?: string;
    attachmentDataUrl?: string;
    actor: string;
    reason: string;
  },
): MoneyFlowBusinessBucket {
  const existing = bucket.entries.find((e) => e.id === input.entryId);
  if (!existing) throw new Error('Entry not found.');
  if (existing.status === 'Cancelled') {
    throw new Error('Cancelled entries cannot be edited.');
  }
  const reason = input.reason.trim();
  if (!reason) throw new Error('Edit reason is required for audit trail.');
  const amount = roundMoney(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date.trim())) {
    throw new Error('Valid YYYY-MM-DD date is required.');
  }
  const fromAcc = bucket.accounts.find((a) => a.id === input.accountId && a.active);
  if (!fromAcc) throw new Error('Selected account is missing or inactive.');

  let toAccountId: string | undefined;
  if (existing.type === 'transfer') {
    const toAcc = bucket.accounts.find((a) => a.id === input.toAccountId && a.active);
    if (!toAcc || toAcc.id === fromAcc.id) {
      throw new Error('Destination transfer account must be a different active account.');
    }
    toAccountId = toAcc.id;
  }

  let categoryId: string | undefined;
  if (existing.type === 'expense') {
    const cat = bucket.categories.find((c) => c.id === input.categoryId && c.active);
    if (!cat) throw new Error('Active expense category is required.');
    categoryId = cat.id;
  }

  const nowIso = new Date().toISOString();
  const updated: ManualMoneyFlowEntry = {
    ...existing,
    date: input.date.trim(),
    amount,
    accountId: fromAcc.id,
    toAccountId,
    categoryId,
    partyOrSource: input.partyOrSource?.trim() || undefined,
    note: input.note.trim(),
    attachmentName: input.attachmentName?.trim() || existing.attachmentName,
    attachmentDataUrl: input.attachmentDataUrl ?? existing.attachmentDataUrl,
    updatedAt: nowIso,
    updatedBy: input.actor,
    editReason: reason,
  };

  const audit = makeAudit({
    businessId: bucket.businessId,
    entityType: 'entry',
    entityId: existing.id,
    action: 'Updated',
    actor: input.actor,
    reason,
    summary: `Edited ${existing.type}: ₹${existing.amount.toFixed(2)} (${existing.date}) -> ₹${updated.amount.toFixed(2)} (${updated.date})`,
  });

  return {
    ...bucket,
    entries: bucket.entries.map((e) => (e.id === existing.id ? updated : e)),
    auditLogs: [audit, ...bucket.auditLogs],
  };
}

/**
 * Cancels a manual Money Flow entry while keeping the entry and writing an immutable audit log.
 * Hard deletes are never supported.
 */
export function cancelManualMoneyFlowEntry(
  bucket: MoneyFlowBusinessBucket,
  input: {
    entryId: string;
    actor: string;
    reason: string;
  },
): MoneyFlowBusinessBucket {
  const existing = bucket.entries.find((e) => e.id === input.entryId);
  if (!existing) throw new Error('Entry not found.');
  if (existing.status === 'Cancelled') {
    throw new Error('Entry is already cancelled.');
  }
  const reason = input.reason.trim();
  if (!reason) throw new Error('Cancellation reason is required.');

  const nowIso = new Date().toISOString();
  const cancelled: ManualMoneyFlowEntry = {
    ...existing,
    status: 'Cancelled',
    cancelledAt: nowIso,
    cancelledBy: input.actor,
    cancellationReason: reason,
  };

  const audit = makeAudit({
    businessId: bucket.businessId,
    entityType: 'entry',
    entityId: existing.id,
    action: 'Cancelled',
    actor: input.actor,
    reason,
    summary: `Cancelled ${existing.type} ₹${existing.amount.toFixed(2)} on ${existing.date}`,
  });

  return {
    ...bucket,
    entries: bucket.entries.map((e) => (e.id === existing.id ? cancelled : e)),
    auditLogs: [audit, ...bucket.auditLogs],
  };
}

/**
 * Derives live Sales Receipts & Purchase/Vendor Payments dynamically from existing
 * invoices / purchase bills / customer receipts and combines them with manual Money Flow entries.
 * Never copies invoice payment records into Money Flow storage.
 */
export function deriveMoneyFlowLedgerRows(params: {
  bucket: MoneyFlowBusinessBucket;
  invoices: CompletedBill[];
  purchaseBills: PurchaseBill[];
  customerLedger?: CustomerLedgerEntry[];
  referenceDate?: Date;
}): MoneyFlowLedgerRow[] {
  const {
    bucket,
    invoices,
    purchaseBills,
    customerLedger = [],
    referenceDate = new Date(),
  } = params;

  const accountMap = new Map(bucket.accounts.map((a) => [a.id, a]));
  const rows: MoneyFlowLedgerRow[] = [];

  // 1. Derived Sales Invoice Receipts (skip Cancelled, Returned, and Credit bills)
  for (const bill of invoices) {
    if (bill.businessId && bill.businessId !== bucket.businessId) continue;
    const status = bill.status ?? 'Confirmed';
    if (status === 'Cancelled' || status === 'Returned') continue;

    const mfMode = normalizeToMoneyFlowMode(bill.paymentMethod);
    if (!mfMode) continue;

    const grossBillTotal = bill.summary.grandTotal;
    const collected =
      bill.amountTendered > 0
        ? Math.min(grossBillTotal, bill.amountTendered)
        : grossBillTotal;
    const amount = roundMoney(collected);
    if (amount <= 0) continue;

    const date = extractMoneyFlowDateOnly(bill.createdAt, referenceDate);
    const targetAcc = resolveAccountForPaymentMode(mfMode, date, bucket);

    rows.push({
      id: `drv-inv-${bill.id || bill.invoiceNumber}`,
      businessId: bucket.businessId,
      date,
      sortTimestamp: `${date}T12:00:00.000Z`,
      kind: 'sales_receipt',
      sourceType: 'derived_invoice',
      sourceId: bill.id || bill.invoiceNumber,
      reference: bill.invoiceNumber,
      title: `Sales Receipt · ${bill.customer?.name || 'Cash Bill'}`,
      subtitle: `${bill.paymentMethod} -> ${targetAcc.name}`,
      paymentMode: bill.paymentMethod,
      accountId: targetAcc.id,
      inflow: amount,
      outflow: 0,
      amount,
      status: 'Active',
      note: bill.note || undefined,
      canEditCancel: false,
    });
  }

  // 2. Derived Customer Ledger Receipts (for settled credit invoices)
  for (const cl of customerLedger) {
    if (cl.businessId && cl.businessId !== bucket.businessId) continue;
    if (cl.status === 'Cancelled' || cl.type !== 'Payment Received') continue;
    const amount = roundMoney(cl.credit);
    if (amount <= 0) continue;

    const mfMode = normalizeToMoneyFlowMode(cl.paymentMode || 'Cash');
    if (!mfMode) continue;
    const date = extractMoneyFlowDateOnly(cl.date, referenceDate);
    const targetAcc = resolveAccountForPaymentMode(mfMode, date, bucket);

    rows.push({
      id: `drv-cl-${cl.id}`,
      businessId: bucket.businessId,
      date,
      sortTimestamp: `${date}T13:00:00.000Z`,
      kind: 'customer_receipt',
      sourceType: 'derived_customer_ledger',
      sourceId: cl.id,
      reference: cl.reference,
      title: `Customer Receipt`,
      subtitle: `${cl.paymentMode || 'Cash'} -> ${targetAcc.name}`,
      paymentMode: cl.paymentMode || 'Cash',
      accountId: targetAcc.id,
      inflow: amount,
      outflow: 0,
      amount,
      status: 'Active',
      note: cl.notes || undefined,
      canEditCancel: false,
    });
  }

  // 3. Derived Purchase / Vendor Payments from confirmed purchase bills
  for (const pb of purchaseBills) {
    if (pb.businessId && pb.businessId !== bucket.businessId) continue;
    if (pb.status !== 'Confirmed') continue;
    for (const split of pb.payments) {
      const mfMode = normalizeToMoneyFlowMode(split.mode);
      if (!mfMode) continue;
      const amount = roundMoney(split.amount);
      if (amount <= 0) continue;

      const date = extractMoneyFlowDateOnly(split.paidAt || pb.billDate, referenceDate);
      const sourceAcc = resolveAccountForPaymentMode(mfMode, date, bucket);

      rows.push({
        id: `drv-pb-${pb.id}-${split.id}`,
        businessId: bucket.businessId,
        date,
        sortTimestamp: `${date}T14:00:00.000Z`,
        kind: 'purchase_payment',
        sourceType: 'derived_purchase',
        sourceId: pb.id,
        reference: pb.billNumber,
        title: `Vendor Payment · ${pb.vendorName}`,
        subtitle: `${split.mode} -> ${sourceAcc.name}${split.referenceNo ? ` (${split.referenceNo})` : ''}`,
        paymentMode: split.mode,
        accountId: sourceAcc.id,
        inflow: 0,
        outflow: amount,
        amount,
        status: 'Active',
        note: split.notes || pb.notes || undefined,
        canEditCancel: false,
      });
    }
  }

  // 4. Manual Entries (transfers, money_in, money_out, expenses)
  for (const entry of bucket.entries) {
    const fromAcc = accountMap.get(entry.accountId);
    const toAcc = entry.toAccountId ? accountMap.get(entry.toAccountId) : undefined;
    const categoryPath =
      entry.type === 'expense'
        ? getCategoryBreadcrumb(bucket.categories, entry.categoryId)
        : undefined;

    let title = '';
    let subtitle = '';
    if (entry.type === 'transfer') {
      title = `Transfer: ${fromAcc?.name || entry.accountId} -> ${toAcc?.name || entry.toAccountId}`;
      subtitle = 'Internal account transfer';
    } else if (entry.type === 'money_in') {
      title = `Money In${entry.partyOrSource ? ` · ${entry.partyOrSource}` : ''}`;
      subtitle = `Credited to ${fromAcc?.name || entry.accountId}`;
    } else if (entry.type === 'money_out') {
      title = `Money Out${entry.partyOrSource ? ` · ${entry.partyOrSource}` : ''}`;
      subtitle = `Paid from ${fromAcc?.name || entry.accountId}`;
    } else {
      title = `Expense · ${categoryPath || 'Office Expense'}`;
      subtitle = `Paid from ${fromAcc?.name || entry.accountId}`;
    }

    rows.push({
      id: entry.id,
      businessId: bucket.businessId,
      date: entry.date,
      sortTimestamp: entry.createdAt,
      kind: entry.type,
      sourceType: 'manual',
      sourceId: entry.id,
      reference: entry.id.toUpperCase(),
      title,
      subtitle,
      categoryId: entry.categoryId,
      categoryPath,
      accountId: entry.accountId,
      toAccountId: entry.toAccountId,
      inflow: entry.type === 'money_in' ? entry.amount : 0,
      outflow:
        entry.type === 'money_out' || entry.type === 'expense' ? entry.amount : 0,
      amount: entry.amount,
      status: entry.status,
      attachmentName: entry.attachmentName,
      attachmentDataUrl: entry.attachmentDataUrl,
      note: entry.note,
      canEditCancel: entry.status === 'Active',
    });
  }

  return rows.sort(
    (a, b) =>
      b.date.localeCompare(a.date) || b.sortTimestamp.localeCompare(a.sortTimestamp),
  );
}

export function computeAccountBalances(
  bucket: MoneyFlowBusinessBucket,
  ledgerRows: MoneyFlowLedgerRow[],
): AccountBalanceSummary[] {
  const activeRows = ledgerRows.filter((r) => r.status === 'Active');

  return bucket.accounts.map((account) => {
    let derivedInflow = 0;
    let derivedOutflow = 0;
    let manualInflow = 0;
    let manualOutflow = 0;
    let transferIn = 0;
    let transferOut = 0;
    let expenseOut = 0;

    for (const r of activeRows) {
      if (r.kind === 'transfer') {
        if (r.toAccountId === account.id) transferIn = roundMoney(transferIn + r.amount);
        if (r.accountId === account.id) transferOut = roundMoney(transferOut + r.amount);
        continue;
      }
      if (r.accountId !== account.id) continue;

      if (r.kind === 'sales_receipt' || r.kind === 'customer_receipt') {
        derivedInflow = roundMoney(derivedInflow + r.inflow);
      } else if (r.kind === 'purchase_payment') {
        derivedOutflow = roundMoney(derivedOutflow + r.outflow);
      } else if (r.kind === 'money_in') {
        manualInflow = roundMoney(manualInflow + r.inflow);
      } else if (r.kind === 'money_out') {
        manualOutflow = roundMoney(manualOutflow + r.outflow);
      } else if (r.kind === 'expense') {
        expenseOut = roundMoney(expenseOut + r.outflow);
      }
    }

    const totalIn = roundMoney(derivedInflow + manualInflow + transferIn);
    const totalOut = roundMoney(derivedOutflow + manualOutflow + transferOut + expenseOut);
    const currentBalance = roundMoney(account.openingBalance + totalIn - totalOut);

    return {
      account,
      derivedInflow,
      derivedOutflow,
      manualInflow,
      manualOutflow,
      transferIn,
      transferOut,
      expenseOut,
      currentBalance,
    };
  });
}

export function computeMoneyFlowDashboard(
  bucket: MoneyFlowBusinessBucket,
  ledgerRows: MoneyFlowLedgerRow[],
  asOfDate: string = toIsoDateOnly(new Date()),
): MoneyFlowDashboardSummary {
  const accountBalances = computeAccountBalances(bucket, ledgerRows);

  const totalCashBalance = roundMoney(
    accountBalances
      .filter((b) => b.account.active && b.account.type === 'cash')
      .reduce((acc, b) => acc + b.currentBalance, 0),
  );
  const totalBankBalance = roundMoney(
    accountBalances
      .filter((b) => b.account.active && b.account.type === 'bank')
      .reduce((acc, b) => acc + b.currentBalance, 0),
  );

  let todayInflow = 0;
  let todayOutflow = 0;
  for (const r of ledgerRows) {
    if (r.status !== 'Active' || r.date !== asOfDate || r.kind === 'transfer') continue;
    todayInflow = roundMoney(todayInflow + r.inflow);
    todayOutflow = roundMoney(todayOutflow + r.outflow);
  }

  return {
    businessId: bucket.businessId,
    asOfDate,
    totalCashBalance,
    totalBankBalance,
    totalLiquidBalance: roundMoney(totalCashBalance + totalBankBalance),
    todayInflow,
    todayOutflow,
    todayNet: roundMoney(todayInflow - todayOutflow),
    accountBalances,
  };
}

function getRowImpactForAccount(
  row: MoneyFlowLedgerRow,
  accountId: string,
): { credit: number; debit: number } {
  if (row.kind === 'transfer') {
    return {
      credit: row.toAccountId === accountId ? row.amount : 0,
      debit: row.accountId === accountId ? row.amount : 0,
    };
  }
  if (row.accountId !== accountId) return { credit: 0, debit: 0 };
  return { credit: row.inflow, debit: row.outflow };
}

export function buildAccountStatement(
  bucket: MoneyFlowBusinessBucket,
  ledgerRows: MoneyFlowLedgerRow[],
  accountId: string,
  fromDate: string,
  toDate: string,
): AccountStatementResult {
  const account = bucket.accounts.find((a) => a.id === accountId) ?? bucket.accounts[0];
  const activeChrono = ledgerRows
    .filter((r) => r.status === 'Active')
    .slice()
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.sortTimestamp.localeCompare(b.sortTimestamp),
    );

  let openingBalanceAsOfFrom = account.openingBalance;
  for (const r of activeChrono) {
    if (fromDate && r.date >= fromDate) continue;
    const { credit, debit } = getRowImpactForAccount(r, account.id);
    openingBalanceAsOfFrom = roundMoney(openingBalanceAsOfFrom + credit - debit);
  }

  let running = openingBalanceAsOfFrom;
  let totalCredits = 0;
  let totalDebits = 0;
  const rows: AccountStatementRow[] = [];

  for (const r of activeChrono) {
    if (fromDate && r.date < fromDate) continue;
    if (toDate && r.date > toDate) continue;
    const { credit, debit } = getRowImpactForAccount(r, account.id);
    if (credit === 0 && debit === 0) continue;

    running = roundMoney(running + credit - debit);
    totalCredits = roundMoney(totalCredits + credit);
    totalDebits = roundMoney(totalDebits + debit);

    rows.push({
      id: r.id,
      date: r.date,
      reference: r.reference,
      kind: r.kind,
      description: r.title,
      modeOrCategory: r.categoryPath || r.paymentMode || r.kind.replace('_', ' '),
      credit,
      debit,
      runningBalance: running,
    });
  }

  return {
    account,
    fromDate,
    toDate,
    openingBalanceAsOfFrom,
    totalCredits,
    totalDebits,
    closingBalance: running,
    rows,
  };
}

export function computeCashFlowPeriods(
  ledgerRows: MoneyFlowLedgerRow[],
  groupBy: 'daily' | 'monthly',
  fromDate?: string,
  toDate?: string,
): CashFlowPeriodSummary[] {
  const map = new Map<string, CashFlowPeriodSummary>();

  for (const r of ledgerRows) {
    if (r.status !== 'Active') continue;
    if (fromDate && r.date < fromDate) continue;
    if (toDate && r.date > toDate) continue;

    const period = groupBy === 'monthly' ? r.date.slice(0, 7) : r.date;
    const current =
      map.get(period) ?? {
        period,
        salesReceipts: 0,
        otherMoneyIn: 0,
        totalInflow: 0,
        purchasePayments: 0,
        expenses: 0,
        otherMoneyOut: 0,
        totalOutflow: 0,
        netFlow: 0,
        transferVolume: 0,
      };

    if (r.kind === 'transfer') {
      current.transferVolume = roundMoney(current.transferVolume + r.amount);
    } else {
      if (r.kind === 'sales_receipt' || r.kind === 'customer_receipt') {
        current.salesReceipts = roundMoney(current.salesReceipts + r.inflow);
      } else if (r.kind === 'money_in') {
        current.otherMoneyIn = roundMoney(current.otherMoneyIn + r.inflow);
      } else if (r.kind === 'purchase_payment') {
        current.purchasePayments = roundMoney(current.purchasePayments + r.outflow);
      } else if (r.kind === 'expense') {
        current.expenses = roundMoney(current.expenses + r.outflow);
      } else if (r.kind === 'money_out') {
        current.otherMoneyOut = roundMoney(current.otherMoneyOut + r.outflow);
      }

      current.totalInflow = roundMoney(current.salesReceipts + current.otherMoneyIn);
      current.totalOutflow = roundMoney(
        current.purchasePayments + current.expenses + current.otherMoneyOut,
      );
      current.netFlow = roundMoney(current.totalInflow - current.totalOutflow);
    }

    map.set(period, current);
  }

  return Array.from(map.values()).sort((a, b) => b.period.localeCompare(a.period));
}

export function computeExpenseByCategory(
  ledgerRows: MoneyFlowLedgerRow[],
  categories: ExpenseCategoryNode[],
  fromDate?: string,
  toDate?: string,
): ExpenseCategorySummary[] {
  const byCategory = new Map<string, ExpenseCategorySummary>();

  for (const r of ledgerRows) {
    if (r.status !== 'Active' || r.kind !== 'expense') continue;
    if (fromDate && r.date < fromDate) continue;
    if (toDate && r.date > toDate) continue;

    const catId = r.categoryId || 'uncategorized';
    const path = getCategoryBreadcrumb(categories, r.categoryId);
    const top = getTopLevelCategory(categories, r.categoryId);

    const existing =
      byCategory.get(catId) ?? {
        categoryId: catId,
        categoryPath: path,
        topCategoryId: top?.id ?? catId,
        topCategoryName: top?.name ?? path,
        entryCount: 0,
        totalAmount: 0,
      };
    existing.entryCount += 1;
    existing.totalAmount = roundMoney(existing.totalAmount + r.amount);
    byCategory.set(catId, existing);
  }

  return Array.from(byCategory.values()).sort((a, b) => b.totalAmount - a.totalAmount);
}

function escapeCsvCell(val: string | number): string {
  const text = String(val ?? '');
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildMoneyFlowCsv(
  headers: string[],
  rows: (string | number)[][],
): string {
  return [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');
}

export function downloadMoneyFlowCsv(fileName: string, csvText: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8;' });
  downloadPdfBlob(blob, fileName);
}

export function exportMoneyFlowReportPdf(params: {
  title: string;
  businessName: string;
  subtitle: string;
  headers: string[];
  rows: (string | number)[][];
  fileName: string;
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(params.businessName || 'KS Billing', 14, 16);

  doc.setFontSize(11);
  doc.text(params.title, 14, 23);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(params.subtitle, 14, 29);

  let y = 37;
  const colCount = Math.max(1, params.headers.length);
  const usableW = 182;
  const colW = usableW / colCount;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  params.headers.forEach((h, i) => {
    doc.text(String(h).slice(0, 22), 14 + i * colW, y);
  });
  y += 3;
  doc.line(14, y, 196, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  for (const row of params.rows) {
    if (y > 280) {
      doc.addPage();
      y = 18;
    }
    row.forEach((cell, i) => {
      doc.text(String(cell ?? '').slice(0, 26), 14 + i * colW, y);
    });
    y += 5.5;
  }

  const blob = doc.output('blob');
  downloadPdfBlob(blob, params.fileName);
}
