import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessHashRoute,
  getDefaultHashForRole,
  resolveLoginForGoogleEmail,
  shouldShowPrototypeLogins,
} from './authzProvider';
import { createInitialPlatformState } from '../data/platformSeed';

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
  state.superAdminEmails = ['ksbilling.owner@gmail.com', 'ksbilling.partner@gmail.com'];

  const first = resolveLoginForGoogleEmail('KSBILLING.OWNER@gmail.com', state);
  const second = resolveLoginForGoogleEmail('ksbilling.partner@gmail.com', state);
  assert.equal(first.authorized, true);
  assert.equal(second.authorized, true);
  if (first.authorized && second.authorized) {
    assert.equal(first.session.role, 'super_admin');
    assert.equal(second.session.role, 'super_admin');
    assert.equal(getDefaultHashForRole(first.session.role), '#/console');
    assert.equal(canAccessHashRoute(first.session, '#/console', state), true);
    assert.equal(canAccessHashRoute(first.session, '#/app', state), true); // Console | Billing toggle
    assert.equal(canAccessHashRoute(first.session, '#/owner', state), false);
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
