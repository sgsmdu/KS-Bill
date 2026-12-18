import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialPlatformState } from '../data/platformSeed';
import { authzProvider } from '../auth/authzProvider';
import {
  ALL_BILLING_MODES,
  canAccessShopView,
  getAllowedBillingModesForStore,
  getAllowedBillingModesForUser,
  getAllowedShopSettingsTabs,
  getDefaultBillingModeForUser,
  getShopPlanBannerInfo,
  getVisibleShopNavIds,
  isDatabaseBackupAllowed,
  isEwayEinvoiceAllowed,
  isGstFilingAllowed,
  isInventoryReportsAllowed,
  isQuotationAllowed,
  isVoiceBillingAllowed,
} from './shopGating';
import {
  loadBusinessDirectoryBucket,
  saveBusinessDirectoryBucket,
} from '../services/platformStore';
import { LocalBillingRepository, MemoryStorage } from '../repositories/localBillingRepository';

test('Phase 3: Shop settings contain ONLY printer, whatsapp, pdf (console-only tabs absent)', () => {
  const tabs = getAllowedShopSettingsTabs();
  assert.deepEqual(tabs, ['printer', 'whatsapp', 'pdf']);
  assert.equal((tabs as string[]).includes('templates'), false);
  assert.equal((tabs as string[]).includes('presets'), false);
  assert.equal((tabs as string[]).includes('device'), false);
  assert.equal((tabs as string[]).includes('shortcuts'), false);
});

test('Phase 3: Cashier restrictions (billing only; no settings, no reports, no module nav)', () => {
  const nav = getVisibleShopNavIds('cashier', [
    'inventory_stock',
    'customers_directory',
    'vendors_directory',
    'reports_analytics',
  ]);
  assert.deepEqual(nav, []);
  assert.equal(canAccessShopView('cashier', 'billing', ['inventory_stock']), true);
  assert.equal(canAccessShopView('cashier', 'admin', ['inventory_stock']), false);
  assert.equal(canAccessShopView('cashier', 'products', ['inventory_stock']), false);
  assert.equal(canAccessShopView('cashier', 'customers', ['customers_directory']), false);
  assert.equal(canAccessShopView('cashier', 'vendors', ['vendors_directory']), false);
  assert.equal(canAccessShopView('cashier', 'hybrid', ['inventory_stock']), false);
  assert.equal(isInventoryReportsAllowed('cashier', ['reports_analytics']), false);
});

test('Phase 3: Add-on gating of nav, unassigned routes redirect, build_on_process never shown', () => {
  const partialAddons = ['inventory_stock', 'loyalty_crm', 'ecommerce_sync'] as const;
  const nav = getVisibleShopNavIds('admin', [...partialAddons]);
  assert.deepEqual(nav, ['products', 'admin']);
  assert.equal(canAccessShopView('admin', 'customers', [...partialAddons]), false);
  assert.equal(canAccessShopView('admin', 'vendors', [...partialAddons]), false);
  assert.equal(canAccessShopView('admin', 'quotations', [...partialAddons]), false);
  assert.equal(canAccessShopView('admin', 'exports', [...partialAddons]), false);
  assert.equal(canAccessShopView('admin', 'hybrid', [...partialAddons]), false);
  assert.equal(isVoiceBillingAllowed([...partialAddons]), false);
  assert.equal(isInventoryReportsAllowed('admin', [...partialAddons]), false);
  assert.equal(isVoiceBillingAllowed(['voice_billing']), true);
  assert.equal(isInventoryReportsAllowed('admin', ['reports_analytics']), true);
});

test('Single Source of Truth: GSTR-1/3B, Database Backup, E-Way/IRN, and Quotation gate cleanly when ON vs OFF', () => {
  // When OFF in store plan
  const minimal = ['inventory_stock'] as const;
  assert.equal(isGstFilingAllowed('admin', [...minimal]), false);
  assert.equal(isDatabaseBackupAllowed('admin', [...minimal]), false);
  assert.equal(isEwayEinvoiceAllowed('admin', [...minimal]), false);
  assert.equal(isQuotationAllowed('admin', [...minimal]), false);
  assert.equal(getVisibleShopNavIds('admin', [...minimal]).includes('exports'), false);
  assert.equal(getVisibleShopNavIds('admin', [...minimal]).includes('quotations'), false);

  // When ON in store plan (Admin allowed, Cashier always blocked)
  const full = ['gst_filing', 'database_backup', 'eway_bill', 'quotation'] as const;
  assert.equal(isGstFilingAllowed('admin', [...full]), true);
  assert.equal(isDatabaseBackupAllowed('admin', [...full]), true);
  assert.equal(isEwayEinvoiceAllowed('admin', [...full]), true);
  assert.equal(isQuotationAllowed('admin', [...full]), true);
  assert.equal(getVisibleShopNavIds('admin', [...full]).includes('exports'), true);
  assert.equal(getVisibleShopNavIds('admin', [...full]).includes('quotations'), true);

  assert.equal(isGstFilingAllowed('cashier', [...full]), false);
  assert.equal(isDatabaseBackupAllowed('cashier', [...full]), false);
  assert.equal(isEwayEinvoiceAllowed('cashier', [...full]), false);
  assert.equal(isQuotationAllowed('cashier', [...full]), false);
});

test('Per-user billing modes are freely available with zero licence/payment gate', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const state = createInitialPlatformState(ref);
  const kovaiTrial = state.stores.find((s) => s.id === 'store-kovai-trial')!;

  // All 4 modes available freely even on Trial
  const storeModes = getAllowedBillingModesForStore(kovaiTrial);
  assert.equal(ALL_BILLING_MODES.every((m) => storeModes.includes(m)), true);

  // Admin simplifies a cashier's screen to Scan + Machine only
  assert.deepEqual(
    getAllowedBillingModesForUser({ allowedBillingModes: ['scan', 'machine'] }),
    ['scan', 'machine'],
  );
  assert.equal(
    getDefaultBillingModeForUser({
      allowedBillingModes: ['normal', 'machine'],
      defaultBillingMode: 'machine',
    }),
    'machine',
  );
  // Default unset user gets all 4 modes freely
  assert.deepEqual(getAllowedBillingModesForUser({}), ['touch', 'machine', 'normal', 'scan']);
});

test('Phase 3: Expired licence blocks new bills, affects both business names, keeps data viewable', () => {
  const ref = new Date('2026-12-16T00:00:00Z');
  const state = createInitialPlatformState(ref);
  const madurai = state.stores.find((s) => s.id === 'store-madurai-expired')!;
  assert.equal(madurai.businessUnits.length, 2);

  const login = authzProvider.resolveLoginForGoogleEmail(madurai.ownerEmail, state);
  assert.equal(login.authorized, true);
  if (login.authorized) {
    // Both business names belong to the same store, so both share the expired licence
    assert.deepEqual(login.session.allowedBusinessIds, [
      'biz-madurai-traders',
      'biz-madurai-retail',
    ]);
    const createBillCheck = authzProvider.canPerformBillAction(
      login.session,
      'create_bill',
      madurai,
    );
    assert.equal(createBillCheck.allowed, false);
    assert.match(createBillCheck.reason ?? '', /expired/i);

    // Viewing reports/existing data remains allowed
    const viewCheck = authzProvider.canPerformBillAction(
      login.session,
      'view_reports',
      madurai,
    );
    assert.equal(viewCheck.allowed, true);
  }

  const banner = getShopPlanBannerInfo(madurai, ref);
  assert.equal(banner.status, 'Expired');
  assert.equal(banner.canCreateNewBills, false);

  // All 4 billing modes remain freely available for every store without any licence gate
  assert.deepEqual(getAllowedBillingModesForStore(madurai), ['touch', 'machine', 'normal', 'scan']);
});

test('Phase 3: Business name 1 data NEVER appears in business name 2', async () => {
  const mem = new MemoryStorage();
  const biz1 = 'biz-ks-electronics';
  const biz2 = 'biz-ks-supermart';

  // Directory bucket isolation
  const b1 = loadBusinessDirectoryBucket(biz1, mem);
  assert.ok(b1.customers.length > 0);
  const b2Initial = loadBusinessDirectoryBucket(biz2, mem);
  assert.equal(b2Initial.customers.length, 0);

  saveBusinessDirectoryBucket(
    biz1,
    {
      customers: [
        {
          ...b1.customers[0],
          id: 'cust-only-biz1',
          name: 'Only Biz 1 Customer',
        },
      ],
      customerLedger: [],
      auditLogs: [],
    },
    mem,
  );
  const b2After = loadBusinessDirectoryBucket(biz2, mem);
  assert.equal(
    b2After.customers.some((c) => c.id === 'cust-only-biz1'),
    false,
  );

  // Repository item/invoice isolation
  const repo = new LocalBillingRepository({ disableIndexedDb: true, legacyStorage: mem });
  await repo.init();
  const biz1Items = repo.listItems(biz1);
  const biz2Items = repo.listItems(biz2);
  assert.ok(biz1Items.length > 0);
  for (const item of biz1Items) {
    assert.equal(item.businessId, biz1);
  }
  for (const item of biz2Items) {
    assert.equal(item.businessId, biz2);
  }
});
