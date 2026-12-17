import { jsPDF } from 'jspdf';
import { CompletedBill } from '../types/billing';
import { ManagedProduct } from '../types/inventory';
import { MoneyFlowBusinessBucket } from '../types/moneyFlow';
import {
  DistributionPeriodType,
  PartnerBusinessBucket,
  PartnerChangeHistoryEntry,
  PartnerDistributionPeriodSnapshot,
  PartnerLedgerEntry,
  PartnerLedgerEntryType,
  PartnerLedgerPaymentMode,
  PartnerPeriodCalculationResult,
  PartnerPeriodStatementLine,
  PartnerProfile,
  PartnerShareMode,
  PartnerType,
} from '../types/partner';
import { roundMoney } from './inventoryLogic';
import { downloadPdfBlob } from './invoicePdf';
import { toIsoDateOnly } from './licenceLogic';
import { paiseToRupees, rupeesToPaise } from './money';
import {
  addManualMoneyFlowEntry,
  cancelManualMoneyFlowEntry,
  extractMoneyFlowDateOnly,
} from './moneyFlowLogic';
import { generateUuid } from './money';

export const PARTNER_LEDGER_TYPE_LABELS: Record<PartnerLedgerEntryType, string> = {
  capital_in: 'Capital In',
  capital_withdrawal: 'Capital Withdrawal',
  drawings_payout: 'Drawings/Payout',
  salary_paid: 'Salary paid',
  profit_share_paid: 'Profit share paid',
};

export const PARTNER_PAYMENT_MODES: readonly PartnerLedgerPaymentMode[] = [
  'Cash',
  'Account-to-account transfer',
  'Transfer to company account',
] as const;

export function createDefaultPartnerBucket(businessId: string): PartnerBusinessBucket {
  return {
    businessId,
    shareMode: 'capital_ratio',
    partners: [],
    ledger: [],
    history: [],
    distributions: [],
  };
}

function makeHistoryEntry(
  params: Omit<PartnerChangeHistoryEntry, 'id' | 'changedAt'>,
): PartnerChangeHistoryEntry {
  return {
    ...params,
    id: `ptn-hist-${generateUuid().slice(0, 8)}`,
    changedAt: new Date().toISOString(),
  };
}

export interface EffectivePartnerShareResult {
  shareByPartnerId: Record<string, number>;
  totalPercent: number;
  valid: boolean;
  warning?: string;
}

export function computeEffectivePartnerShares(
  partners: PartnerProfile[],
  shareMode: PartnerShareMode,
): EffectivePartnerShareResult {
  const activePartners = partners.filter((p) => p.active);
  const shareByPartnerId: Record<string, number> = {};

  for (const p of partners) {
    shareByPartnerId[p.id] = 0;
  }

  if (activePartners.length === 0) {
    return {
      shareByPartnerId,
      totalPercent: 0,
      valid: false,
      warning: 'Add at least one active partner so share % equals 100%.',
    };
  }

  if (shareMode === 'capital_ratio') {
    const totalCapital = roundMoney(
      activePartners.reduce((sum, p) => sum + Math.max(0, p.capitalContributed), 0),
    );
    if (totalCapital <= 0) {
      return {
        shareByPartnerId,
        totalPercent: 0,
        valid: false,
        warning:
          'Total share is 0% (enter capital contributed or switch to Manual % mode). Total share must equal 100%.',
      };
    }

    let runningSum = 0;
    let maxCapPartnerId = activePartners[0].id;
    let maxCap = -1;
    for (const p of activePartners) {
      const cap = Math.max(0, p.capitalContributed);
      if (cap > maxCap) {
        maxCap = cap;
        maxCapPartnerId = p.id;
      }
      const pct = roundMoney((cap / totalCapital) * 100);
      shareByPartnerId[p.id] = pct;
      runningSum = roundMoney(runningSum + pct);
    }

    // Absorb minor 2-decimal rounding drift into largest contributor
    const diff = roundMoney(100 - runningSum);
    if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.1) {
      shareByPartnerId[maxCapPartnerId] = roundMoney(
        shareByPartnerId[maxCapPartnerId] + diff,
      );
      runningSum = 100;
    }

    const valid = Math.abs(runningSum - 100) <= 0.01;
    return {
      shareByPartnerId,
      totalPercent: runningSum,
      valid,
      warning: valid
        ? undefined
        : `Total capital-ratio share is ${runningSum.toFixed(2)}% — must equal 100%.`,
    };
  }

  // Manual % mode
  let total = 0;
  for (const p of activePartners) {
    const pct = roundMoney(Math.max(0, p.manualSharePercent));
    shareByPartnerId[p.id] = pct;
    total = roundMoney(total + pct);
  }
  const valid = Math.abs(total - 100) <= 0.01;
  return {
    shareByPartnerId,
    totalPercent: total,
    valid,
    warning: valid
      ? undefined
      : `Total manual share is ${total.toFixed(2)}% — must equal 100%.`,
  };
}

export function setPartnerShareModeInBucket(
  bucket: PartnerBusinessBucket,
  shareMode: PartnerShareMode,
  actor: string,
  effectiveDate: string = toIsoDateOnly(new Date()),
): PartnerBusinessBucket {
  if (bucket.shareMode === shareMode) return bucket;
  const entry = makeHistoryEntry({
    businessId: bucket.businessId,
    partnerId: 'business',
    partnerName: 'Business Share Mode',
    effectiveDate,
    field: 'share_mode',
    previousValue: bucket.shareMode,
    nextValue: shareMode,
    reason: 'Switched share % calculation mode',
    changedBy: actor,
  });
  return {
    ...bucket,
    shareMode,
    history: [entry, ...bucket.history],
  };
}

export function addPartnerToBucket(
  bucket: PartnerBusinessBucket,
  input: {
    name: string;
    phone: string;
    type: PartnerType;
    capitalContributed: number;
    manualSharePercent: number;
    monthlySalary: number;
    effectiveDate?: string;
    actor: string;
  },
): { nextBucket: PartnerBusinessBucket; createdPartner: PartnerProfile } {
  const name = input.name.trim();
  if (!name) throw new Error('Partner name is required.');
  const phone = input.phone.trim();
  if (!phone) throw new Error('Partner phone number is required.');

  const capitalContributed = roundMoney(Math.max(0, Number(input.capitalContributed) || 0));
  const manualSharePercent = roundMoney(Math.max(0, Number(input.manualSharePercent) || 0));
  if (manualSharePercent > 100) {
    throw new Error('Share % cannot exceed 100%.');
  }
  const monthlySalary =
    input.type === 'working'
      ? roundMoney(Math.max(0, Number(input.monthlySalary) || 0))
      : 0;

  const nowIso = new Date().toISOString();
  const effectiveDate = (input.effectiveDate || '').trim() || toIsoDateOnly(new Date());

  const partner: PartnerProfile = {
    id: `ptn-${generateUuid().slice(0, 8)}`,
    businessId: bucket.businessId,
    name,
    phone,
    type: input.type,
    capitalContributed,
    manualSharePercent,
    monthlySalary,
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const hist = makeHistoryEntry({
    businessId: bucket.businessId,
    partnerId: partner.id,
    partnerName: partner.name,
    effectiveDate,
    field: 'created',
    previousValue: '—',
    nextValue: `${partner.type}, Capital ₹${capitalContributed.toFixed(2)}, Share ${manualSharePercent}%, Salary ₹${monthlySalary.toFixed(2)}`,
    reason: 'Added partner profile',
    changedBy: input.actor,
  });

  return {
    createdPartner: partner,
    nextBucket: {
      ...bucket,
      partners: [...bucket.partners, partner],
      history: [hist, ...bucket.history],
    },
  };
}

export function updatePartnerInBucket(
  bucket: PartnerBusinessBucket,
  input: {
    partnerId: string;
    name: string;
    phone: string;
    type: PartnerType;
    capitalContributed: number;
    manualSharePercent: number;
    monthlySalary: number;
    active: boolean;
    effectiveDate: string;
    reason: string;
    actor: string;
  },
): PartnerBusinessBucket {
  const existing = bucket.partners.find((p) => p.id === input.partnerId);
  if (!existing) throw new Error('Partner not found.');
  const name = input.name.trim();
  if (!name) throw new Error('Partner name is required.');
  const effectiveDate = (input.effectiveDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
    throw new Error('Effective date (YYYY-MM-DD) is required.');
  }
  const reason = input.reason.trim();
  if (!reason) throw new Error('Change reason is required for partner history.');

  const capitalContributed = roundMoney(Math.max(0, Number(input.capitalContributed) || 0));
  const manualSharePercent = roundMoney(Math.max(0, Number(input.manualSharePercent) || 0));
  if (manualSharePercent > 100) {
    throw new Error('Share % cannot exceed 100%.');
  }
  const monthlySalary =
    input.type === 'working'
      ? roundMoney(Math.max(0, Number(input.monthlySalary) || 0))
      : 0;

  const updated: PartnerProfile = {
    ...existing,
    name,
    phone: input.phone.trim() || existing.phone,
    type: input.type,
    capitalContributed,
    manualSharePercent,
    monthlySalary,
    active: input.active,
    updatedAt: new Date().toISOString(),
  };

  const newHist: PartnerChangeHistoryEntry[] = [];
  if (existing.capitalContributed !== updated.capitalContributed) {
    newHist.push(
      makeHistoryEntry({
        businessId: bucket.businessId,
        partnerId: existing.id,
        partnerName: updated.name,
        effectiveDate,
        field: 'capital',
        previousValue: `₹${existing.capitalContributed.toFixed(2)}`,
        nextValue: `₹${updated.capitalContributed.toFixed(2)}`,
        reason,
        changedBy: input.actor,
      }),
    );
  }
  if (existing.manualSharePercent !== updated.manualSharePercent) {
    newHist.push(
      makeHistoryEntry({
        businessId: bucket.businessId,
        partnerId: existing.id,
        partnerName: updated.name,
        effectiveDate,
        field: 'share_percent',
        previousValue: `${existing.manualSharePercent}%`,
        nextValue: `${updated.manualSharePercent}%`,
        reason,
        changedBy: input.actor,
      }),
    );
  }
  if (existing.monthlySalary !== updated.monthlySalary) {
    newHist.push(
      makeHistoryEntry({
        businessId: bucket.businessId,
        partnerId: existing.id,
        partnerName: updated.name,
        effectiveDate,
        field: 'salary',
        previousValue: `₹${existing.monthlySalary.toFixed(2)}`,
        nextValue: `₹${updated.monthlySalary.toFixed(2)}`,
        reason,
        changedBy: input.actor,
      }),
    );
  }
  if (existing.active !== updated.active) {
    newHist.push(
      makeHistoryEntry({
        businessId: bucket.businessId,
        partnerId: existing.id,
        partnerName: updated.name,
        effectiveDate,
        field: 'status',
        previousValue: existing.active ? 'Active' : 'Inactive',
        nextValue: updated.active ? 'Active' : 'Inactive',
        reason,
        changedBy: input.actor,
      }),
    );
  }

  return {
    ...bucket,
    partners: bucket.partners.map((p) => (p.id === existing.id ? updated : p)),
    history: [...newHist, ...bucket.history],
  };
}

/**
 * Records a partner ledger entry and posts the corresponding cash/bank movement
 * directly into the business's Money Flow bucket automatically.
 */
export function recordPartnerLedgerEntry(
  partnerBucket: PartnerBusinessBucket,
  moneyFlowBucket: MoneyFlowBusinessBucket,
  input: {
    date: string;
    partnerId: string;
    type: PartnerLedgerEntryType;
    amount: number;
    mode: PartnerLedgerPaymentMode;
    accountId: string;
    reference: string;
    purpose: string;
    note?: string;
    actor: string;
  },
): {
  nextPartnerBucket: PartnerBusinessBucket;
  nextMoneyFlowBucket: MoneyFlowBusinessBucket;
  createdEntry: PartnerLedgerEntry;
} {
  const date = (input.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Entry date must be YYYY-MM-DD.');
  }
  const partner = partnerBucket.partners.find((p) => p.id === input.partnerId);
  if (!partner) throw new Error('Selected partner was not found.');
  if (!partner.active) throw new Error('Partner must be active to record new entries.');

  const amount = roundMoney(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }

  if (input.type === 'salary_paid' && partner.type !== 'working') {
    throw new Error('Monthly salary entries apply only to Working partners.');
  }
  if (input.type === 'capital_withdrawal' && amount > partner.capitalContributed) {
    throw new Error(
      `Capital withdrawal (₹${amount.toFixed(2)}) exceeds ${partner.name}'s contributed capital (₹${partner.capitalContributed.toFixed(2)}).`,
    );
  }

  const account = moneyFlowBucket.accounts.find((a) => a.id === input.accountId && a.active);
  if (!account) {
    throw new Error('Selected Money Flow cash/bank account is missing or inactive.');
  }
  if (input.mode === 'Cash' && account.type !== 'cash') {
    throw new Error('Mode "Cash" requires selecting a Cash account.');
  }
  if (input.mode !== 'Cash' && account.type !== 'bank') {
    throw new Error(`Mode "${input.mode}" requires selecting a Bank account.`);
  }

  const typeLabel = PARTNER_LEDGER_TYPE_LABELS[input.type];
  const purpose = input.purpose.trim();
  const note = (input.note || '').trim();
  const reference = input.reference.trim();
  const mfType = input.type === 'capital_in' ? 'money_in' : 'money_out';

  const mfNoteParts = [
    `[Partner: ${typeLabel}]`,
    purpose ? `Purpose: ${purpose}` : '',
    reference ? `Ref: ${reference}` : '',
    `Mode: ${input.mode}`,
    note,
  ].filter(Boolean);

  // Post into Money Flow (uses money_in for Capital In and money_out for withdrawals/payouts/salary/profit share)
  const nextMoneyFlowBucket = addManualMoneyFlowEntry(moneyFlowBucket, {
    type: mfType,
    date,
    amount,
    accountId: account.id,
    partyOrSource: `Partner: ${partner.name}`,
    note: mfNoteParts.join(' · '),
    actor: input.actor,
  });

  const linkedMfEntry = nextMoneyFlowBucket.entries[0];
  const createdEntry: PartnerLedgerEntry = {
    id: `ptn-led-${generateUuid().slice(0, 8)}`,
    businessId: partnerBucket.businessId,
    date,
    partnerId: partner.id,
    partnerName: partner.name,
    type: input.type,
    amount,
    mode: input.mode,
    accountId: account.id,
    accountName: account.name,
    reference,
    purpose,
    note,
    linkedMoneyFlowEntryId: linkedMfEntry.id,
    status: 'Active',
    createdAt: new Date().toISOString(),
    createdBy: input.actor,
  };

  let nextPartners = partnerBucket.partners;
  const newHist: PartnerChangeHistoryEntry[] = [];

  if (input.type === 'capital_in' || input.type === 'capital_withdrawal') {
    const prevCap = partner.capitalContributed;
    const nextCap =
      input.type === 'capital_in'
        ? roundMoney(prevCap + amount)
        : roundMoney(Math.max(0, prevCap - amount));
    nextPartners = partnerBucket.partners.map((p) =>
      p.id === partner.id
        ? { ...p, capitalContributed: nextCap, updatedAt: new Date().toISOString() }
        : p,
    );
    newHist.push(
      makeHistoryEntry({
        businessId: partnerBucket.businessId,
        partnerId: partner.id,
        partnerName: partner.name,
        effectiveDate: date,
        field: 'capital',
        previousValue: `₹${prevCap.toFixed(2)}`,
        nextValue: `₹${nextCap.toFixed(2)}`,
        reason: `${typeLabel}${purpose ? ` - ${purpose}` : ''}`,
        changedBy: input.actor,
      }),
    );
  }

  return {
    createdEntry,
    nextMoneyFlowBucket,
    nextPartnerBucket: {
      ...partnerBucket,
      partners: nextPartners,
      ledger: [createdEntry, ...partnerBucket.ledger],
      history: [...newHist, ...partnerBucket.history],
    },
  };
}

/**
 * Cancels a partner ledger entry without hard deleting and cancels the linked Money Flow entry.
 */
export function cancelPartnerLedgerEntry(
  partnerBucket: PartnerBusinessBucket,
  moneyFlowBucket: MoneyFlowBusinessBucket,
  input: {
    entryId: string;
    actor: string;
    reason: string;
  },
): {
  nextPartnerBucket: PartnerBusinessBucket;
  nextMoneyFlowBucket: MoneyFlowBusinessBucket;
} {
  const existing = partnerBucket.ledger.find((e) => e.id === input.entryId);
  if (!existing) throw new Error('Partner ledger entry not found.');
  if (existing.status === 'Cancelled') {
    throw new Error('Partner ledger entry is already cancelled.');
  }
  const reason = input.reason.trim();
  if (!reason) throw new Error('Cancellation reason is required.');

  let nextMoneyFlowBucket = moneyFlowBucket;
  const linked = moneyFlowBucket.entries.find(
    (m) => m.id === existing.linkedMoneyFlowEntryId,
  );
  if (linked && linked.status === 'Active') {
    nextMoneyFlowBucket = cancelManualMoneyFlowEntry(moneyFlowBucket, {
      entryId: linked.id,
      actor: input.actor,
      reason: `Partner entry cancelled: ${reason}`,
    });
  }

  let nextPartners = partnerBucket.partners;
  const newHist: PartnerChangeHistoryEntry[] = [];
  if (
    existing.type === 'capital_in' ||
    existing.type === 'capital_withdrawal'
  ) {
    const partner = partnerBucket.partners.find((p) => p.id === existing.partnerId);
    if (partner) {
      const prevCap = partner.capitalContributed;
      const nextCap =
        existing.type === 'capital_in'
          ? roundMoney(Math.max(0, prevCap - existing.amount))
          : roundMoney(prevCap + existing.amount);
      nextPartners = partnerBucket.partners.map((p) =>
        p.id === partner.id
          ? { ...p, capitalContributed: nextCap, updatedAt: new Date().toISOString() }
          : p,
      );
      newHist.push(
        makeHistoryEntry({
          businessId: partnerBucket.businessId,
          partnerId: partner.id,
          partnerName: partner.name,
          effectiveDate: toIsoDateOnly(new Date()),
          field: 'capital',
          previousValue: `₹${prevCap.toFixed(2)}`,
          nextValue: `₹${nextCap.toFixed(2)}`,
          reason: `Reversed cancelled ${PARTNER_LEDGER_TYPE_LABELS[existing.type]}: ${reason}`,
          changedBy: input.actor,
        }),
      );
    }
  }

  const nowIso = new Date().toISOString();
  return {
    nextMoneyFlowBucket,
    nextPartnerBucket: {
      ...partnerBucket,
      partners: nextPartners,
      ledger: partnerBucket.ledger.map((e) =>
        e.id === existing.id
          ? {
              ...e,
              status: 'Cancelled',
              cancelledAt: nowIso,
              cancelledBy: input.actor,
              cancellationReason: reason,
            }
          : e,
      ),
      history: [...newHist, ...partnerBucket.history],
    },
  };
}

export function getPeriodBounds(
  periodType: DistributionPeriodType,
  periodKey: string,
): { fromDate: string; toDate: string; monthsCount: number } {
  if (periodType === 'monthly') {
    const m = periodKey.match(/^(\d{4})-(\d{2})$/);
    if (!m) {
      const today = toIsoDateOnly(new Date());
      const fallbackYm = today.slice(0, 7);
      return getPeriodBounds('monthly', fallbackYm);
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      fromDate: `${m[1]}-${m[2]}-01`,
      toDate: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`,
      monthsCount: 1,
    };
  }

  const y = periodKey.match(/^(\d{4})$/) ? periodKey : String(new Date().getFullYear());
  return {
    fromDate: `${y}-01-01`,
    toDate: `${y}-12-31`,
    monthsCount: 12,
  };
}

/**
 * Reuses the repository's invoice consumptionSnapshot / item purchasePrice cost logic
 * to compute pre-tax Sales Revenue, COGS, and Sales Profit for a date window.
 */
export function computePeriodSalesProfit(params: {
  businessId: string;
  invoices: CompletedBill[];
  items: ManagedProduct[];
  fromDate: string;
  toDate: string;
  referenceDate?: Date;
}): { salesRevenue: number; salesCogs: number; salesProfit: number } {
  const { businessId, invoices, items, fromDate, toDate, referenceDate = new Date() } = params;
  const itemMap = new Map(
    items
      .filter((i) => !i.businessId || i.businessId === businessId)
      .map((i) => [i.id, i]),
  );

  let revenuePaise = 0;
  let cogsPaise = 0;

  for (const inv of invoices) {
    if (inv.businessId && inv.businessId !== businessId) continue;
    if (inv.status === 'Cancelled' || inv.status === 'Returned') continue;
    const invDate = extractMoneyFlowDateOnly(inv.createdAt, referenceDate);
    if (invDate < fromDate || invDate > toDate) continue;

    // Net sales excluding GST (fallback to grandTotal if tax disabled / zero)
    const billRevenue =
      inv.taxEnabled && inv.summary.taxableTotal > 0
        ? inv.summary.taxableTotal
        : inv.summary.grandTotal;
    revenuePaise += rupeesToPaise(billRevenue);

    for (const line of inv.items) {
      if (line.consumptionSnapshot) {
        cogsPaise += line.consumptionSnapshot.totalCostPaise;
      } else {
        const catItem = itemMap.get(line.productId);
        const unitCostPaise = rupeesToPaise(catItem?.purchasePrice ?? 0);
        cogsPaise += Math.round(unitCostPaise * line.qty);
      }
    }
  }

  const salesRevenue = paiseToRupees(revenuePaise);
  const salesCogs = paiseToRupees(cogsPaise);
  return {
    salesRevenue,
    salesCogs,
    salesProfit: roundMoney(salesRevenue - salesCogs),
  };
}

/**
 * Computes profit sharing for a monthly/yearly period.
 * If the period has already been marked as distributed, returns its frozen snapshot
 * untouched so past distributions NEVER recalculate after later capital/share changes.
 */
export function computePartnerPeriodProfitSharing(params: {
  partnerBucket: PartnerBusinessBucket;
  moneyFlowBucket: MoneyFlowBusinessBucket;
  invoices: CompletedBill[];
  items: ManagedProduct[];
  periodType: DistributionPeriodType;
  periodKey: string;
  referenceDate?: Date;
}): PartnerPeriodCalculationResult {
  const {
    partnerBucket,
    moneyFlowBucket,
    invoices,
    items,
    periodType,
    periodKey,
    referenceDate = new Date(),
  } = params;

  const existingClosed = partnerBucket.distributions.find(
    (d) => d.periodType === periodType && d.periodKey === periodKey,
  );
  if (existingClosed) {
    return {
      businessId: partnerBucket.businessId,
      periodType: existingClosed.periodType,
      periodKey: existingClosed.periodKey,
      fromDate: existingClosed.fromDate,
      toDate: existingClosed.toDate,
      shareMode: existingClosed.shareMode,
      shareTotalPercent: 100,
      shareTotalValid: true,
      salesRevenue: existingClosed.salesRevenue,
      salesCogs: existingClosed.salesCogs,
      salesProfit: existingClosed.salesProfit,
      expenses: existingClosed.expenses,
      partnerSalaries: existingClosed.partnerSalaries,
      netProfit: existingClosed.netProfit,
      lines: existingClosed.lines,
      isClosedSnapshot: true,
      closedSnapshot: existingClosed,
    };
  }

  const { fromDate, toDate, monthsCount } = getPeriodBounds(periodType, periodKey);
  const shareRes = computeEffectivePartnerShares(
    partnerBucket.partners,
    partnerBucket.shareMode,
  );

  const { salesRevenue, salesCogs, salesProfit } = computePeriodSalesProfit({
    businessId: partnerBucket.businessId,
    invoices,
    items,
    fromDate,
    toDate,
    referenceDate,
  });

  const expenses = roundMoney(
    moneyFlowBucket.entries
      .filter(
        (e) =>
          e.status === 'Active' &&
          e.type === 'expense' &&
          e.date >= fromDate &&
          e.date <= toDate,
      )
      .reduce((sum, e) => sum + e.amount, 0),
  );

  const partnerSalaries = roundMoney(
    partnerBucket.partners
      .filter((p) => p.active && p.type === 'working')
      .reduce((sum, p) => sum + p.monthlySalary * monthsCount, 0),
  );

  const netProfit = roundMoney(salesProfit - expenses - partnerSalaries);
  const distributablePool = Math.max(0, netProfit);

  const lines: PartnerPeriodStatementLine[] = partnerBucket.partners.map((p) => {
    const sharePercent = p.active ? shareRes.shareByPartnerId[p.id] ?? 0 : 0;
    const salaryDue =
      p.active && p.type === 'working' ? roundMoney(p.monthlySalary * monthsCount) : 0;
    const shareDue = p.active
      ? roundMoney(distributablePool * (sharePercent / 100))
      : 0;

    let salaryPaid = 0;
    let profitSharePaid = 0;
    let drawingsPaid = 0;
    for (const le of partnerBucket.ledger) {
      if (
        le.status !== 'Active' ||
        le.partnerId !== p.id ||
        le.date < fromDate ||
        le.date > toDate
      ) {
        continue;
      }
      if (le.type === 'salary_paid') salaryPaid = roundMoney(salaryPaid + le.amount);
      else if (le.type === 'profit_share_paid') {
        profitSharePaid = roundMoney(profitSharePaid + le.amount);
      } else if (le.type === 'drawings_payout') {
        drawingsPaid = roundMoney(drawingsPaid + le.amount);
      }
    }

    const totalPaidOut = roundMoney(salaryPaid + profitSharePaid + drawingsPaid);
    const balancePayable = roundMoney(salaryDue + shareDue - totalPaidOut);

    return {
      partnerId: p.id,
      partnerName: p.name,
      partnerType: p.type,
      capitalContributed: p.capitalContributed,
      sharePercent,
      salaryDue,
      shareDue,
      salaryPaid,
      profitSharePaid,
      drawingsPaid,
      totalPaidOut,
      balancePayable,
    };
  });

  return {
    businessId: partnerBucket.businessId,
    periodType,
    periodKey,
    fromDate,
    toDate,
    shareMode: partnerBucket.shareMode,
    shareTotalPercent: shareRes.totalPercent,
    shareTotalValid: shareRes.valid,
    shareWarning: shareRes.warning,
    salesRevenue,
    salesCogs,
    salesProfit,
    expenses,
    partnerSalaries,
    netProfit,
    lines,
    isClosedSnapshot: false,
  };
}

export function markPeriodAsDistributed(
  bucket: PartnerBusinessBucket,
  calculation: PartnerPeriodCalculationResult,
  input: {
    actor: string;
    note?: string;
  },
): PartnerBusinessBucket {
  if (calculation.isClosedSnapshot) {
    throw new Error(`Period ${calculation.periodKey} is already closed and distributed.`);
  }
  if (!calculation.shareTotalValid) {
    throw new Error(
      calculation.shareWarning || 'Total partner share % must equal 100% before distributing.',
    );
  }

  const snapshot: PartnerDistributionPeriodSnapshot = {
    id: `ptn-dist-${generateUuid().slice(0, 8)}`,
    businessId: bucket.businessId,
    periodType: calculation.periodType,
    periodKey: calculation.periodKey,
    fromDate: calculation.fromDate,
    toDate: calculation.toDate,
    shareMode: calculation.shareMode,
    salesRevenue: calculation.salesRevenue,
    salesCogs: calculation.salesCogs,
    salesProfit: calculation.salesProfit,
    expenses: calculation.expenses,
    partnerSalaries: calculation.partnerSalaries,
    netProfit: calculation.netProfit,
    lines: calculation.lines.map((l) => ({ ...l })),
    status: 'Distributed',
    distributedAt: new Date().toISOString(),
    distributedBy: input.actor,
    note: input.note?.trim() || undefined,
  };

  return {
    ...bucket,
    distributions: [snapshot, ...bucket.distributions],
  };
}

export function buildOwnerPartnerTrackSummary(params: {
  partnerBucket: PartnerBusinessBucket;
  moneyFlowBucket: MoneyFlowBusinessBucket;
  invoices: CompletedBill[];
  items: ManagedProduct[];
  referenceDate?: Date;
}) {
  const {
    partnerBucket,
    moneyFlowBucket,
    invoices,
    items,
    referenceDate = new Date(),
  } = params;

  const currentMonthKey = toIsoDateOnly(referenceDate).slice(0, 7);
  const currentPeriod = computePartnerPeriodProfitSharing({
    partnerBucket,
    moneyFlowBucket,
    invoices,
    items,
    periodType: 'monthly',
    periodKey: currentMonthKey,
    referenceDate,
  });

  const activePartners = partnerBucket.partners.filter((p) => p.active);
  const totalCapital = roundMoney(
    activePartners.reduce((s, p) => s + p.capitalContributed, 0),
  );
  const totalMonthlySalary = roundMoney(
    activePartners
      .filter((p) => p.type === 'working')
      .reduce((s, p) => s + p.monthlySalary, 0),
  );

  let totalCapitalIn = 0;
  let totalWithdrawalsAndDrawings = 0;
  let totalSalaryAndSharePaid = 0;
  for (const le of partnerBucket.ledger) {
    if (le.status !== 'Active') continue;
    if (le.type === 'capital_in') totalCapitalIn = roundMoney(totalCapitalIn + le.amount);
    else if (le.type === 'capital_withdrawal' || le.type === 'drawings_payout') {
      totalWithdrawalsAndDrawings = roundMoney(totalWithdrawalsAndDrawings + le.amount);
    } else if (le.type === 'salary_paid' || le.type === 'profit_share_paid') {
      totalSalaryAndSharePaid = roundMoney(totalSalaryAndSharePaid + le.amount);
    }
  }

  return {
    activePartnerCount: activePartners.length,
    shareMode: partnerBucket.shareMode,
    totalCapital,
    totalMonthlySalary,
    currentMonthKey,
    currentMonthNetProfit: currentPeriod.netProfit,
    distributedPeriodsCount: partnerBucket.distributions.length,
    totalCapitalIn,
    totalWithdrawalsAndDrawings,
    totalSalaryAndSharePaid,
    statementLines: currentPeriod.lines,
  };
}

export function exportPartnerStatementPdf(params: {
  businessName: string;
  calculation: PartnerPeriodCalculationResult;
  ledgerEntries: PartnerLedgerEntry[];
  fileName: string;
}): void {
  const { businessName, calculation, ledgerEntries, fileName } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${businessName || 'KS Billing'} - Partner Statement`, 14, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `Period: ${calculation.periodKey} (${calculation.fromDate} to ${calculation.toDate}) | Mode: ${
      calculation.shareMode === 'capital_ratio' ? 'Capital Ratio' : 'Manual %'
    } | Status: ${calculation.isClosedSnapshot ? 'Distributed (Closed)' : 'Open Preview'}`,
    14,
    23,
  );

  doc.text(
    `Sales Profit: Rs ${calculation.salesProfit.toFixed(2)} - Expenses: Rs ${calculation.expenses.toFixed(
      2,
    )} - Partner Salaries: Rs ${calculation.partnerSalaries.toFixed(
      2,
    )} = Net Profit: Rs ${calculation.netProfit.toFixed(2)}`,
    14,
    29,
  );

  let y = 38;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const cols = [14, 52, 74, 90, 114, 138, 162, 184];
  const headers = ['Partner', 'Type', 'Share', 'Capital', 'Salary', 'Share Due', 'Paid', 'Payable'];
  headers.forEach((h, i) => doc.text(h, cols[i], y));
  y += 2.5;
  doc.line(14, y, 196, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  for (const line of calculation.lines) {
    if (y > 275) {
      doc.addPage();
      y = 18;
    }
    doc.text(line.partnerName.slice(0, 18), cols[0], y);
    doc.text(line.partnerType === 'working' ? 'Working' : 'Investor', cols[1], y);
    doc.text(`${line.sharePercent.toFixed(1)}%`, cols[2], y);
    doc.text(line.capitalContributed.toFixed(0), cols[3], y);
    doc.text(line.salaryDue.toFixed(0), cols[4], y);
    doc.text(line.shareDue.toFixed(0), cols[5], y);
    doc.text(line.totalPaidOut.toFixed(0), cols[6], y);
    doc.text(line.balancePayable.toFixed(0), cols[7], y);
    y += 5.5;
  }

  y += 6;
  if (y > 260) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.text(`Partner Ledger Entries (${ledgerEntries.length})`, 14, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);

  for (const le of ledgerEntries.slice(0, 35)) {
    if (y > 280) {
      doc.addPage();
      y = 18;
    }
    doc.text(
      `${le.date} | ${le.partnerName} | ${PARTNER_LEDGER_TYPE_LABELS[le.type]} | Rs ${le.amount.toFixed(
        2,
      )} | ${le.mode} | ${le.accountName}${le.status === 'Cancelled' ? ' [CANCELLED]' : ''}`.slice(
        0,
        105,
      ),
      14,
      y,
    );
    y += 4.8;
  }

  const blob = doc.output('blob');
  downloadPdfBlob(blob, fileName);
}
