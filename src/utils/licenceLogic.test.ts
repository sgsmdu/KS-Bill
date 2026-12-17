import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialPlatformState } from '../data/platformSeed';
import {
  applyLicenceChange,
  canAssignStoreUser,
  deriveLicenceStatus,
  getAllowedBusinessIdsForUser,
  isLicenceUsableForNewBills,
  isTrialAllowedForOwner,
  recordTrialUsed,
} from './licenceLogic';
import { createStoreFromWizard } from '../services/platformStore';

test('Phase 1: Trial is 7 days free, one trial per owner email+phone, and converting keeps store data', () => {
  const ref = new Date('2026-12-16T10:00:00Z');
  const state = createInitialPlatformState(ref);

  // Kovai store already used trial for kovaitech@gmail.com / 9443288109
  const byEmail = isTrialAllowedForOwner(state.trialUsed, 'KOVAITECH@gmail.com', '9999999999');
  assert.equal(byEmail.allowed, false);

  const byPhone = isTrialAllowedForOwner(state.trialUsed, 'other@gmail.com', '+91 94432 88109');
  assert.equal(byPhone.allowed, false);

  const fresh = isTrialAllowedForOwner(state.trialUsed, 'fresh@gmail.com', '9876543210');
  assert.equal(fresh.allowed, true);

  // Creating a second trial for same phone must fail
  assert.throws(() => {
    createStoreFromWizard(state, {
      companyName: 'Duplicate Trial Shop',
      ownerName: 'Prakash',
      ownerEmail: 'secondmail@gmail.com',
      ownerPhone: '9443288109',
      shopType: 'Retail',
      fieldPack: 'Standard POS',
      presetType: 'retail',
      planMode: 'trial',
      startDate: '2026-12-16',
      businessUnits: [{ name: 'Dup Shop', gstType: 'without_gst' }],
      enabledAddons: ['inventory_stock'],
      allowedBillingModes: ['touch'],
      templateSelection: { format: 'thermal80', language: 'en', sharePdfStyle: 'a4' },
      users: [],
      createdByEmail: 'ksbilling.owner@gmail.com',
    });
  }, /trial was already used/i);

  // Converting trial store to paid yearly preserves businessUnits & appends history row
  const kovai = state.stores.find((s) => s.id === 'store-kovai-trial')!;
  const origBizIds = kovai.businessUnits.map((b) => b.businessId);
  const upgraded = applyLicenceChange(kovai.licence, {
    storeId: kovai.id,
    mode: 'yearly',
    startDate: '2026-12-16',
    amountInr: 3000,
    paymentReference: 'UPI-KOVAI-1',
    changedBy: 'ksbilling.owner@gmail.com',
  });
  assert.equal(upgraded.mode, 'yearly');
  assert.equal(upgraded.amountInr, 3000);
  assert.equal(upgraded.history.length, kovai.licence.history.length + 1);
  assert.deepEqual(
    kovai.businessUnits.map((b) => b.businessId),
    origBizIds,
  );
});

test('Phase 1: Licence modes validation (monthly requires price, yearly defaults 3000, complimentary requires reason)', () => {
  const base = createInitialPlatformState(new Date('2026-12-16T00:00:00Z')).stores[1].licence;

  // Monthly without price fails
  assert.throws(() => {
    applyLicenceChange(base, {
      storeId: 's1',
      mode: 'monthly',
      startDate: '2026-12-16',
      changedBy: 'admin',
    });
  }, /valid price/i);

  // Monthly with price succeeds
  const monthly = applyLicenceChange(base, {
    storeId: 's1',
    mode: 'monthly',
    startDate: '2026-12-16',
    amountInr: 499,
    changedBy: 'admin',
  });
  assert.equal(monthly.amountInr, 499);
  assert.equal(monthly.endDate, '2027-01-16');

  // Yearly defaults to INR 3,000
  const yearly = applyLicenceChange(base, {
    storeId: 's1',
    mode: 'yearly',
    startDate: '2026-12-16',
    changedBy: 'admin',
  });
  assert.equal(yearly.amountInr, 3000);
  assert.equal(yearly.endDate, '2027-12-16');

  // Complimentary without reason fails
  assert.throws(() => {
    applyLicenceChange(base, {
      storeId: 's1',
      mode: 'complimentary',
      startDate: '2026-12-16',
      noExpiry: true,
      changedBy: 'admin',
    });
  }, /requires a reason/i);

  // Complimentary with reason + noExpiry succeeds
  const comp = applyLicenceChange(base, {
    storeId: 's1',
    mode: 'complimentary',
    startDate: '2026-12-16',
    noExpiry: true,
    complimentaryReason: 'partner',
    changedBy: 'admin',
  });
  assert.equal(comp.noExpiry, true);
  assert.equal(comp.endDate, null);
  assert.equal(deriveLicenceStatus(comp, '2026-12-16'), 'Active');
});

test('Phase 1: Derived licence statuses & expiry blocks new bills until renewed', () => {
  const trialLic = {
    mode: 'trial' as const,
    startDate: '2026-12-16',
    endDate: '2026-12-23',
    noExpiry: false,
    amountInr: 0,
    suspended: false,
    history: [],
  };
  assert.equal(deriveLicenceStatus(trialLic, '2026-12-16'), 'Trial');
  assert.equal(deriveLicenceStatus(trialLic, '2026-12-20'), 'Expiring');
  assert.equal(deriveLicenceStatus(trialLic, '2026-12-24'), 'Expired');
  assert.equal(isLicenceUsableForNewBills(trialLic, '2026-12-24'), false);

  const monthlyLic = {
    ...trialLic,
    mode: 'monthly' as const,
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    amountInr: 500,
  };
  assert.equal(deriveLicenceStatus(monthlyLic, '2026-12-10'), 'Active');
  assert.equal(deriveLicenceStatus(monthlyLic, '2026-12-25'), 'Expiring'); // <= 7 days

  const yearlyLic = {
    ...trialLic,
    mode: 'yearly' as const,
    startDate: '2026-01-01',
    endDate: '2027-01-01',
    amountInr: 3000,
  };
  assert.equal(deriveLicenceStatus(yearlyLic, '2026-11-15'), 'Active');
  assert.equal(deriveLicenceStatus(yearlyLic, '2026-12-10'), 'Expiring'); // <= 30 days
  assert.equal(deriveLicenceStatus({ ...yearlyLic, suspended: true }, '2026-11-15'), 'Suspended');
  assert.equal(isLicenceUsableForNewBills({ ...yearlyLic, suspended: true }, '2026-11-15'), false);

  // Renew restores access
  const renewed = applyLicenceChange(trialLic, {
    storeId: 's1',
    mode: 'yearly',
    startDate: '2026-12-24',
    amountInr: 3000,
    changedBy: 'ksbilling.owner@gmail.com',
  });
  assert.equal(isLicenceUsableForNewBills(renewed, '2026-12-24'), true);
});

test('Phase 1: User seat limits (1 Admin + 1 Cashier free, extra add-on limit) and business name access', () => {
  const state = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));
  const murugan = state.stores.find((s) => s.id === 'store-murugan-ent')!;
  // murugan has 1 admin + 1 cashier, extra_users enabled, extraUserLimit = 2
  const addThird = canAssignStoreUser(murugan, { id: 'new-3', role: 'cashier', active: true });
  assert.equal(addThird.allowed, true);
  assert.equal(addThird.isExtraAddon, true);

  // Without extra_users add-on, 2nd admin is blocked
  const kovai = state.stores.find((s) => s.id === 'store-kovai-trial')!;
  const blocked = canAssignStoreUser(kovai, { id: 'new-admin', role: 'admin', active: true });
  assert.equal(blocked.allowed, false);

  // Business name access scoping (business_1, business_2, both)
  assert.deepEqual(
    getAllowedBusinessIdsForUser(murugan, { businessAccess: 'business_1' }),
    ['biz-ks-electronics'],
  );
  assert.deepEqual(
    getAllowedBusinessIdsForUser(murugan, { businessAccess: 'business_2' }),
    ['biz-ks-supermart'],
  );
  assert.deepEqual(
    getAllowedBusinessIdsForUser(murugan, { businessAccess: 'both' }),
    ['biz-ks-electronics', 'biz-ks-supermart'],
  );
  // recordTrialUsed deduplicates
  const reg = recordTrialUsed({ emails: ['a@b.com'], phones: ['9876543210'] }, 'A@B.COM', '9876543210');
  assert.equal(reg.emails.length, 1);
  assert.equal(reg.phones.length, 1);
});
