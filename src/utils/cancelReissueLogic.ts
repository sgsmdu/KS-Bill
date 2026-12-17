import { CASH_BILL_CUSTOMER } from '../data/catalog';
import { BusinessFeatureFlags } from '../types/adminSettings';
import {
  BillDiscount,
  CartItem,
  CompletedBill,
  Customer,
  PaymentMethod,
} from '../types/billing';
import { CustomerLedgerEntry } from '../types/directory';
import { ManagedProduct, StockMovement, StockSyncStatus } from '../types/inventory';
import { AuthSession, BillAuditEntry } from '../types/platform';
import { calculateBillSummary, generateInvoiceNumber } from './billing';
import { roundMoney } from './inventoryLogic';
import {
  cancelOrReturnInvoiceAtomic,
  confirmInvoiceWithStockAtomic,
} from './itemRecipeLogic';
import { generateUuid } from './money';

export interface CancelAndReissueInput {
  session: AuthSession;
  businessId: string;
  storeId: string;
  originalBillId: string;
  reason: string;
  nextItems: CartItem[];
  nextCustomer?: Customer;
  nextBillDiscount?: BillDiscount;
  nextTaxEnabled?: boolean;
  nextRoundOffEnabled?: boolean;
  nextPaymentMethod: PaymentMethod;
  nextAmountTendered: number;
  nextNote?: string;
  items: ManagedProduct[];
  movements: StockMovement[];
  invoices: CompletedBill[];
  currentInvoiceCounter: number;
  featureFlags: BusinessFeatureFlags;
  customerLedger: CustomerLedgerEntry[];
  syncStatus?: StockSyncStatus;
}

export interface CancelAndReissueResult {
  cancelledBill: CompletedBill;
  reissuedBill: CompletedBill;
  items: ManagedProduct[];
  movements: StockMovement[];
  invoices: CompletedBill[];
  nextInvoiceCounter: number;
  customerLedger: CustomerLedgerEntry[];
  auditEntry: BillAuditEntry;
}

function formatNowLabel(): string {
  return new Date().toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateLabel(): string {
  return new Date().toLocaleDateString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Atomically cancels an existing confirmed bill (reason required) and issues a brand-new
 * invoice linked via `reissuedFromInvoiceNumber`.
 *
 * - Only Admin (or Super Admin in Billing mode) can perform Cancel + Reissue.
 * - Cancelled invoice numbers are NEVER reused; counter always advances by +1.
 * - Stock movements and customer ledger payments are reversed and reposted atomically.
 * - Produces a full before/after BillAuditEntry.
 */
export function cancelAndReissueInvoiceAtomic(
  input: CancelAndReissueInput,
): CancelAndReissueResult {
  if (input.session.role !== 'admin' && input.session.role !== 'super_admin') {
    throw new Error('Only Admin can edit a saved bill via Cancel + Reissue.');
  }

  const trimmedReason = input.reason.trim();
  if (!trimmedReason) {
    throw new Error('A cancellation reason is required to Cancel + Reissue a bill.');
  }

  if (input.nextItems.length === 0) {
    throw new Error('Reissued bill must contain at least one item.');
  }

  const targetBill = input.invoices.find(
    (inv) => inv.id === input.originalBillId || inv.invoiceNumber === input.originalBillId,
  );
  if (!targetBill) {
    throw new Error(`Original bill not found: ${input.originalBillId}`);
  }
  if (targetBill.status === 'Cancelled' || targetBill.status === 'Returned') {
    throw new Error(`Invoice ${targetBill.invoiceNumber} is already ${targetBill.status}.`);
  }

  // Ensure new invoice number never collides with or reuses the cancelled number
  let candidateCounter = Math.max(1, input.currentInvoiceCounter);
  let newInvoiceNumber = generateInvoiceNumber(candidateCounter);
  const existingNumbers = new Set(input.invoices.map((i) => i.invoiceNumber.toUpperCase()));
  while (
    newInvoiceNumber.toUpperCase() === targetBill.invoiceNumber.toUpperCase() ||
    existingNumbers.has(newInvoiceNumber.toUpperCase())
  ) {
    candidateCounter += 1;
    newInvoiceNumber = generateInvoiceNumber(candidateCounter);
  }
  const nextInvoiceCounter = candidateCounter + 1;

  // 1. Reverse original bill stock movements
  const cancelledRes = cancelOrReturnInvoiceAtomic({
    businessId: input.businessId,
    invoiceId: targetBill.id || targetBill.invoiceNumber,
    mode: 'Cancelled',
    reason: trimmedReason,
    items: input.items,
    movements: input.movements,
    invoices: input.invoices,
    actorName: input.session.displayName,
    syncStatus: input.syncStatus,
  });

  // 2. Build and confirm reissued bill with fresh invoice number & link
  const nextDiscount = input.nextBillDiscount ?? targetBill.billDiscount;
  const nextTaxEnabled = input.nextTaxEnabled ?? targetBill.taxEnabled;
  const nextRoundOffEnabled = input.nextRoundOffEnabled ?? true;
  const nextCustomer = input.nextCustomer ?? targetBill.customer;
  const nextSummary = calculateBillSummary(
    input.nextItems,
    nextDiscount,
    nextTaxEnabled,
    nextRoundOffEnabled,
  );
  const timestampLabel = formatNowLabel();

  const reissuedDraft: CompletedBill = {
    id: generateUuid(),
    businessId: input.businessId,
    invoiceNumber: newInvoiceNumber,
    createdAt: timestampLabel,
    customer: nextCustomer,
    items: input.nextItems,
    summary: nextSummary,
    billDiscount: nextDiscount,
    taxEnabled: nextTaxEnabled,
    paymentMethod: input.nextPaymentMethod,
    amountTendered: input.nextAmountTendered,
    changeDue: Math.max(0, roundMoney(input.nextAmountTendered - nextSummary.grandTotal)),
    note:
      (input.nextNote ?? targetBill.note) ||
      `Reissued from #${targetBill.invoiceNumber}`,
    modeUsed: targetBill.modeUsed,
    status: 'Confirmed',
    reissuedFromBillId: targetBill.id,
    reissuedFromInvoiceNumber: targetBill.invoiceNumber,
  };

  const confirmedRes = confirmInvoiceWithStockAtomic({
    businessId: input.businessId,
    bill: reissuedDraft,
    items: cancelledRes.items,
    movements: cancelledRes.movements,
    featureFlags: input.featureFlags,
    actorName: input.session.displayName,
    syncStatus: input.syncStatus,
  });

  const cancelledWithLink: CompletedBill = {
    ...cancelledRes.bill,
    reissuedToInvoiceNumber: newInvoiceNumber,
  };

  const finalInvoices = [
    confirmedRes.bill,
    ...cancelledRes.invoices.map((inv) =>
      inv.invoiceNumber === targetBill.invoiceNumber && inv.id === targetBill.id
        ? cancelledWithLink
        : inv,
    ),
  ];

  // 3. Reverse old customer ledger entries & repost new customer ledger entries
  const todayLabel = formatDateLabel();
  const receiptRefForOrig = `RCPT-${targetBill.invoiceNumber.slice(-4)}`;
  const nextLedger = input.customerLedger.map((entry) => {
    if (
      entry.status === 'Confirmed' &&
      entry.customerId === targetBill.customer.id &&
      (entry.reference === targetBill.invoiceNumber ||
        entry.reference === receiptRefForOrig ||
        entry.notes.includes(targetBill.invoiceNumber))
    ) {
      return {
        ...entry,
        status: 'Cancelled' as const,
        notes: `${entry.notes} (Cancelled & reissued as ${newInvoiceNumber}: ${trimmedReason})`,
      };
    }
    return entry;
  });

  if (nextCustomer.id && nextCustomer.id !== CASH_BILL_CUSTOMER.id && nextCustomer.type !== 'Cash Bill') {
    const newInvoiceLedger: CustomerLedgerEntry = {
      id: generateUuid(),
      businessId: input.businessId,
      customerId: nextCustomer.id,
      date: todayLabel,
      reference: newInvoiceNumber,
      type: 'Sales Invoice',
      debit: roundMoney(nextSummary.grandTotal),
      credit: 0,
      paymentMode: input.nextPaymentMethod,
      status: 'Confirmed',
      notes: `Reissued from #${targetBill.invoiceNumber} (${trimmedReason})`,
    };
    const paidAmt = roundMoney(Math.min(input.nextAmountTendered, nextSummary.grandTotal));
    if (paidAmt > 0) {
      const newPayLedger: CustomerLedgerEntry = {
        id: generateUuid(),
        businessId: input.businessId,
        customerId: nextCustomer.id,
        date: todayLabel,
        reference: `RCPT-${newInvoiceNumber.slice(-4)}`,
        type: 'Payment Received',
        debit: 0,
        credit: paidAmt,
        paymentMode: input.nextPaymentMethod,
        status: 'Confirmed',
        notes: `Reposted payment for ${newInvoiceNumber} (reissued from #${targetBill.invoiceNumber})`,
      };
      nextLedger.unshift(newPayLedger, newInvoiceLedger);
    } else {
      nextLedger.unshift(newInvoiceLedger);
    }
  }

  // 4. Create immutable BillAuditEntry with who, when, reason, before/after
  const auditEntry: BillAuditEntry = {
    id: generateUuid(),
    businessId: input.businessId,
    storeId: input.storeId,
    action: 'cancel_reissue',
    actorEmail: input.session.email,
    actorName: input.session.displayName,
    actorRole: input.session.role,
    timestamp: new Date().toISOString(),
    reason: trimmedReason,
    originalBillId: targetBill.id || targetBill.invoiceNumber,
    originalInvoiceNumber: targetBill.invoiceNumber,
    reissuedBillId: confirmedRes.bill.id || newInvoiceNumber,
    reissuedInvoiceNumber: newInvoiceNumber,
    before: {
      invoiceNumber: targetBill.invoiceNumber,
      grandTotal: targetBill.summary.grandTotal,
      paymentMethod: targetBill.paymentMethod,
      amountTendered: targetBill.amountTendered,
      customerName: targetBill.customer.name,
      itemCount: targetBill.items.length,
      items: targetBill.items.map((i) => ({
        productId: i.productId,
        name: i.shortName || i.name,
        qty: i.qty,
        rate: i.rate,
      })),
    },
    after: {
      invoiceNumber: newInvoiceNumber,
      grandTotal: nextSummary.grandTotal,
      paymentMethod: input.nextPaymentMethod,
      amountTendered: input.nextAmountTendered,
      customerName: nextCustomer.name,
      itemCount: input.nextItems.length,
      items: input.nextItems.map((i) => ({
        productId: i.productId,
        name: i.shortName || i.name,
        qty: i.qty,
        rate: i.rate,
      })),
    },
  };

  return {
    cancelledBill: cancelledWithLink,
    reissuedBill: confirmedRes.bill,
    items: confirmedRes.items,
    movements: confirmedRes.movements,
    invoices: finalInvoices,
    nextInvoiceCounter,
    customerLedger: nextLedger,
    auditEntry,
  };
}
