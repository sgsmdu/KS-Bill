export type PartnerType = 'investor' | 'working';
export type PartnerShareMode = 'capital_ratio' | 'manual';

export type PartnerLedgerEntryType =
  | 'capital_in'
  | 'capital_withdrawal'
  | 'drawings_payout'
  | 'salary_paid'
  | 'profit_share_paid';

export type PartnerLedgerPaymentMode =
  | 'Cash'
  | 'Account-to-account transfer'
  | 'Transfer to company account';

export type PartnerLedgerEntryStatus = 'Active' | 'Cancelled';

export interface PartnerProfile {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  type: PartnerType;
  capitalContributed: number;
  /** Manual share % (0-100); when mode === 'capital_ratio', computed dynamically unless overridden */
  manualSharePercent: number;
  /** Working partner monthly salary (always 0 for Investor-only) */
  monthlySalary: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerChangeHistoryEntry {
  id: string;
  businessId: string;
  partnerId: string;
  partnerName: string;
  effectiveDate: string; // YYYY-MM-DD
  field: 'capital' | 'share_percent' | 'salary' | 'share_mode' | 'status' | 'created';
  previousValue: string;
  nextValue: string;
  reason: string;
  changedBy: string;
  changedAt: string; // ISO string
}

export interface PartnerLedgerEntry {
  id: string;
  businessId: string;
  date: string; // YYYY-MM-DD
  partnerId: string;
  partnerName: string;
  type: PartnerLedgerEntryType;
  amount: number;
  mode: PartnerLedgerPaymentMode;
  accountId: string;
  accountName: string;
  reference: string;
  purpose: string;
  note: string;
  linkedMoneyFlowEntryId: string;
  status: PartnerLedgerEntryStatus;
  createdAt: string;
  createdBy: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
}

export type DistributionPeriodType = 'monthly' | 'yearly';

export interface PartnerPeriodStatementLine {
  partnerId: string;
  partnerName: string;
  partnerType: PartnerType;
  capitalContributed: number;
  sharePercent: number;
  salaryDue: number;
  shareDue: number;
  salaryPaid: number;
  profitSharePaid: number;
  drawingsPaid: number;
  totalPaidOut: number;
  balancePayable: number;
}

export interface PartnerDistributionPeriodSnapshot {
  id: string;
  businessId: string;
  periodType: DistributionPeriodType;
  periodKey: string; // YYYY-MM or YYYY
  fromDate: string;
  toDate: string;
  shareMode: PartnerShareMode;
  salesRevenue: number;
  salesCogs: number;
  salesProfit: number;
  expenses: number;
  partnerSalaries: number;
  netProfit: number;
  lines: PartnerPeriodStatementLine[];
  status: 'Distributed';
  distributedAt: string;
  distributedBy: string;
  note?: string;
}

export interface PartnerPeriodCalculationResult {
  businessId: string;
  periodType: DistributionPeriodType;
  periodKey: string;
  fromDate: string;
  toDate: string;
  shareMode: PartnerShareMode;
  shareTotalPercent: number;
  shareTotalValid: boolean;
  shareWarning?: string;
  salesRevenue: number;
  salesCogs: number;
  salesProfit: number;
  expenses: number;
  partnerSalaries: number;
  netProfit: number;
  lines: PartnerPeriodStatementLine[];
  isClosedSnapshot: boolean;
  closedSnapshot?: PartnerDistributionPeriodSnapshot;
}

export interface PartnerBusinessBucket {
  businessId: string;
  shareMode: PartnerShareMode;
  partners: PartnerProfile[];
  ledger: PartnerLedgerEntry[];
  history: PartnerChangeHistoryEntry[];
  distributions: PartnerDistributionPeriodSnapshot[];
}
