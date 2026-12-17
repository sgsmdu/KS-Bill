import test from 'node:test';
import assert from 'node:assert/strict';
import { authzProvider } from '../auth/authzProvider';
import { ADDONS_CATALOG, createInitialPlatformState } from '../data/platformSeed';
import {
  addOrMoveStoreToOwnerGroupInState,
  applyStoreAddOnInState,
  createOwnerGroupInState,
  createStoreFromWizard,
  removeStoreAddOnInState,
  unlinkStoreFromOwnerGroupInState,
  updateOwnerGroupEmailsInState,
} from '../services/platformStore';
import { ROLE_PERMISSIONS } from './directoryLogic';
import {
  computeAddOnEndDate,
  computeAddOnRenewalBaseDate,
  deriveAddOnStatus,
  disableStoreAddOn,
  enableOrRenewStoreAddOn,
  getEffectiveModulePermissions,
  isStoreAddOnWritable,
} from './addOnLogic';
import { getVisibleShopNavIds } from './shopGating';

test('Catalogue has no prices and includes Money Flow + Partner as Build on process', () => {
  for (const item of ADDONS_CATALOG) {
    assert.equal('priceMonthlyInr' in item, false, `${item.id} must not expose fixed price`);
  }
  const mf = ADDONS_CATALOG.find((a) => a.id === 'money_flow');
  const partner = ADDONS_CATALOG.find((a) => a.id === 'partner_money_flow');
  assert.ok(mf);
  assert.ok(partner);
  assert.equal(mf.name, 'Money Flow');
  assert.equal(mf.status, 'completed');
  assert.equal(partner.name, 'Partner + Money Flow');
  assert.equal(partner.status, 'completed');
});

test('Add-on date math, derived status, and active vs expired renewal extension', () => {
  assert.equal(computeAddOnEndDate('2026-04-01', '+30d'), '2026-05-01');
  assert.equal(computeAddOnEndDate('2026-04-01', '+1y'), '2027-04-01');
  assert.equal(computeAddOnEndDate('2026-04-01', 'custom', '2026-09-15'), '2026-09-15');
  assert.throws(() => computeAddOnEndDate('2026-04-01', 'custom', '2026-03-01'));

  assert.equal(deriveAddOnStatus('2026-05-01', '2026-04-10'), 'Active');
  assert.equal(deriveAddOnStatus('2026-04-17', '2026-04-10'), 'Expiring'); // 7 days left
  assert.equal(deriveAddOnStatus('2026-04-10', '2026-04-10'), 'Expiring'); // 0 days left
  assert.equal(deriveAddOnStatus('2026-04-09', '2026-04-10'), 'Expired'); // -1 day left

  // Active renewal extends from current endDate; expired renewal starts from today
  assert.equal(computeAddOnRenewalBaseDate('2026-05-10', '2026-04-10'), '2026-05-10');
  assert.equal(computeAddOnRenewalBaseDate('2026-04-10', '2026-04-10'), '2026-04-10');
  assert.equal(computeAddOnRenewalBaseDate('2026-04-05', '2026-04-10'), '2026-04-10');
});

test('Enabling/renewing per-store add-on records history and Sales & Renewals line item', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const seed0 = createInitialPlatformState(ref);
  // Start with a store where voice_billing is disabled so first action is 'enabled'
  const seed = removeStoreAddOnInState(seed0, 'store-kovai-trial', 'voice_billing');
  const initialSalesCount = seed.sales.length;

  const afterEnable = applyStoreAddOnInState(seed, {
    storeId: 'store-kovai-trial',
    addOnId: 'voice_billing',
    amountInr: 1200,
    startDate: '2026-12-10',
    preset: '+30d',
    changedBy: 'spidergridsolutions@gmail.com',
    paymentMode: 'UPI',
    reference: 'ADDON-VOICE-1',
    referenceDate: ref,
  });

  const store1 = afterEnable.stores.find((s) => s.id === 'store-kovai-trial')!;
  const voice1 = store1.addOns.find((a) => a.addOnId === 'voice_billing')!;
  assert.equal(voice1.amountInr, 1200);
  assert.equal(voice1.endDate, '2027-01-09');
  assert.equal(voice1.status, 'Active');
  assert.equal(voice1.history[0].action, 'enabled');
  assert.equal(afterEnable.sales.length, initialSalesCount + 1);
  assert.equal(afterEnable.sales[0].itemKind, 'addon');
  assert.equal(afterEnable.sales[0].addOnId, 'voice_billing');
  assert.equal(afterEnable.sales[0].amountInr, 1200);

  // Renew while active => extends from 2027-01-09 by 1 year -> 2028-01-09
  const afterRenew = applyStoreAddOnInState(afterEnable, {
    storeId: 'store-kovai-trial',
    addOnId: 'voice_billing',
    amountInr: 4500,
    startDate: '2026-12-16',
    preset: '+1y',
    changedBy: 'spidergridsolutions@gmail.com',
    referenceDate: ref,
  });
  const store2 = afterRenew.stores.find((s) => s.id === 'store-kovai-trial')!;
  const voice2 = store2.addOns.find((a) => a.addOnId === 'voice_billing')!;
  assert.equal(voice2.endDate, '2028-01-09');
  assert.equal(voice2.history[0].action, 'renewed');
  assert.equal(voice2.history.length, 2);
});

test('Expired add-on becomes read-only (view/export kept); expired base licence blocks all add-ons; disable hides nav', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const seed = createInitialPlatformState(ref);
  const baseStore = seed.stores.find((s) => s.id === 'store-murugan-ent')!;

  // Remove first, then enable custom period ending in the past (2026-12-01)
  const seedFresh = removeStoreAddOnInState(seed, baseStore.id, 'customers_directory');
  const stateExpiredAddon = applyStoreAddOnInState(seedFresh, {
    storeId: baseStore.id,
    addOnId: 'customers_directory',
    amountInr: 500,
    startDate: '2026-10-01',
    preset: 'custom',
    customEndDate: '2026-12-01',
    changedBy: 'spidergridsolutions@gmail.com',
    referenceDate: '2026-10-05',
  });
  const storeWithExpiredCust = stateExpiredAddon.stores.find((s) => s.id === baseStore.id)!;

  // Check well after 2026-12-01 (while base yearly licence is still active)
  const checkDate = '2026-12-16';
  const custAccess = isStoreAddOnWritable(storeWithExpiredCust, 'customers_directory', checkDate);
  assert.equal(custAccess.enabled, true);
  assert.equal(custAccess.writable, false);
  assert.equal(custAccess.status, 'Expired');

  const custPerms = getEffectiveModulePermissions(
    ROLE_PERMISSIONS.admin,
    storeWithExpiredCust,
    'customers_directory',
    checkDate,
  );
  assert.equal(custPerms.canAdd, false);
  assert.equal(custPerms.canEdit, false);
  assert.equal(custPerms.canDeactivate, false);
  assert.equal(custPerms.canLinkUnlink, false);

  // Nav item remains visible while enabled so user can view/export existing data
  assert.ok(getVisibleShopNavIds('admin', storeWithExpiredCust.enabledAddons).includes('customers'));

  // Disabling removes nav item completely
  const afterDisable = removeStoreAddOnInState(stateExpiredAddon, baseStore.id, 'customers_directory');
  const disabledStore = afterDisable.stores.find((s) => s.id === baseStore.id)!;
  assert.equal(disabledStore.enabledAddons.includes('customers_directory'), false);
  assert.equal(
    getVisibleShopNavIds('admin', disabledStore.enabledAddons).includes('customers'),
    false,
  );

  // Expired base licence blocks ALL add-ons even if add-on endDate is in the future
  const expiredStore = seed.stores.find((s) => s.id === 'store-madurai-expired')!;
  const baseExpiredAccess = isStoreAddOnWritable(expiredStore, 'inventory_stock', checkDate);
  assert.equal(baseExpiredAccess.enabled, true);
  assert.equal(baseExpiredAccess.writable, false);
  assert.equal(baseExpiredAccess.status, 'BaseLicenceExpired');
  const blockedInvPerms = getEffectiveModulePermissions(
    ROLE_PERMISSIONS.admin,
    expiredStore,
    'inventory_stock',
    checkDate,
  );
  assert.equal(blockedInvPerms.canAdd, false);
  assert.equal(blockedInvPerms.canEdit, false);
});

test('Partner + Money Flow bundle rule auto-enables Money Flow and keeps Money Flow >= Partner', () => {
  const seed = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));
  const store = seed.stores.find((s) => s.id === 'store-kovai-trial')!;

  // Enable Partner + Money Flow for 1 year => auto-enables Money Flow to at least the same endDate
  const res1 = enableOrRenewStoreAddOn(store, {
    addOnId: 'partner_money_flow',
    amountInr: 2500,
    startDate: '2026-04-01',
    preset: '+1y',
    changedBy: 'spidergridsolutions@gmail.com',
    referenceDate: '2026-04-01',
  });
  const partner1 = res1.nextStore.addOns.find((a) => a.addOnId === 'partner_money_flow')!;
  const mf1 = res1.nextStore.addOns.find((a) => a.addOnId === 'money_flow')!;
  assert.ok(partner1);
  assert.ok(mf1);
  assert.equal(partner1.endDate, '2027-04-01');
  assert.equal(mf1.endDate, '2027-04-01');
  assert.equal(res1.bundledHistoryEntry?.action, 'auto_bundled');

  // Even when enabled/active at ref date, Partner stays writable only while Money Flow is active
  assert.equal(isStoreAddOnWritable(res1.nextStore, 'partner_money_flow', '2026-05-01').writable, true);

  // Manually expire Money Flow -> Partner cannot stay active
  const brokenStore = {
    ...res1.nextStore,
    addOns: res1.nextStore.addOns.map((a) =>
      a.addOnId === 'money_flow' ? { ...a, endDate: '2026-04-10' } : a,
    ),
  };
  const partnerCheck = isStoreAddOnWritable(brokenStore, 'partner_money_flow', '2026-05-01');
  assert.equal(partnerCheck.writable, false);
  assert.equal(partnerCheck.status, 'Expired');

  // Disabling Money Flow also removes Partner + Money Flow
  const afterRemoveMf = disableStoreAddOn(res1.nextStore, 'money_flow');
  assert.equal(afterRemoveMf.enabledAddons.includes('money_flow'), false);
  assert.equal(afterRemoveMf.enabledAddons.includes('partner_money_flow'), false);
});

test('Owner Groups: 1-2 owner mails, branch link/move/unlink preserving data, and Owner role appears at 2+ stores', () => {
  let state = createInitialPlatformState();

  // Create a fresh standalone store whose user mail is distinct from owner mail
  const { nextState: s1State, createdStore: branchA } = createStoreFromWizard(state, {
    companyName: 'Nellai Branch A',
    ownerName: 'Sundar',
    ownerEmail: 'sundar.owner@gmail.com',
    ownerPhone: '9884001111',
    shopType: 'Hotel & Restaurant',
    fieldPack: 'Hotel Starter',
    presetType: 'restaurant',
    planMode: 'yearly',
    startDate: '2026-04-01',
    amountInr: 3000,
    businessUnits: [{ name: 'Nellai Branch A Main', gstType: 'without_gst' }],
    enabledAddons: ['inventory_stock', 'reports_analytics'],
    allowedBillingModes: ['touch', 'normal'],
    templateSelection: { format: 'thermal80', language: 'en', sharePdfStyle: 'thermal' },
    users: [
      {
        name: 'Branch A Admin',
        email: 'brancha.admin@gmail.com',
        role: 'admin',
        businessAccess: 'both',
      },
    ],
    createdByEmail: 'spidergridsolutions@gmail.com',
  });
  state = s1State;

  // With only 1 store in Sundar's owner group, sundar.owner@gmail.com does NOT get Owner role (#/owner)
  const login1 = authzProvider.resolveLoginForGoogleEmail('sundar.owner@gmail.com', state);
  assert.equal(login1.authorized, false);

  // Also test creating an explicit Owner Group with 1-2 owner mails validation
  assert.throws(() =>
    createOwnerGroupInState(state, {
      name: 'Invalid',
      ownerEmails: ['a@b.com', 'c@d.com', 'e@f.com'],
    }),
  );

  // Add a 2nd branch using the wizard "Add as a branch of an existing owner group"
  const { nextState: s2State, createdStore: branchB } = createStoreFromWizard(state, {
    companyName: 'Nellai Branch B',
    ownerName: 'Sundar',
    ownerEmail: 'sundar.owner@gmail.com',
    ownerPhone: '9884002222',
    shopType: 'Hotel & Restaurant',
    fieldPack: 'Hotel Starter',
    presetType: 'restaurant',
    planMode: 'yearly',
    startDate: '2026-04-02',
    amountInr: 3000,
    businessUnits: [{ name: 'Nellai Branch B Main', gstType: 'without_gst' }],
    enabledAddons: ['inventory_stock', 'reports_analytics'],
    allowedBillingModes: ['touch'],
    templateSelection: { format: 'thermal80', language: 'en', sharePdfStyle: 'thermal' },
    users: [
      {
        name: 'Branch B Admin',
        email: 'branchb.admin@gmail.com',
        role: 'admin',
        businessAccess: 'both',
      },
    ],
    existingOwnerGroupId: branchA.ownerGroupId,
    createdByEmail: 'spidergridsolutions@gmail.com',
  });
  state = s2State;

  // Update group with a 2nd co-owner email
  state = updateOwnerGroupEmailsInState(
    state,
    branchA.ownerGroupId,
    ['sundar.owner@gmail.com', 'sundar.partner@gmail.com'],
    'Sundar Nellai Group',
  );

  // Now at 2 stores, BOTH owner mails get the Owner role and can open #/owner (not #/app)
  const ownerLogin = authzProvider.resolveLoginForGoogleEmail('sundar.owner@gmail.com', state);
  assert.equal(ownerLogin.authorized, true);
  assert.equal(ownerLogin.session.role, 'owner');
  assert.equal(ownerLogin.session.ownerStoreIds?.length, 2);
  assert.equal(ownerLogin.session.linkedShopAccess, undefined);
  assert.equal(authzProvider.canAccessRoute(ownerLogin.session, '#/owner', state), true);
  assert.equal(authzProvider.canAccessRoute(ownerLogin.session, '#/app', state), false);

  const coOwnerLogin = authzProvider.resolveLoginForGoogleEmail('sundar.partner@gmail.com', state);
  assert.equal(coOwnerLogin.authorized, true);
  assert.equal(coOwnerLogin.session.role, 'owner');

  // Unlink Branch B from Sundar's group => store keeps all its data, group falls to 1 store so Owner role disappears
  state = unlinkStoreFromOwnerGroupInState(state, branchA.ownerGroupId, branchB.id);
  const preservedBranchB = state.stores.find((s) => s.id === branchB.id)!;
  assert.ok(preservedBranchB);
  assert.equal(preservedBranchB.companyName, 'Nellai Branch B');
  assert.equal(preservedBranchB.users.length, 1);
  assert.equal(preservedBranchB.licence.amountInr, 3000);

  const ownerAfterUnlink = authzProvider.resolveLoginForGoogleEmail('sundar.owner@gmail.com', state);
  assert.equal(ownerAfterUnlink.authorized, false);

  // Create another group and move Branch B there, plus test moving between groups
  const { nextState: s3State, createdGroup: otherGroup } = createOwnerGroupInState(state, {
    name: 'Southern Hospitality Group',
    ownerEmails: ['southern.owner@gmail.com'],
    storeIds: [branchA.id],
  });
  state = addOrMoveStoreToOwnerGroupInState(s3State, branchB.id, otherGroup.id);
  const movedLogin = authzProvider.resolveLoginForGoogleEmail('southern.owner@gmail.com', state);
  assert.equal(movedLogin.authorized, true);
  assert.equal(movedLogin.session.role, 'owner');
  assert.deepEqual(movedLogin.session.ownerStoreIds?.sort(), [branchA.id, branchB.id].sort());
});

test('Dual-role email (Owner in 2+ store group AND Shop Admin) gets linkedShopAccess for "Owner view | Shop" switcher', () => {
  const seed = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));
  // murugan.owner@gmail.com owns 2 stores in seed; also add them as admin in Kovai Tech Mart to simulate dual role
  const stateWithDualRole = {
    ...seed,
    stores: seed.stores.map((s) =>
      s.id === 'store-kovai-trial'
        ? {
            ...s,
            users: [
              ...s.users,
              {
                id: 'usr-dual-role',
                name: 'Murugan Dual',
                email: 'murugan.owner@gmail.com',
                role: 'admin' as const,
                businessAccess: 'both' as const,
                isExtraAddon: true,
                active: true,
              },
            ],
          }
        : s,
    ),
  };

  const res = authzProvider.resolveLoginForGoogleEmail('murugan.owner@gmail.com', stateWithDualRole);
  assert.equal(res.authorized, true);
  assert.equal(res.session.role, 'owner');
  assert.ok(res.session.linkedShopAccess);
  assert.equal(res.session.linkedShopAccess.storeId, 'store-kovai-trial');
  assert.equal(res.session.linkedShopAccess.role, 'admin');
  assert.equal(authzProvider.canAccessRoute(res.session, '#/owner', stateWithDualRole), true);
  assert.equal(authzProvider.canAccessRoute(res.session, '#/app', stateWithDualRole), true);
  assert.equal(authzProvider.canAccessRoute(res.session, '#/console', stateWithDualRole), false);
});
