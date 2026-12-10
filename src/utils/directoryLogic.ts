import {
  AuditLogEntry,
  CustomerLedgerEntry,
  CustomerRecord,
  DuplicateCheckResult,
  PartyBaseRecord,
  RolePermissions,
  UserRole,
  VendorLedgerEntry,
  VendorRecord,
} from '../types/directory';
import { roundMoney } from './inventoryLogic';

export const ROLE_PERMISSIONS: Record<UserRole, RolePermissions> = {
  admin: {
    role: 'admin',
    label: 'Owner / Admin',
    canAdd: true,
    canEdit: true,
    canDeactivate: true,
    canViewFinancials: true,
    canChangeOpeningBalance: true,
    canChangeCreditLimit: true,
    canEditBankDetails: true,
    canLinkUnlink: true,
  },
  manager: {
    role: 'manager',
    label: 'Store Manager',
    canAdd: true,
    canEdit: true,
    canDeactivate: false,
    canViewFinancials: true,
    canChangeOpeningBalance: false,
    canChangeCreditLimit: true,
    canEditBankDetails: false,
    canLinkUnlink: true,
  },
  cashier: {
    role: 'cashier',
    label: 'Billing Staff',
    canAdd: true,
    canEdit: false,
    canDeactivate: false,
    canViewFinancials: false,
    canChangeOpeningBalance: false,
    canChangeCreditLimit: false,
    canEditBankDetails: false,
    canLinkUnlink: false,
  },
};

export function normalizeDigits(phone: string): string {
  return phone.replace(/[^\d]/g, '').slice(-10);
}

/**
 * Checks for possible duplicate mobile number or GSTIN in the same directory
 * and possible link suggestions in the opposite directory.
 * NEVER auto-merges or auto-links records.
 */
export function checkDuplicateContact(
  sameRoleRecords: PartyBaseRecord[],
  oppositeRoleRecords: PartyBaseRecord[],
  candidate: { phone?: string; gstin?: string },
  excludeId?: string,
): DuplicateCheckResult {
  const cleanPhone = normalizeDigits(candidate.phone || '');
  const cleanGstin = (candidate.gstin || '').trim().toUpperCase();

  const findMatches = (list: PartyBaseRecord[], skipId?: string) => {
    const out: { id: string; name: string; phone: string; gstin?: string; reason: string }[] = [];
    for (const rec of list) {
      if (skipId && rec.id === skipId) continue;
      const phoneMatch = cleanPhone.length >= 8 && normalizeDigits(rec.phone) === cleanPhone;
      const gstinMatch =
        cleanGstin.length >= 10 && (rec.gstin || '').trim().toUpperCase() === cleanGstin;
      if (phoneMatch || gstinMatch) {
        const reasons: string[] = [];
        if (phoneMatch) reasons.push('Matching Mobile Number');
        if (gstinMatch) reasons.push('Matching GSTIN');
        out.push({
          id: rec.id,
          name: rec.name,
          phone: rec.phone,
          gstin: rec.gstin,
          reason: reasons.join(' & '),
        });
      }
    }
    return out;
  };

  return {
    sameRoleMatches: findMatches(sameRoleRecords, excludeId),
    oppositeRoleSuggestions: findMatches(oppositeRoleRecords),
  };
}

export function calculateCustomerFinancials(
  customer: CustomerRecord,
  entries: CustomerLedgerEntry[],
): {
  totalSales: number;
  totalReceived: number;
  outstandingBalance: number;
  lastPurchaseDate: string | null;
} {
  const relevant = entries.filter(
    (e) => e.customerId === customer.id && e.status === 'Confirmed',
  );
  let totalSales = 0;
  let totalReceived = 0;
  let balance = customer.openingBalance;
  let lastPurchaseDate: string | null = null;

  for (const e of relevant) {
    if (e.type === 'Sales Invoice') {
      totalSales = roundMoney(totalSales + e.debit);
      if (!lastPurchaseDate) lastPurchaseDate = e.date;
    }
    if (e.type === 'Payment Received') {
      totalReceived = roundMoney(totalReceived + e.credit);
    }
    if (e.type !== 'Opening Balance') {
      balance = roundMoney(balance + e.debit - e.credit);
    }
  }

  return {
    totalSales,
    totalReceived,
    outstandingBalance: balance,
    lastPurchaseDate,
  };
}

export function calculateVendorFinancials(
  vendor: VendorRecord,
  entries: VendorLedgerEntry[],
): {
  totalPurchases: number;
  totalPaid: number;
  outstandingPayable: number;
  lastPurchaseDate: string | null;
} {
  const relevant = entries.filter(
    (e) => e.vendorId === vendor.id && e.status === 'Confirmed',
  );
  let totalPurchases = 0;
  let totalPaid = 0;
  let payable = vendor.openingBalance;
  let lastPurchaseDate: string | null = null;

  for (const e of relevant) {
    if (e.type === 'Purchase Bill') {
      totalPurchases = roundMoney(totalPurchases + e.credit);
      if (!lastPurchaseDate) lastPurchaseDate = e.date;
    }
    if (e.type === 'Payment Made') {
      totalPaid = roundMoney(totalPaid + e.debit);
    }
    if (e.type !== 'Opening Balance') {
      payable = roundMoney(payable + e.credit - e.debit);
    }
  }

  return {
    totalPurchases,
    totalPaid,
    outstandingPayable: payable,
    lastPurchaseDate,
  };
}

/**
 * Links a Customer record and a Vendor record by explicit user confirmation.
 * STRICT RULE: Never merges records or financial ledgers.
 */
export function linkCustomerAndVendor(params: {
  customers: CustomerRecord[];
  vendors: VendorRecord[];
  auditLogs: AuditLogEntry[];
  customerId: string;
  vendorId: string;
  actor: string;
  actorRole: string;
}): {
  customers: CustomerRecord[];
  vendors: VendorRecord[];
  auditLogs: AuditLogEntry[];
} {
  const { customers, vendors, auditLogs, customerId, vendorId, actor, actorRole } = params;
  const cust = customers.find((c) => c.id === customerId);
  const vend = vendors.find((v) => v.id === vendorId);
  if (!cust || !vend) return { customers, vendors, auditLogs };

  const now = new Date().toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const nextCustomers = customers.map((c) =>
    c.id === customerId
      ? { ...c, linkedVendorId: vendorId, updatedAt: now, updatedBy: actor }
      : c.linkedVendorId === vendorId
        ? { ...c, linkedVendorId: undefined }
        : c,
  );

  const nextVendors = vendors.map((v) =>
    v.id === vendorId
      ? { ...v, linkedCustomerId: customerId, updatedAt: now, updatedBy: actor }
      : v.linkedCustomerId === customerId
        ? { ...v, linkedCustomerId: undefined }
        : v,
  );

  const newLogs: AuditLogEntry[] = [
    {
      id: `aud-link-c-${Date.now()}`,
      entityType: 'customer',
      entityId: customerId,
      action: 'Linked',
      actor,
      actorRole,
      timestamp: now,
      summary: `Linked to Vendor "${vend.name}" (ledgers kept completely separate).`,
    },
    {
      id: `aud-link-v-${Date.now() + 1}`,
      entityType: 'vendor',
      entityId: vendorId,
      action: 'Linked',
      actor,
      actorRole,
      timestamp: now,
      summary: `Linked to Customer "${cust.name}" (ledgers kept completely separate).`,
    },
  ];

  return {
    customers: nextCustomers,
    vendors: nextVendors,
    auditLogs: [...newLogs, ...auditLogs],
  };
}

/**
 * Unlinks Customer and Vendor without deleting either record or any financial transaction.
 */
export function unlinkCustomerAndVendor(params: {
  customers: CustomerRecord[];
  vendors: VendorRecord[];
  auditLogs: AuditLogEntry[];
  customerId: string;
  vendorId: string;
  actor: string;
  actorRole: string;
}): {
  customers: CustomerRecord[];
  vendors: VendorRecord[];
  auditLogs: AuditLogEntry[];
} {
  const { customers, vendors, auditLogs, customerId, vendorId, actor, actorRole } = params;
  const cust = customers.find((c) => c.id === customerId);
  const vend = vendors.find((v) => v.id === vendorId);
  if (!cust || !vend) return { customers, vendors, auditLogs };

  const now = new Date().toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const nextCustomers = customers.map((c) =>
    c.id === customerId
      ? { ...c, linkedVendorId: undefined, updatedAt: now, updatedBy: actor }
      : c,
  );

  const nextVendors = vendors.map((v) =>
    v.id === vendorId
      ? { ...v, linkedCustomerId: undefined, updatedAt: now, updatedBy: actor }
      : v,
  );

  const newLogs: AuditLogEntry[] = [
    {
      id: `aud-unlink-c-${Date.now()}`,
      entityType: 'customer',
      entityId: customerId,
      action: 'Unlinked',
      actor,
      actorRole,
      timestamp: now,
      summary: `Unlinked from Vendor "${vend.name}". Both records and ledgers retained.`,
    },
    {
      id: `aud-unlink-v-${Date.now() + 1}`,
      entityType: 'vendor',
      entityId: vendorId,
      action: 'Unlinked',
      actor,
      actorRole,
      timestamp: now,
      summary: `Unlinked from Customer "${cust.name}". Both records and ledgers retained.`,
    },
  ];

  return {
    customers: nextCustomers,
    vendors: nextVendors,
    auditLogs: [...newLogs, ...auditLogs],
  };
}
