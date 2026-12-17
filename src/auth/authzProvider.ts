import {
  AuthSession,
  AuthSessionSource,
  AuthzProvider,
  HashRoute,
  LoginResolution,
  PlatformRole,
  PlatformState,
  StoreRecord,
} from '../types/platform';
import {
  getAllowedBusinessIdsForUser,
  isLicenceUsableForNewBills,
  normalizeEmail,
} from '../utils/licenceLogic';

export const PROTOTYPE_LOGIN_ACCOUNTS: {
  label: string;
  roleLabel: string;
  email: string;
  description: string;
}[] = [
  {
    label: 'Super Admin (KS Billing)',
    roleLabel: 'super_admin',
    email: 'ksbilling.owner@gmail.com',
    description: 'Company Console (#/console) + Internal Billing toggle',
  },
  {
    label: 'Multi-Store Owner (2 stores)',
    roleLabel: 'owner',
    email: 'murugan.owner@gmail.com',
    description: 'Read-only Multi-Store Reports (#/owner)',
  },
  {
    label: 'Shop Admin (Anitha)',
    roleLabel: 'admin',
    email: 'anitha.admin@gmail.com',
    description: 'Sri Murugan Enterprises (#/app, both businesses)',
  },
  {
    label: 'Shop Cashier (Karthik)',
    roleLabel: 'cashier',
    email: 'karthik.cashier@gmail.com',
    description: 'Billing counter only (#/app, Business 1 only)',
  },
  {
    label: 'Expired Store Admin (Selvam)',
    roleLabel: 'admin (expired)',
    email: 'maduraitraders@gmail.com',
    description: 'Expired licence: view/export allowed, new bills blocked',
  },
  {
    label: 'Unknown Gmail (Test Guard)',
    roleLabel: 'unassigned',
    email: 'stranger.unknown@gmail.com',
    description: 'Must see "No active licence found" screen',
  },
];

export function shouldShowPrototypeLogins(env: {
  DEV?: boolean;
  VITE_ENABLE_PROTOTYPE_LOGINS?: string;
} = {}): boolean {
  return Boolean(env.DEV) || env.VITE_ENABLE_PROTOTYPE_LOGINS === 'true';
}

export function parseProductionHosts(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,\s]+/)
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function isEmailTestLoginEnabled(
  env: {
    DEV?: boolean;
    VITE_ENABLE_EMAIL_TEST_LOGIN?: string;
    VITE_PRODUCTION_HOSTS?: string;
  } = {},
  hostname?: string,
  warn: (msg: string) => void = (msg) => console.warn(msg),
): boolean {
  const flagOn = Boolean(env.DEV) || env.VITE_ENABLE_EMAIL_TEST_LOGIN === 'true';
  if (!flagOn) return false;

  const resolvedHost = (
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .trim()
    .toLowerCase();
  const prodHosts = parseProductionHosts(env.VITE_PRODUCTION_HOSTS);

  if (resolvedHost && prodHosts.includes(resolvedHost)) {
    warn(
      `[KS Billing] Test-only email login auto-disabled on production host "${resolvedHost}".`,
    );
    return false;
  }
  return true;
}

export function getDefaultHashForRole(role: PlatformRole): HashRoute {
  if (role === 'super_admin') return '#/console';
  if (role === 'owner') return '#/owner';
  return '#/app';
}

export function parseHashRoute(hash: string): HashRoute | null {
  const cleaned = hash.trim().toLowerCase();
  if (cleaned === '#/console' || cleaned.startsWith('#/console/')) return '#/console';
  if (cleaned === '#/owner' || cleaned.startsWith('#/owner/')) return '#/owner';
  if (cleaned === '#/app' || cleaned.startsWith('#/app/')) return '#/app';
  return null;
}

export function getOwnerGroupForEmail(
  email: string,
  state: PlatformState,
) {
  const norm = normalizeEmail(email);
  if (!norm) return null;
  return (
    (state.ownerGroups ?? []).find((g) =>
      g.ownerEmails.some((e) => normalizeEmail(e) === norm),
    ) ?? null
  );
}

export function getOwnerStoresForEmail(
  email: string,
  state: PlatformState,
): StoreRecord[] {
  const norm = normalizeEmail(email);
  if (!norm) return [];

  const group = getOwnerGroupForEmail(norm, state);
  if (group) {
    const idSet = new Set(group.storeIds);
    return state.stores.filter(
      (s) =>
        !s.isInternalCompanyStore &&
        (idSet.has(s.id) || s.ownerGroupId === group.id),
    );
  }

  const directMatches = state.stores.filter(
    (s) => !s.isInternalCompanyStore && normalizeEmail(s.ownerEmail) === norm,
  );
  if (directMatches.length === 0) return [];
  const groupId = directMatches[0].ownerGroupId;
  return state.stores.filter(
    (s) =>
      !s.isInternalCompanyStore &&
      (normalizeEmail(s.ownerEmail) === norm || (groupId && s.ownerGroupId === groupId)),
  );
}

/**
 * Resolves a Google account email strictly against configured Super Admin emails,
 * multi-store Owner groups (2+ stores), and active Store users.
 *
 * SECURITY: Unknown or unassigned emails NEVER fall back to any default/first account.
 */
export function resolveLoginForGoogleEmail(
  email: string,
  state: PlatformState,
  options?: { displayName?: string; authSource?: AuthSessionSource },
): LoginResolution {
  const norm = normalizeEmail(email || '');
  const authSource = options?.authSource ?? 'google';

  if (!norm || !norm.includes('@')) {
    return {
      authorized: false,
      reason: 'NO_ACTIVE_LICENCE',
      email: norm,
      message: 'No active licence found. Contact KS Billing.',
    };
  }

  // 1. Super Admin (1 or 2 linked Gmail IDs)
  const isSuperAdmin = state.superAdminEmails.some((e) => normalizeEmail(e) === norm);
  if (isSuperAdmin) {
    const internalStore =
      state.stores.find((s) => s.isInternalCompanyStore) ?? state.stores[0] ?? null;
    return {
      authorized: true,
      session: {
        email: norm,
        displayName: options?.displayName?.trim() || 'KS Billing Super Admin',
        role: 'super_admin',
        authSource,
        storeId: internalStore?.id ?? null,
        allowedBusinessIds: internalStore
          ? internalStore.businessUnits.map((b) => b.businessId)
          : [],
      },
    };
  }

  // Find any explicit active Store User role (Admin or Cashier) for this email
  let matchedShopStore: StoreRecord | null = null;
  let matchedShopUser: StoreRecord['users'][number] | null = null;
  for (const store of state.stores) {
    if (store.isInternalCompanyStore) continue;
    const found = store.users.find(
      (u) => u.active && normalizeEmail(u.email) === norm,
    );
    if (found) {
      matchedShopStore = store;
      matchedShopUser = found;
      break;
    }
  }

  // 2. Owner group with 2+ stores -> read-only Owner role (#/owner)
  // If the same email also has a store Admin/Cashier role, attach linkedShopAccess for "Owner view | Shop" switcher
  const ownerGroup = getOwnerGroupForEmail(norm, state);
  const ownerStores = getOwnerStoresForEmail(norm, state);
  if (ownerStores.length >= 2) {
    const ownerStoreIds = ownerStores.map((s) => s.id);
    const allBizIds = ownerStores.flatMap((s) => s.businessUnits.map((b) => b.businessId));
    return {
      authorized: true,
      session: {
        email: norm,
        displayName:
          options?.displayName?.trim() ||
          ownerGroup?.name ||
          ownerStores[0].ownerName ||
          norm,
        role: 'owner',
        authSource,
        storeId: ownerStores[0].id,
        ownerGroupId: ownerGroup?.id ?? ownerStores[0].ownerGroupId,
        ownerStoreIds,
        allowedBusinessIds: allBizIds,
        linkedShopAccess:
          matchedShopStore && matchedShopUser
            ? {
                storeId: matchedShopStore.id,
                role: matchedShopUser.role,
                allowedBusinessIds: getAllowedBusinessIdsForUser(
                  matchedShopStore,
                  matchedShopUser,
                ),
                storeUserId: matchedShopUser.id,
              }
            : undefined,
      },
    };
  }

  // 3. Explicit active Store User (Admin or Cashier)
  if (matchedShopStore && matchedShopUser) {
    return {
      authorized: true,
      session: {
        email: norm,
        displayName: options?.displayName?.trim() || matchedShopUser.name,
        role: matchedShopUser.role,
        authSource,
        storeId: matchedShopStore.id,
        storeUserId: matchedShopUser.id,
        allowedBusinessIds: getAllowedBusinessIdsForUser(matchedShopStore, matchedShopUser),
      },
    };
  }

  // 4. Strict deny: NO fallback to any default store or owner (owner mail without >= 2 stores
  // and without an explicit StoreUser role stays unauthorized until assigned)
  return {
    authorized: false,
    reason: 'NO_ACTIVE_LICENCE',
    email: norm,
    message: 'No active licence found. Contact KS Billing.',
  };
}

export function canAccessHashRoute(
  session: AuthSession | null,
  route: HashRoute,
  state: PlatformState,
): boolean {
  if (!session) return false;
  if (route === '#/console') {
    return session.role === 'super_admin';
  }
  if (route === '#/owner') {
    if (session.role !== 'owner') return false;
    const count = (session.ownerStoreIds ?? []).filter((id) =>
      state.stores.some((s) => s.id === id && !s.isInternalCompanyStore),
    ).length;
    return count >= 2;
  }
  // #/app: admin, cashier, super_admin (via Console | Billing), or owner with linkedShopAccess (via Owner view | Shop)
  if (session.role === 'owner') {
    return Boolean(session.linkedShopAccess);
  }
  return (
    session.role === 'admin' ||
    session.role === 'cashier' ||
    session.role === 'super_admin'
  );
}

export class LocalAuthzProvider implements AuthzProvider {
  resolveLoginForGoogleEmail(
    email: string,
    state: PlatformState,
    options?: { displayName?: string; authSource?: AuthSessionSource },
  ): LoginResolution {
    return resolveLoginForGoogleEmail(email, state, options);
  }

  canAccessRoute(
    session: AuthSession | null,
    route: HashRoute,
    state: PlatformState,
  ): boolean {
    return canAccessHashRoute(session, route, state);
  }

  canPerformBillAction(
    session: AuthSession | null,
    action: 'create_bill' | 'cancel_reissue_bill' | 'view_reports' | 'edit_shop_settings',
    store: StoreRecord | null,
  ): { allowed: boolean; reason?: string } {
    if (!session) {
      return { allowed: false, reason: 'Not signed in.' };
    }
    if (session.role === 'owner') {
      if (action === 'view_reports') return { allowed: true };
      return { allowed: false, reason: 'Owner multi-store view is strictly read-only.' };
    }
    if (action === 'create_bill') {
      if (store && !isLicenceUsableForNewBills(store.licence)) {
        return {
          allowed: false,
          reason:
            'Licence expired or suspended. Renew licence to save new bills. Existing data remains viewable and exportable.',
        };
      }
      return { allowed: true };
    }
    if (action === 'cancel_reissue_bill') {
      if (session.role !== 'admin' && session.role !== 'super_admin') {
        return { allowed: false, reason: 'Only Admin can cancel and reissue a saved bill.' };
      }
      return { allowed: true };
    }
    if (action === 'view_reports' || action === 'edit_shop_settings') {
      if (session.role === 'cashier') {
        return { allowed: false, reason: 'Cashier access is restricted to the billing counter.' };
      }
      return { allowed: true };
    }
    return { allowed: false, reason: 'Unauthorized action.' };
  }
}

export const authzProvider: AuthzProvider = new LocalAuthzProvider();
