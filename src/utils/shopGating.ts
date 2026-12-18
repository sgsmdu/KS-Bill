import { isAddonCompleted } from '../data/platformSeed';
import { AdminSettingsTab, BusinessFeatureFlags } from '../types/adminSettings';
import { BillingMode } from '../types/billing';
import { AddonId, DerivedLicenceStatus, PlatformRole, StoreRecord } from '../types/platform';
import { computeDaysLeft, deriveLicenceStatus, isLicenceUsableForNewBills } from './licenceLogic';

export type ShopWorkspaceView =
  | 'billing'
  | 'products'
  | 'customers'
  | 'vendors'
  | 'money_flow'
  | 'partner'
  | 'admin';

export const SHOP_SETTINGS_TABS: readonly Extract<
  AdminSettingsTab,
  'printer' | 'whatsapp' | 'pdf'
>[] = ['printer', 'whatsapp', 'pdf'] as const;

export function getAllowedShopSettingsTabs(): Extract<
  AdminSettingsTab,
  'printer' | 'whatsapp' | 'pdf'
>[] {
  return [...SHOP_SETTINGS_TABS];
}

export function getCompletedStoreAddons(store: StoreRecord | null): AddonId[] {
  if (!store) return [];
  return store.enabledAddons.filter(isAddonCompleted);
}

export function getVisibleShopNavIds(
  role: PlatformRole,
  enabledAddons: AddonId[],
): Exclude<ShopWorkspaceView, 'billing'>[] {
  if (role === 'cashier' || role === 'owner') {
    return [];
  }
  const completed = new Set(enabledAddons.filter(isAddonCompleted));
  const nav: Exclude<ShopWorkspaceView, 'billing'>[] = [];
  if (completed.has('inventory_stock') || completed.has('purchase_ocr')) {
    nav.push('products');
  }
  if (completed.has('customers_directory')) {
    nav.push('customers');
  }
  if (completed.has('vendors_directory')) {
    nav.push('vendors');
  }
  if (completed.has('money_flow')) {
    nav.push('money_flow');
  }
  if (completed.has('partner_money_flow') && completed.has('money_flow')) {
    nav.push('partner');
  }
  // Shop Admin (and Super Admin in Billing toggle) sees limited Shop Settings (Printers, WhatsApp, PDF)
  nav.push('admin');
  return nav;
}

export function canAccessShopView(
  role: PlatformRole,
  view: string,
  enabledAddons: AddonId[],
): view is ShopWorkspaceView {
  if (view === 'billing') return role !== 'owner';
  if (view === 'hybrid' || view === 'company_admin') return false;
  const allowed = getVisibleShopNavIds(role, enabledAddons);
  return (allowed as string[]).includes(view);
}

export function isVoiceBillingAllowed(enabledAddons: AddonId[]): boolean {
  return enabledAddons.filter(isAddonCompleted).includes('voice_billing');
}

export function isMoneyFlowAllowed(
  role: PlatformRole,
  enabledAddons: AddonId[],
): boolean {
  if (role === 'cashier' || role === 'owner') return false;
  return enabledAddons.filter(isAddonCompleted).includes('money_flow');
}

export function isPartnerModuleAllowed(
  role: PlatformRole,
  enabledAddons: AddonId[],
): boolean {
  if (role === 'cashier' || role === 'owner') return false;
  const completed = new Set(enabledAddons.filter(isAddonCompleted));
  return completed.has('partner_money_flow') && completed.has('money_flow');
}

export function isTallyExportAllowed(
  role: PlatformRole,
  enabledAddons: AddonId[],
): boolean {
  if (role === 'cashier' || role === 'owner') return false;
  return enabledAddons.filter(isAddonCompleted).includes('tally_export');
}

export function isInventoryReportsAllowed(
  role: PlatformRole,
  enabledAddons: AddonId[],
): boolean {
  if (role === 'cashier') return false;
  return enabledAddons.filter(isAddonCompleted).includes('reports_analytics');
}

export function getAllowedBillingModesForStore(store: StoreRecord | null): BillingMode[] {
  if (!store || store.allowedBillingModes.length === 0) {
    return ['touch', 'machine', 'normal', 'scan'];
  }
  return store.allowedBillingModes;
}

export function getEffectiveFeatureFlagsForStore(
  store: StoreRecord | null,
  baseFlags: BusinessFeatureFlags,
): BusinessFeatureFlags {
  if (!store) return baseFlags;
  const completed = new Set(store.enabledAddons.filter(isAddonCompleted));
  const recipesAllowed = completed.has('recipes_portions');
  const voiceAllowed = completed.has('voice_billing');
  return {
    ...baseFlags,
    presetType: store.presetType,
    enableRawMaterials: recipesAllowed ? baseFlags.enableRawMaterials : false,
    enableRecipes: recipesAllowed ? baseFlags.enableRecipes : false,
    enablePortionVariants: recipesAllowed ? baseFlags.enablePortionVariants : false,
    voiceGeminiFallbackEnabled: voiceAllowed ? baseFlags.voiceGeminiFallbackEnabled : false,
  };
}

export interface ShopPlanBannerInfo {
  status: DerivedLicenceStatus;
  daysLeft: number | null;
  label: string;
  canCreateNewBills: boolean;
  tone: 'emerald' | 'blue' | 'amber' | 'rose';
}

export function getShopPlanBannerInfo(
  store: StoreRecord | null,
  referenceDate: Date = new Date(),
): ShopPlanBannerInfo {
  if (!store) {
    return {
      status: 'Expired',
      daysLeft: 0,
      label: 'No Store Licence',
      canCreateNewBills: false,
      tone: 'rose',
    };
  }
  const status = deriveLicenceStatus(store.licence, referenceDate);
  const daysLeft = computeDaysLeft(store.licence.endDate, referenceDate);
  const canCreateNewBills = isLicenceUsableForNewBills(store.licence, referenceDate);

  const planName =
    store.licence.mode === 'trial'
      ? 'Trial'
      : store.licence.mode === 'monthly'
        ? 'Monthly'
        : store.licence.mode === 'yearly'
          ? 'Yearly'
          : 'Complimentary';

  let label = `${planName} · ${status}`;
  if (store.licence.noExpiry) {
    label = store.isInternalCompanyStore
      ? 'Internal · No Expiry'
      : `${planName} · No Expiry`;
  } else if (daysLeft !== null) {
    if (daysLeft < 0) {
      label = `${planName} · ${status}`;
    } else {
      label = `${planName} · ${status} (${daysLeft}d left)`;
    }
  }

  const tone: ShopPlanBannerInfo['tone'] =
    status === 'Expired' || status === 'Suspended'
      ? 'rose'
      : status === 'Expiring'
        ? 'amber'
        : status === 'Trial'
          ? 'blue'
          : 'emerald';

  return {
    status,
    daysLeft,
    label,
    canCreateNewBills,
    tone,
  };
}
