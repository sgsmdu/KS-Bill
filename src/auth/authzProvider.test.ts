import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  canAccessHashRoute,
  getDefaultHashForRole,
  isEmailTestLoginEnabled,
  resolveLoginForGoogleEmail,
  shouldShowPrototypeLogins,
} from './authzProvider';
import { createInitialPlatformState } from '../data/platformSeed';
import { LoginScreen } from '../components/auth/LoginScreen';
import { BillingHeader } from '../components/BillingHeader';
import { CASH_BILL_CUSTOMER } from '../data/catalog';

test('Phase 1 SECURITY FIX: unknown or unassigned emails get NO_ACTIVE_LICENCE (never fall back to first owner)', () => {
  const state = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));

  for (const email of ['', '   ', 'unknown@gmail.com', 'random.shop@gmail.com', 'invalid']) {
    const res = resolveLoginForGoogleEmail(email, state);
    assert.equal(res.authorized, false);
    if (!res.authorized) {
      assert.equal(res.reason, 'NO_ACTIVE_LICENCE');
      assert.match(res.message, /No active licence found/i);
    }
  }
});

test('Phase 1: Super Admin supports 1 or 2 linked emails and routes to #/console', () => {
  const state = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));
  assert.deepEqual(state.superAdminEmails, [
    'spidergridsolutions@gmail.com',
    'ksbilling.owner@gmail.com',
  ]);

  const primary = resolveLoginForGoogleEmail('SPIDERGRIDSOLUTIONS@gmail.com', state);
  const secondary = resolveLoginForGoogleEmail('KSBILLING.OWNER@gmail.com', state);
  assert.equal(primary.authorized, true);
  assert.equal(secondary.authorized, true);
  if (primary.authorized && secondary.authorized) {
    assert.equal(primary.session.role, 'super_admin');
    assert.equal(secondary.session.role, 'super_admin');
    assert.equal(getDefaultHashForRole(primary.session.role), '#/console');
    assert.equal(canAccessHashRoute(primary.session, '#/console', state), true);
    assert.equal(canAccessHashRoute(primary.session, '#/app', state), true); // Console | Billing toggle
    assert.equal(canAccessHashRoute(primary.session, '#/owner', state), false);
  }
});

test('Phase 1: Owner role applies ONLY when owner group has 2+ stores; route guards block unauthorized roles', () => {
  const state = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));

  // Multi-store owner (2 stores) -> role 'owner', #/owner only
  const ownerRes = resolveLoginForGoogleEmail('murugan.owner@gmail.com', state);
  assert.equal(ownerRes.authorized, true);
  if (ownerRes.authorized) {
    assert.equal(ownerRes.session.role, 'owner');
    assert.equal(ownerRes.session.ownerStoreIds?.length, 2);
    assert.equal(getDefaultHashForRole(ownerRes.session.role), '#/owner');
    assert.equal(canAccessHashRoute(ownerRes.session, '#/owner', state), true);
    assert.equal(canAccessHashRoute(ownerRes.session, '#/console', state), false);
    assert.equal(canAccessHashRoute(ownerRes.session, '#/app', state), false);
  }

  // Single-store owner -> 'admin' on #/app, NOT 'owner'
  const singleOwnerRes = resolveLoginForGoogleEmail('kovaitech@gmail.com', state);
  assert.equal(singleOwnerRes.authorized, true);
  if (singleOwnerRes.authorized) {
    assert.equal(singleOwnerRes.session.role, 'admin');
    assert.equal(canAccessHashRoute(singleOwnerRes.session, '#/app', state), true);
    assert.equal(canAccessHashRoute(singleOwnerRes.session, '#/owner', state), false);
    assert.equal(canAccessHashRoute(singleOwnerRes.session, '#/console', state), false);
  }

  // Cashier -> 'cashier' on #/app, scoped to business_1 only
  const cashierRes = resolveLoginForGoogleEmail('karthik.cashier@gmail.com', state);
  assert.equal(cashierRes.authorized, true);
  if (cashierRes.authorized) {
    assert.equal(cashierRes.session.role, 'cashier');
    assert.deepEqual(cashierRes.session.allowedBusinessIds, ['biz-ks-electronics']);
    assert.equal(canAccessHashRoute(cashierRes.session, '#/app', state), true);
    assert.equal(canAccessHashRoute(cashierRes.session, '#/console', state), false);
    assert.equal(canAccessHashRoute(cashierRes.session, '#/owner', state), false);
  }
});

test('Phase 1: Prototype login switcher renders ONLY when DEV or VITE_ENABLE_PROTOTYPE_LOGINS === "true"', () => {
  assert.equal(shouldShowPrototypeLogins({ DEV: false, VITE_ENABLE_PROTOTYPE_LOGINS: undefined }), false);
  assert.equal(shouldShowPrototypeLogins({ DEV: false, VITE_ENABLE_PROTOTYPE_LOGINS: 'false' }), false);
  assert.equal(shouldShowPrototypeLogins({ DEV: true, VITE_ENABLE_PROTOTYPE_LOGINS: 'false' }), true);
  assert.equal(shouldShowPrototypeLogins({ DEV: false, VITE_ENABLE_PROTOTYPE_LOGINS: 'true' }), true);
});

test('Email test login: flag off hides box, flag on shows it with warning banner, production host auto-disables with console warning', () => {
  // Flag off -> disabled & LoginScreen hides box
  const off = isEmailTestLoginEnabled(
    { DEV: false, VITE_ENABLE_EMAIL_TEST_LOGIN: 'false', VITE_PRODUCTION_HOSTS: '' },
    'localhost',
  );
  assert.equal(off, false);
  const htmlOff = renderToStaticMarkup(
    React.createElement(LoginScreen, {
      deniedResolution: null,
      authBusy: false,
      authError: null,
      onGoogleLogin: () => {},
      onEmailTestLogin: () => {},
      onPrototypeLogin: () => {},
      onSignOut: () => {},
      emailTestLoginEnabledOverride: off,
      prototypeLoginsEnabledOverride: false,
    }),
  );
  assert.equal(htmlOff.includes('email-test-login-box'), false);
  assert.equal(htmlOff.includes('TEST MODE - no password'), false);

  // Flag on on non-production host -> enabled & LoginScreen shows box + banner
  const on = isEmailTestLoginEnabled(
    { DEV: false, VITE_ENABLE_EMAIL_TEST_LOGIN: 'true', VITE_PRODUCTION_HOSTS: 'pos.ksbilling.in,app.ksbilling.in' },
    'staging.ksbilling.in',
  );
  assert.equal(on, true);
  const htmlOn = renderToStaticMarkup(
    React.createElement(LoginScreen, {
      deniedResolution: null,
      authBusy: false,
      authError: null,
      onGoogleLogin: () => {},
      onEmailTestLogin: () => {},
      onPrototypeLogin: () => {},
      onSignOut: () => {},
      emailTestLoginEnabledOverride: on,
      prototypeLoginsEnabledOverride: false,
    }),
  );
  assert.equal(htmlOn.includes('email-test-login-box'), true);
  assert.equal(htmlOn.includes('Email test login'), true);
  assert.equal(htmlOn.includes('TEST MODE - no password. Remove before real customers.'), true);

  // Flag on BUT hostname matches VITE_PRODUCTION_HOSTS -> auto-disabled & logs warning
  const warnings: string[] = [];
  const blockedProd = isEmailTestLoginEnabled(
    { DEV: true, VITE_ENABLE_EMAIL_TEST_LOGIN: 'true', VITE_PRODUCTION_HOSTS: 'pos.ksbilling.in, app.ksbilling.in' },
    'APP.KSBILLING.IN',
    (msg) => warnings.push(msg),
  );
  assert.equal(blockedProd, false);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /auto-disabled on production host/i);
});

test('Email test login: uses same resolver as Google sign-in, preserves roles/no-fallback, records authSource and shows TEST SESSION badge', () => {
  const state = createInitialPlatformState(new Date('2026-12-16T00:00:00Z'));

  // Known email resolves identical role with authSource: 'test_email'
  const adminTest = resolveLoginForGoogleEmail('  ANITHA.ADMIN@gmail.com  ', state, {
    authSource: 'test_email',
  });
  assert.equal(adminTest.authorized, true);
  if (adminTest.authorized) {
    assert.equal(adminTest.session.role, 'admin');
    assert.equal(adminTest.session.authSource, 'test_email');
    assert.equal(adminTest.session.storeId, 'store-murugan-ent');
  }

  const cashierTest = resolveLoginForGoogleEmail('karthik.cashier@gmail.com', state, {
    authSource: 'test_email',
  });
  assert.equal(cashierTest.authorized, true);
  if (cashierTest.authorized) {
    assert.equal(cashierTest.session.role, 'cashier');
    assert.equal(cashierTest.session.authSource, 'test_email');
  }

  // Google session records authSource: 'google'
  const googleRes = resolveLoginForGoogleEmail('anitha.admin@gmail.com', state, {
    authSource: 'google',
  });
  assert.equal(googleRes.authorized, true);
  if (googleRes.authorized) {
    assert.equal(googleRes.session.authSource, 'google');
  }

  // Unknown email gets NO access
  const unknownRes = resolveLoginForGoogleEmail('nobody@unknown.com', state, {
    authSource: 'test_email',
  });
  assert.equal(unknownRes.authorized, false);
  if (!unknownRes.authorized) {
    assert.equal(unknownRes.reason, 'NO_ACTIVE_LICENCE');
  }

  // Header shows TEST SESSION badge ONLY when authSource === 'test_email'
  const headerProps = {
    mode: 'normal' as const,
    onModeChange: () => {},
    customer: CASH_BILL_CUSTOMER,
    onOpenCustomerModal: () => {},
    heldCount: 0,
    recentCount: 0,
    onHoldCurrentBill: () => {},
    onOpenBillsDrawer: () => {},
    onOpenAdminSettings: () => {},
    onOpenWorkspace: () => {},
    onOpenVoiceBilling: () => {},
  };
  const testHeaderHtml = renderToStaticMarkup(
    React.createElement(BillingHeader, { ...headerProps, authSource: 'test_email' }),
  );
  const googleHeaderHtml = renderToStaticMarkup(
    React.createElement(BillingHeader, { ...headerProps, authSource: 'google' }),
  );
  assert.equal(testHeaderHtml.includes('TEST SESSION'), true);
  assert.equal(googleHeaderHtml.includes('TEST SESSION'), false);
});
