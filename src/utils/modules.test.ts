import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createInitialAuditLogs,
  createInitialCustomerLedger,
  createInitialCustomerRecords,
  createInitialManagedProducts,
  createInitialStockMovements,
  createInitialVendorLedger,
  createInitialVendorRecords,
  createSampleOcrDraft,
} from '../data/sampleModules';
import {
  ROLE_PERMISSIONS,
  calculateCustomerFinancials,
  calculateVendorFinancials,
  checkDuplicateContact,
  linkCustomerAndVendor,
  unlinkCustomerAndVendor,
} from './directoryLogic';
import {
  applyStockMovement,
  calculateOcrTotals,
  computeSellingPriceFromMargin,
  isDuplicateBarcode,
  parseProductCsv,
  suggestShortcutCode,
  validateOcrDraft,
} from './inventoryLogic';

describe('Product & Inventory Pure Logic', () => {
  it('auto-suggests unique shortcut initials (DL, HL, DM) and resolves collisions', () => {
    const existing: string[] = [];
    const dl = suggestShortcutCode('Dell Laptop', existing);
    assert.equal(dl, 'DL');
    existing.push(dl);

    const hl = suggestShortcutCode('HP Laptop', existing);
    assert.equal(hl, 'HL');
    existing.push(hl);

    const dm = suggestShortcutCode('Dell Monitor', existing);
    assert.equal(dm, 'DM');
    existing.push(dm);

    // Collision on another "Dell Laptop" must produce a distinct code
    const dl2 = suggestShortcutCode('Dell Laptop Pro', existing);
    assert.notEqual(dl2, 'DL');
    assert.ok(!existing.includes(dl2));
  });

  it('prevents duplicate barcodes while allowing editing the same product', () => {
    const products = createInitialManagedProducts();
    const first = products[0];
    assert.equal(isDuplicateBarcode(first.barcode, products), true);
    assert.equal(isDuplicateBarcode(first.barcode, products, first.id), false);
    assert.equal(isDuplicateBarcode('890999999', products), false);
  });

  it('computes selling price cleanly from percentage and flat margins', () => {
    assert.equal(computeSellingPriceFromMargin(100.1, 'percent', 20), 120.12);
    assert.equal(computeSellingPriceFromMargin(100.1, 'flat', 25.4), 125.5);
  });

  it('updates stock immutably and supports Cancellation reversal without deleting history', () => {
    const products = createInitialManagedProducts();
    const movements = createInitialStockMovements();
    const target = products[0];
    const startStock = target.stock;

    // 1. Confirmed Purchase adds decimal qty
    const afterPurchase = applyStockMovement(products, movements, {
      productId: target.id,
      type: 'Confirmed Purchase',
      deltaQty: 2.5,
      reference: 'PINV-TEST-01',
      employee: 'Karthik S.',
      notes: 'Test purchase',
    });
    assert.ok(afterPurchase.movement);
    assert.equal(afterPurchase.movement.previousQty, startStock);
    assert.equal(afterPurchase.movement.changedQty, 2.5);
    assert.equal(afterPurchase.movement.newQty, startStock + 2.5);

    // 2. Reversal creates a new Cancellation entry and preserves prior history
    const afterReverse = applyStockMovement(
      afterPurchase.products,
      afterPurchase.movements,
      {
        productId: target.id,
        type: 'Cancellation',
        deltaQty: -2.5,
        reference: 'REV-PINV-TEST-01',
        employee: 'Karthik S.',
        notes: 'Reversed purchase',
        reversedMovementId: afterPurchase.movement.id,
      },
    );
    assert.equal(afterReverse.products.find((p) => p.id === target.id)?.stock, startStock);
    assert.equal(afterReverse.movements.length, afterPurchase.movements.length + 1);
    const originalInHistory = afterReverse.movements.find(
      (m) => m.id === afterPurchase.movement!.id,
    );
    assert.equal(originalInHistory?.isReversed, true);
  });

  it('validates OCR drafts with decimal math, duplicate invoice, GST & total mismatches', () => {
    // Camera draft includes decimal price ₹100.10 & low-confidence warning
    const cameraDraft = createSampleOcrDraft('camera');
    const camTotals = calculateOcrTotals(cameraDraft);
    assert.ok(camTotals.subtotal > 0);
    assert.ok(cameraDraft.items.some((i) => i.purchasePrice === 100.1));

    // Upload draft includes intentional GST mismatch & total mismatch warnings
    const uploadDraft = createSampleOcrDraft('upload');
    const uploadWarnings = validateOcrDraft(uploadDraft, ['PUR-2026-4410']);
    assert.ok(uploadWarnings.some((w) => w.code === 'GST_MISMATCH'));
    assert.ok(uploadWarnings.some((w) => w.code === 'TOTAL_MISMATCH'));
    assert.ok(uploadWarnings.some((w) => w.code === 'LOW_CONFIDENCE'));

    // Duplicate invoice number triggers error warning
    const dupDraft = createSampleOcrDraft('upload', 'dup_bill.pdf', true);
    const dupWarnings = validateOcrDraft(dupDraft, ['PUR-2026-4410']);
    assert.ok(dupWarnings.some((w) => w.code === 'DUPLICATE_INVOICE' && w.severity === 'error'));
  });

  it('parses valid CSV product rows and skips duplicate barcodes or invalid rows', () => {
    const products = createInitialManagedProducts();
    const csv = `Name,SellingPrice,PurchasePrice,Stock,Unit,Barcode,Category
Dell Monitor 24 Test,12450.50,9800,6,Nos,8907771,monitors
Duplicate Barcode Item,500,300,5,Nos,${products[0].barcode},other
Missing Price Item,,100,2,Nos,8907772,other`;

    const res = parseProductCsv(csv, products);
    assert.equal(res.imported.length, 1);
    assert.equal(res.imported[0].name, 'Dell Monitor 24 Test');
    assert.equal(res.imported[0].price, 12450.5);
    assert.equal(res.skipped.length, 2);
  });
});

describe('Customer & Vendor Directories, Linking & RBAC Logic', () => {
  it('detects duplicate mobile/GSTIN and opposite-role matches without auto-merging or auto-linking', () => {
    const customers = createInitialCustomerRecords();
    const vendors = createInitialVendorRecords();

    // Apex Tech exists in both directories with phone 9820177412 and GSTIN 33AABCA8412K1Z5
    const check = checkDuplicateContact(customers, vendors, {
      phone: '9820177412',
      gstin: '33AABCA8412K1Z5',
    });

    assert.equal(check.sameRoleMatches.length, 1);
    assert.equal(check.oppositeRoleSuggestions.length, 1);
    assert.equal(check.sameRoleMatches[0].name, 'Apex Tech Solutions Pvt Ltd');
    assert.equal(check.oppositeRoleSuggestions[0].name, 'Apex Tech Solutions Pvt Ltd');
  });

  it('links and unlinks Customer & Vendor while keeping financial ledgers 100% separate', () => {
    const customers = createInitialCustomerRecords();
    const vendors = createInitialVendorRecords();
    const customerLedger = createInitialCustomerLedger();
    const vendorLedger = createInitialVendorLedger();
    const auditLogs = createInitialAuditLogs();

    const apexCustomer = customers.find((c) => c.id === 'cust-3')!;
    const apexVendor = vendors.find((v) => v.id === 'vend-1')!;

    const beforeCustFin = calculateCustomerFinancials(apexCustomer, customerLedger);
    const beforeVendFin = calculateVendorFinancials(apexVendor, vendorLedger);

    // Link explicitly
    const linked = linkCustomerAndVendor({
      customers,
      vendors,
      auditLogs,
      customerId: apexCustomer.id,
      vendorId: apexVendor.id,
      actor: 'Karthik S.',
      actorRole: 'Owner / Admin',
    });

    const linkedCust = linked.customers.find((c) => c.id === apexCustomer.id)!;
    const linkedVend = linked.vendors.find((v) => v.id === apexVendor.id)!;
    assert.equal(linkedCust.linkedVendorId, apexVendor.id);
    assert.equal(linkedVend.linkedCustomerId, apexCustomer.id);
    assert.equal(linked.auditLogs.length, auditLogs.length + 2);

    // Verify balances remain strictly separate (never combined or offset)
    const afterCustFin = calculateCustomerFinancials(linkedCust, customerLedger);
    const afterVendFin = calculateVendorFinancials(linkedVend, vendorLedger);
    assert.deepEqual(afterCustFin, beforeCustFin);
    assert.deepEqual(afterVendFin, beforeVendFin);
    assert.notEqual(afterCustFin.outstandingBalance, afterVendFin.outstandingPayable);

    // Unlink explicitly
    const unlinked = unlinkCustomerAndVendor({
      customers: linked.customers,
      vendors: linked.vendors,
      auditLogs: linked.auditLogs,
      customerId: apexCustomer.id,
      vendorId: apexVendor.id,
      actor: 'Karthik S.',
      actorRole: 'Owner / Admin',
    });
    assert.equal(
      unlinked.customers.find((c) => c.id === apexCustomer.id)?.linkedVendorId,
      undefined,
    );
    assert.equal(
      unlinked.vendors.find((v) => v.id === apexVendor.id)?.linkedCustomerId,
      undefined,
    );
    assert.equal(unlinked.auditLogs.length, linked.auditLogs.length + 2);
  });

  it('enforces RBAC role permissions across Owner/Admin, Store Manager, and Billing Staff', () => {
    assert.equal(ROLE_PERMISSIONS.admin.canEditBankDetails, true);
    assert.equal(ROLE_PERMISSIONS.admin.canChangeOpeningBalance, true);
    assert.equal(ROLE_PERMISSIONS.admin.canLinkUnlink, true);

    assert.equal(ROLE_PERMISSIONS.manager.canEdit, true);
    assert.equal(ROLE_PERMISSIONS.manager.canEditBankDetails, false);
    assert.equal(ROLE_PERMISSIONS.manager.canDeactivate, false);

    assert.equal(ROLE_PERMISSIONS.cashier.canAdd, true);
    assert.equal(ROLE_PERMISSIONS.cashier.canViewFinancials, false);
    assert.equal(ROLE_PERMISSIONS.cashier.canLinkUnlink, false);
  });
});
