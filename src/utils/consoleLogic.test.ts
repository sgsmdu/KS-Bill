import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialPlatformState, isAddonCompleted } from '../data/platformSeed';
import {
  computeConsoleDashboardMetrics,
  getRenewalDueStores,
  recordRenewalPayment,
} from './consoleLogic';
import { createStoreFromWizard } from '../services/platformStore';
import { resolveLoginForGoogleEmail } from '../auth/authzProvider';
import { deriveLicenceStatus } from './licenceLogic';

test('Phase 2: Console dashboard metrics & renewal-due list match seeded stores', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const state = createInitialPlatformState(ref);

  // Internal store must exist and never expire
  const internal = state.stores.find((s) => s.isInternalCompanyStore);
  assert.ok(internal);
  assert.equal(internal.companyName, 'KS Billing Company');
  assert.equal(internal.licence.noExpiry, true);
  assert.equal(deriveLicenceStatus(internal.licence, '2035-01-01'), 'Active');

  const metrics = computeConsoleDashboardMetrics(state, ref);
  assert.equal(metrics.totalCustomerStores, 4);
  assert.equal(metrics.activeLicences, 3); // muruganEnt (Active), muruganKitchen (Expiring), kovai (Trial)
  assert.equal(metrics.trialsEndingIn7Days, 1); // kovai
  assert.equal(metrics.expiringIn30Days, 2); // kovai (7d) + muruganKitchen (18d)
  assert.equal(metrics.expiredCount, 1); // madurai
  assert.equal(metrics.thisMonthSalesInr, 3000);
  assert.equal(metrics.pendingPaymentsCount, 1);

  const due = getRenewalDueStores(state.stores, ref);
  assert.ok(due.some((d) => d.store.id === 'store-madurai-expired'));
  assert.ok(due.some((d) => d.store.id === 'store-murugan-kitchen'));
});

test('Phase 2: New Shop Wizard creates store, drops build_on_process add-ons, and lets owner Gmail sign in', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const state = createInitialPlatformState(ref);

  const { nextState, createdStore } = createStoreFromWizard(state, {
    companyName: 'Trichy Tech Mart',
    ownerName: 'Arjun',
    ownerEmail: 'arjun.trichy@gmail.com',
    ownerPhone: '9840098400',
    shopType: 'Computer Shop',
    fieldPack: 'Standard POS',
    presetType: 'computer_shop',
    planMode: 'yearly',
    startDate: '2026-12-16',
    amountInr: 3000,
    businessUnits: [
      { name: 'Trichy Tech GST', gstType: 'with_gst', gstin: '33AAACT1111A1Z1' },
      { name: 'Trichy Tech Counter', gstType: 'without_gst' },
    ],
    enabledAddons: ['inventory_stock', 'eway_bill', 'loyalty_crm', 'tally_export'], // completed kept; build_on_process stripped
    allowedBillingModes: ['touch', 'normal'],
    templateSelection: { format: 'a4', language: 'en', sharePdfStyle: 'a4' },
    users: [
      { name: 'Arjun', email: 'arjun.trichy@gmail.com', role: 'admin', businessAccess: 'both' },
    ],
    createdByEmail: 'ksbilling.owner@gmail.com',
  });

  assert.equal(createdStore.enabledAddons.includes('inventory_stock'), true);
  assert.equal(createdStore.enabledAddons.includes('eway_bill'), true);
  assert.equal(isAddonCompleted('eway_bill'), true);
  assert.equal(createdStore.enabledAddons.includes('loyalty_crm'), false);
  assert.equal(isAddonCompleted('loyalty_crm'), false);

  const login = resolveLoginForGoogleEmail('arjun.trichy@gmail.com', nextState);
  assert.equal(login.authorized, true);
  if (login.authorized) {
    assert.equal(login.session.role, 'admin');
    assert.equal(login.session.storeId, createdStore.id);
  }
});

test('Phase 2: Record payment / renewal extends expired store by 1 year and adds paid sale + history', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const state = createInitialPlatformState(ref);
  const expired = state.stores.find((s) => s.id === 'store-madurai-expired')!;
  assert.equal(deriveLicenceStatus(expired.licence, ref), 'Expired');

  const renewedState = recordRenewalPayment(state, {
    storeId: expired.id,
    amountInr: 3000,
    paymentMode: 'UPI',
    reference: 'UPI-REN-MDU-2',
    changedBy: 'ksbilling.owner@gmail.com',
    referenceDate: ref,
  });

  const updated = renewedState.stores.find((s) => s.id === expired.id)!;
  assert.equal(deriveLicenceStatus(updated.licence, ref), 'Active');
  assert.equal(updated.licence.endDate, '2027-12-16');
  assert.equal(updated.licence.history.length, expired.licence.history.length + 1);
  assert.equal(renewedState.sales[0].status, 'Paid');
});
