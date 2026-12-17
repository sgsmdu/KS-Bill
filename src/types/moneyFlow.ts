export type MoneyFlowAccountType = 'cash' | 'bank';

export interface MoneyFlowAccount {
  id: string;
  businessId: string;
  name: string;
  type: MoneyFlowAccountType;
  bankName?: string;
  accountLast4?: string;
  openingBalance: number;
  active: boolean;
  isDefault?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type MoneyFlowPaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank';

export interface PaymentModeMappingRule {
  id: string;
  businessId: string;
  mode: MoneyFlowPaymentMode;
  accountId: string;
  effectiveFrom: string; // YYYY-MM-DD (changes apply forward only)
  createdAt: string;
  createdBy: string;
  note?: string;
}

export type ExpenseCategoryLevel = 1 | 2 | 3;

export interface ExpenseCategoryNode {
  id: string;
  businessId: string;
  name: string;
  parentId: string | null;
  level: ExpenseCategoryLevel;
  active: boolean;
  isDefault?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ManualMoneyFlowEntryType = 'transfer' | 'money_in' | 'money_out' | 'expense';
export type ManualMoneyFlowEntryStatus = 'Active' | 'Cancelled';

export interface ManualMoneyFlowEntry {
  id: string;
  businessId: string;
  type: ManualMoneyFlowEntryType;
  date: string; // YYYY-MM-DD
  amount: number;
  /** For money_in -> target account; for money_out/expense -> paid-from account; for transfer -> source account */
  accountId: string;
  /** Destination account for 'transfer' only */
  toAccountId?: string;
  /** Expense category node id for 'expense' only */
  categoryId?: string;
  /** Optional payer / payee label for money_in / money_out */
  partyOrSource?: string;
  note: string;
  attachmentName?: string;
  attachmentDataUrl?: string;
  status: ManualMoneyFlowEntryStatus;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
  updatedBy?: string;
  editReason?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
}

export interface MoneyFlowAuditEntry {
  id: string;
  businessId: string;
  entityType: 'account' | 'mapping' | 'category' | 'entry';
  entityId: string;
  action:
    | 'Created'
    | 'Updated'
    | 'Cancelled'
    | 'Deactivated'
    | 'Reactivated'
    | 'OpeningBalanceChanged'
    | 'MappingAdded';
  actor: string;
  timestamp: string;
  reason: string;
  summary: string;
}

export interface MoneyFlowBusinessBucket {
  businessId: string;
  accounts: MoneyFlowAccount[];
  mappings: PaymentModeMappingRule[];
  categories: ExpenseCategoryNode[];
  entries: ManualMoneyFlowEntry[];
  auditLogs: MoneyFlowAuditEntry[];
}

export type DayBookTransactionKind =
  | 'sales_receipt'
  | 'customer_receipt'
  | 'purchase_payment'
  | 'transfer'
  | 'money_in'
  | 'money_out'
  | 'expense';

export interface MoneyFlowLedgerRow {
  id: string;
  businessId: string;
  date: string; // YYYY-MM-DD
  sortTimestamp: string;
  kind: DayBookTransactionKind;
  sourceType: 'derived_invoice' | 'derived_customer_ledger' | 'derived_purchase' | 'manual';
  sourceId: string;
  reference: string;
  title: string;
  subtitle?: string;
  paymentMode?: string;
  categoryId?: string;
  categoryPath?: string;
  accountId: string;
  toAccountId?: string;
  inflow: number;
  outflow: number;
  amount: number;
  status: 'Active' | 'Cancelled';
  attachmentName?: string;
  attachmentDataUrl?: string;
  note?: string;
  canEditCancel: boolean;
}

export interface AccountBalanceSummary {
  account: MoneyFlowAccount;
  derivedInflow: number;
  derivedOutflow: number;
  manualInflow: number;
  manualOutflow: number;
  transferIn: number;
  transferOut: number;
  expenseOut: number;
  currentBalance: number;
}

export interface AccountStatementRow {
  id: string;
  date: string;
  reference: string;
  kind: DayBookTransactionKind;
  description: string;
  modeOrCategory: string;
  credit: number;
  debit: number;
  runningBalance: number;
}

export interface AccountStatementResult {
  account: MoneyFlowAccount;
  fromDate: string;
  toDate: string;
  openingBalanceAsOfFrom: number;
  totalCredits: number;
  totalDebits: number;
  closingBalance: number;
  rows: AccountStatementRow[];
}

export interface CashFlowPeriodSummary {
  period: string; // YYYY-MM-DD or YYYY-MM
  salesReceipts: number;
  otherMoneyIn: number;
  totalInflow: number;
  purchasePayments: number;
  expenses: number;
  otherMoneyOut: number;
  totalOutflow: number;
  netFlow: number;
  transferVolume: number;
}

export interface ExpenseCategorySummary {
  categoryId: string;
  categoryPath: string;
  topCategoryId: string;
  topCategoryName: string;
  entryCount: number;
  totalAmount: number;
}

export interface MoneyFlowDashboardSummary {
  businessId: string;
  asOfDate: string;
  totalCashBalance: number;
  totalBankBalance: number;
  totalLiquidBalance: number;
  todayInflow: number;
  todayOutflow: number;
  todayNet: number;
  accountBalances: AccountBalanceSummary[];
}
