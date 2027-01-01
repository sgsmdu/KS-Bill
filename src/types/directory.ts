export type PartyRole = 'customer' | 'vendor';

export type UserRole = 'admin' | 'manager' | 'cashier';

export interface RolePermissions {
  role: UserRole;
  label: string;
  canAdd: boolean;
  canEdit: boolean;
  canDeactivate: boolean;
  canViewFinancials: boolean;
  canChangeOpeningBalance: boolean;
  canChangeCreditLimit: boolean;
  canEditBankDetails: boolean;
  canLinkUnlink: boolean;
}

export interface AuditLogEntry {
  id: string;
  entityType: PartyRole;
  entityId: string;
  action: 'Created' | 'Updated' | 'Deactivated' | 'Reactivated' | 'Linked' | 'Unlinked' | 'Payment Recorded';
  actor: string;
  actorRole: string;
  timestamp: string;
  summary: string;
}

export interface PartyBaseRecord {
  id: string;
  businessId?: string;
  name: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  gstin?: string;
  businessName?: string;
  contactPerson?: string;
  address?: string;
  billingAddress?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  notes?: string;
  openingBalance: number;
  status: 'active' | 'inactive';
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface CustomerRecord extends PartyBaseRecord {
  role: 'customer';
  customerType: 'Retail' | 'Business' | 'Wholesale';
  deliveryAddress?: string;
  creditLimit: number;
  preferredLanguage: 'English' | 'Tamil';
  whatsappOptIn: boolean;
  linkedVendorId?: string;
}

export interface VendorRecord extends PartyBaseRecord {
  role: 'vendor';
  vendorType: 'GST' | 'Non-GST';
  bankName?: string;
  accountHolderName?: string;
  accountNumber?: string;
  ifsc?: string;
  upiId?: string;
  creditPeriodDays: number;
  linkedCustomerId?: string;
}

export type CustomerLedgerEntryType =
  | 'Opening Balance'
  | 'Sales Invoice'
  | 'Payment Received'
  | 'Sales Return'
  | 'Credit Note';

export interface CustomerLedgerEntry {
  id: string;
  businessId?: string;
  customerId: string;
  date: string;
  reference: string;
  type: CustomerLedgerEntryType;
  debit: number;
  credit: number;
  paymentMode?: string;
  notes: string;
  status: 'Confirmed' | 'Cancelled';
}

export interface CustomerEstimate {
  id: string;
  customerId: string;
  estimateNumber: string;
  date: string;
  itemCount: number;
  amount: number;
  status: 'Draft' | 'Sent' | 'Accepted' | 'Expired';
}

export type VendorLedgerEntryType =
  | 'Opening Balance'
  | 'Purchase Bill'
  | 'Payment Made'
  | 'Vendor Advance'
  | 'Advance Applied'
  | 'Purchase Return'
  | 'Debit Note';

export interface VendorLedgerEntry {
  id: string;
  businessId?: string;
  vendorId: string;
  purchaseBillId?: string;
  date: string;
  reference: string;
  type: VendorLedgerEntryType;
  credit: number; // increases payable
  debit: number; // reduces payable (payment made / return)
  paymentMode?: string;
  notes: string;
  status: 'Confirmed' | 'Cancelled';
}

export interface PurchaseBillRecord {
  id: string;
  vendorId: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  itemCount: number;
  totalQty: number;
  subtotal: number;
  gstTotal: number;
  grandTotal: number;
  status: 'Confirmed' | 'Cancelled';
  source: 'OCR Camera' | 'OCR Upload' | 'Manual';
}

export interface DuplicateCheckResult {
  sameRoleMatches: { id: string; name: string; phone: string; gstin?: string; reason: string }[];
  oppositeRoleSuggestions: { id: string; name: string; phone: string; gstin?: string; reason: string }[];
}
