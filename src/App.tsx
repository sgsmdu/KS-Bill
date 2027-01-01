import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ReceiptText,
  RotateCcw,
  ShoppingBag,
  X,
} from 'lucide-react';
import {
  authzProvider,
  getDefaultHashForRole,
  isEmailTestLoginEnabled,
  parseHashRoute,
  shouldShowPrototypeLogins,
} from './auth/authzProvider';
import { BillingHeader, MobileModeSwitcher } from './components/BillingHeader';
import { BillsDrawer } from './components/BillsDrawer';
import { CartPanel } from './components/CartPanel';
import { CheckoutModal } from './components/CheckoutModal';
import { CustomerModal } from './components/CustomerModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MachineBillingView } from './components/MachineBillingView';
import { NormalBillingView } from './components/NormalBillingView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PostPayDispatchModal } from './components/PostPayDispatchModal';
import { ReceiptModal } from './components/ReceiptModal';
import { ReissueBillModal } from './components/ReissueBillModal';
import { ScanBillingView } from './components/ScanBillingView';
import { ShiftHandoverModal } from './components/ShiftHandoverModal';
import { StorageErrorModal } from './components/StorageErrorModal';
import { TouchBillingView } from './components/TouchBillingView';
import { WorkspaceShell, WorkspaceView } from './components/WorkspaceShell';
import { AdminSettingsPanel } from './components/admin/AdminSettingsPanel';
import { LoginScreen } from './components/auth/LoginScreen';
import { CompanyConsole } from './components/console/CompanyConsole';
import { OwnerDashboard } from './components/owner/OwnerDashboard';
import { DirectoryModule } from './components/directory/DirectoryModule';
import { ExportsComplianceModule } from './components/exports/ExportsComplianceModule';
import { InventoryModule } from './components/inventory/InventoryModule';
import { MoneyFlowModule } from './components/moneyFlow/MoneyFlowModule';
import { PartnerModule } from './components/partner/PartnerModule';
import { QuotationModule } from './components/quotations/QuotationModule';
import { KitchenMasterView } from './components/kot/KitchenMasterView';
import { KotSchedulerModule } from './components/kot/KotSchedulerModule';
import { StoreKeeperView } from './components/kot/StoreKeeperView';
import { TableServantView } from './components/kot/TableServantView';
import { VoiceBillingModal } from './components/voice/VoiceBillingModal';
import { playPaymentSuccessChime, playWarningTone } from './utils/soundCues';
import {
  BILLING_ZERO_SCROLL_CART_RAIL_CLASS,
  BILLING_ZERO_SCROLL_GRID_CLASS,
  BILLING_ZERO_SCROLL_MAIN_CLASS,
  BILLING_ZERO_SCROLL_SECTION_CLASS,
  BILLING_ZERO_SCROLL_SHELL_CLASS,
} from './utils/viewportLayout';
import {
  loadMoneyFlowBucket,
  saveMoneyFlowBucket,
} from './services/moneyFlowStore';
import {
  loadPartnerBucket,
  savePartnerBucket,
} from './services/partnerStore';
import {
  loadQuotationsForBusiness,
  saveQuotationsForBusiness,
} from './services/quotationStore';
import {
  KOT_STAFF_SESSION_STORAGE_KEY,
  loadKotBucket,
  saveKotBucket,
} from './services/kotStore';
import { KotBusinessBucket, KotLocalStaffAccount, KotStaffRole, KotTicket } from './types/kot';
import {
  authenticateKotLocalStaff,
  deductStockForKotLines,
  formatSortedPaperKot,
  getPrinterRoutingForTicket,
  isKotStoreLoginAllowed,
  isParcelKotAllowed,
  resolveEmailLinkedSubAccountPrompt,
  sendParcelCartToKitchen,
  transferStoreRoomToKitchenStock,
  upsertKotDishFromProduct,
} from './utils/kotScheduler';
import { resolveCounterPrinterName, triggerDirectPrint } from './utils/directPrint';
import { PostPayDispatchAction, resolvePostPayDispatchPlan } from './utils/postPayDispatch';
import {
  ShiftHandoverBucket,
  recordShiftHandover,
} from './utils/shiftHandover';
import {
  loadShiftHandoverState,
  saveShiftHandoverState,
} from './services/shiftHandoverStore';
import {
  loadBusinessCategories,
  saveBusinessCategories,
} from './services/categoryStore';
import { verifyStaffPinSync } from './utils/kotCrypto';
import { MoneyFlowBusinessBucket } from './types/moneyFlow';
import { PartnerBusinessBucket } from './types/partner';
import { QuotationRecord } from './types/quotation';
import {
  signInWithGoogle,
  signOutFirebaseUser,
  subscribeAuthUser,
} from './lib/firebaseClient';
import {
  PROTOTYPE_SESSION_STORAGE_KEY,
  appendBillAuditLog,
  buildBusinessConfigsForStore,
  loadBusinessDirectoryBucket,
  loadPlatformState,
  saveBusinessDirectoryBucket,
  savePlatformState,
} from './services/platformStore';
import { AdminSettingsStore, AdminSettingsTab, TallyLedgerMapping } from './types/adminSettings';
import { AuthSessionSource, PlatformRole, PlatformState, StoreUser } from './types/platform';
import {
  CASH_BILL_CUSTOMER,
  INITIAL_CUSTOMERS,
} from './data/catalog';
import {
  createInitialCustomerEstimates,
} from './data/sampleModules';
import { ksBillingRepository } from './repositories/localBillingRepository';
import { StoragePersistenceError } from './repositories/types';
import {
  BillDiscount,
  BillingMode,
  CartItem,
  Category,
  CompletedBill,
  Customer,
  HeldBill,
  PaymentMethod,
  Product,
  SplitPaymentBreakdown,
} from './types/billing';
import {
  AuditLogEntry,
  CustomerEstimate,
  CustomerLedgerEntry,
  CustomerRecord,
  PartyRole,
  PurchaseBillRecord,
  UserRole,
  VendorLedgerEntry,
  VendorRecord,
} from './types/directory';
import {
  FailureScenarioId,
  HybridOperatingCondition,
  HybridState,
  SyncConflictRecord,
} from './types/hybrid';
import {
  ManagedProduct,
  MarginType,
  OfflineOcrQueueItem,
  PhysicalStockCountRecord,
  PurchaseBill,
  PurchasePaymentMode,
  StockMovement,
  StockMovementType,
} from './types/inventory';
import {
  addProductToCart,
  calculateBillSummary,
  formatCurrency,
  generateInvoiceNumber,
  getDefaultBillingMode,
  handleTouchProductSelect,
  removeCartItem,
  restoreCartItem,
  updateCartItemDiscount,
  updateCartItemQty,
  updateCartItemRate,
} from './utils/billing';
import {
  ROLE_PERMISSIONS,
  linkCustomerAndVendor,
  unlinkCustomerAndVendor,
} from './utils/directoryLogic';
import {
  ShortcutActionId,
  isDesktopKeyboardDevice,
} from './utils/desktopShortcuts';
import {
  BusinessBackupStateInput,
  KsBusinessBackupPayload,
  mergeRestoredBusinessSettings,
} from './utils/databaseBackup';
import {
  getEffectiveModulePermissions,
  isStoreAddOnWritable,
} from './utils/addOnLogic';
import {
  markQuotationConverted,
  prepareBillDraftFromQuotation,
} from './utils/quotationLogic';
import {
  canAccessShopView,
  getAllowedBillingModesForStore,
  getAllowedBillingModesForUser,
  getDefaultBillingModeForUser,
  getEffectiveFeatureFlagsForStore,
  getShopPlanBannerInfo,
  isInventoryReportsAllowed,
  isRecipeAndWastageEnabled,
  isVoiceBillingAllowed,
} from './utils/shopGating';
import {
  createInitialHybridState,
  deriveHybridStatus,
  enqueueOfflineTransaction,
  formatHybridTimestamp,
  generateOfflineInvoiceNumber,
  reconcileOfflineQueue,
  setHybridCondition,
} from './utils/hybridLogic';
import {
  applyStockMovement,
  roundMoney,
} from './utils/inventoryLogic';
import { normalizeEmail, toIsoDateOnly } from './utils/licenceLogic';
import { cancelAndReissueInvoiceAtomic } from './utils/cancelReissueLogic';
import {
  InsufficientStockError,
  buildPhysicalStockCount,
  cancelOrReturnInvoiceAtomic,
  confirmInvoiceWithStockAtomic,
  getSellableBillingItems,
  normalizeItemUnitConfig,
} from './utils/itemRecipeLogic';
import { generateUuid, rupeesToPaise } from './utils/money';
import {
  PurchaseBillDraftInput,
  VendorBillAllocation,
  cancelPurchaseBillAtomic,
  collectPendingSetupItems,
  confirmPurchaseBillAtomic,
  editConfirmedPurchaseBillAtomic,
  isProductBlockedFromBilling,
  recordVendorAdvanceAtomic,
  resolvePendingItemSetupAtomic,
  savePurchaseBillDraftAtomic,
  settleVendorBillsAtomic,
} from './utils/purchaseBillLogic';
import {
  VendorBillImportInput,
  saveVendorBillImportIdempotent,
} from './utils/vendorBillImporter';

function formatNowTimestamp(): string {
  return new Date().toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTodayDate(): string {
  return new Date().toLocaleDateString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function App() {
  // Platform Stores, Licences, Roles & Auth State
  const [platformState, setPlatformState] = useState<PlatformState>(() => loadPlatformState());
  const prototypeEnabled = shouldShowPrototypeLogins({
    DEV: import.meta.env.DEV,
    VITE_ENABLE_PROTOTYPE_LOGINS: import.meta.env.VITE_ENABLE_PROTOTYPE_LOGINS,
  });
  const emailTestLoginEnabled = useMemo(
    () =>
      isEmailTestLoginEnabled(
        {
          DEV: import.meta.env.DEV,
          VITE_ENABLE_EMAIL_TEST_LOGIN: import.meta.env.VITE_ENABLE_EMAIL_TEST_LOGIN,
          VITE_PRODUCTION_HOSTS: import.meta.env.VITE_PRODUCTION_HOSTS,
        },
        undefined,
        () => {},
      ),
    [],
  );

  const [firebaseAuthEmail, setFirebaseAuthEmail] = useState<string | null>(null);
  const [firebaseAuthName, setFirebaseAuthName] = useState<string | null>(null);
  const [prototypeAuth, setPrototypeAuth] = useState<{
    email: string;
    displayName?: string;
    authSource?: Exclude<AuthSessionSource, 'google'>;
  } | null>(() => {
    if ((!prototypeEnabled && !emailTestLoginEnabled) || typeof window === 'undefined') {
      return null;
    }
    try {
      const raw = window.localStorage.getItem(PROTOTYPE_SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        email: string;
        displayName?: string;
        authSource?: Exclude<AuthSessionSource, 'google'>;
      };
      if (parsed.authSource === 'test_email' && !emailTestLoginEnabled) return null;
      if (parsed.authSource !== 'test_email' && !prototypeEnabled) return null;
      return parsed;
    } catch {
      return null;
    }
  });
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [hashLocation, setHashLocation] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.hash : '',
  );

  useEffect(() => {
    const unsub = subscribeAuthUser((u) => {
      setFirebaseAuthEmail(u?.email ?? null);
      setFirebaseAuthName(u?.displayName ?? null);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => setHashLocation(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const updatePlatformState = useCallback((next: PlatformState) => {
    setPlatformState(next);
    savePlatformState(next);
  }, []);

  const activeLoginInput = useMemo(() => {
    if (firebaseAuthEmail) {
      return {
        email: firebaseAuthEmail,
        displayName: firebaseAuthName ?? undefined,
        authSource: 'google' as const,
      };
    }
    if (prototypeAuth?.email) {
      const src = prototypeAuth.authSource === 'test_email' ? 'test_email' : 'prototype';
      if (src === 'test_email' && !emailTestLoginEnabled) return null;
      if (src === 'prototype' && !prototypeEnabled) return null;
      return {
        email: prototypeAuth.email,
        displayName: prototypeAuth.displayName,
        authSource: src as AuthSessionSource,
      };
    }
    return null;
  }, [emailTestLoginEnabled, firebaseAuthEmail, firebaseAuthName, prototypeAuth, prototypeEnabled]);

  const loginResolution = useMemo(() => {
    if (!activeLoginInput) return null;
    return authzProvider.resolveLoginForGoogleEmail(activeLoginInput.email, platformState, {
      displayName: activeLoginInput.displayName,
      authSource: activeLoginInput.authSource,
    });
  }, [activeLoginInput, platformState]);

  const authSession = loginResolution?.authorized ? loginResolution.session : null;
  const deniedResolution =
    loginResolution && !loginResolution.authorized ? loginResolution : null;

  const effectiveHashRoute = useMemo(() => {
    if (!authSession) return null;
    const requested = parseHashRoute(hashLocation);
    const fallback = getDefaultHashForRole(authSession.role);
    if (!requested) return fallback;
    return authzProvider.canAccessRoute(authSession, requested, platformState)
      ? requested
      : fallback;
  }, [authSession, hashLocation, platformState]);

  useEffect(() => {
    if (typeof window === 'undefined' || !effectiveHashRoute) return;
    if (window.location.hash !== effectiveHashRoute) {
      window.location.hash = effectiveHashRoute;
      setHashLocation(effectiveHashRoute);
    }
  }, [effectiveHashRoute]);

  const effectiveShopRole = useMemo(() => {
    if (!authSession) return 'admin' as const;
    if (authSession.role === 'owner' && authSession.linkedShopAccess) {
      return authSession.linkedShopAccess.role;
    }
    return authSession.role;
  }, [authSession]);

  const activeStore = useMemo(() => {
    if (!authSession) return null;
    if (authSession.role === 'super_admin') {
      return (
        platformState.stores.find((s) => s.isInternalCompanyStore) ??
        platformState.stores[0] ??
        null
      );
    }
    if (authSession.role === 'owner' && authSession.linkedShopAccess) {
      return (
        platformState.stores.find((s) => s.id === authSession.linkedShopAccess?.storeId) ??
        null
      );
    }
    return platformState.stores.find((s) => s.id === authSession.storeId) ?? null;
  }, [authSession, platformState.stores]);

  // Default billing mode based on viewport width: Mobile & Tablet -> Touch, Desktop -> Normal
  const [mode, setMode] = useState<BillingMode>(() =>
    typeof window !== 'undefined' ? getDefaultBillingMode(window.innerWidth) : 'normal',
  );

  // Admin Panel & Business Presets (loaded strictly via repository interface)
  const [adminSettings, setAdminSettings] = useState<AdminSettingsStore>(() =>
    ksBillingRepository.getAdminSettings(),
  );

  const allowedBusinessIds = useMemo(() => {
    if (!authSession || !activeStore) return Object.keys(adminSettings.businesses);
    const storeBizIds = activeStore.businessUnits.map((b) => b.businessId);
    const sessionBizIds =
      authSession.role === 'owner' && authSession.linkedShopAccess
        ? authSession.linkedShopAccess.allowedBusinessIds
        : authSession.allowedBusinessIds;
    const allowed = sessionBizIds.filter((id) => storeBizIds.includes(id));
    return allowed.length > 0 ? allowed : storeBizIds;
  }, [activeStore, adminSettings.businesses, authSession]);

  const businessList = useMemo(
    () =>
      allowedBusinessIds
        .map((id) => adminSettings.businesses[id])
        .filter((b): b is NonNullable<typeof b> => Boolean(b)),
    [adminSettings.businesses, allowedBusinessIds],
  );

  const activeBusinessConfig = useMemo(() => {
    if (allowedBusinessIds.includes(adminSettings.activeBusinessId)) {
      const matched = adminSettings.businesses[adminSettings.activeBusinessId];
      if (matched) return matched;
    }
    return businessList[0] ?? Object.values(adminSettings.businesses)[0];
  }, [adminSettings.activeBusinessId, adminSettings.businesses, allowedBusinessIds, businessList]);
  const activeBusinessId = activeBusinessConfig.businessId;

  const effectiveFeatureFlags = useMemo(
    () => getEffectiveFeatureFlagsForStore(activeStore, activeBusinessConfig.featureFlags),
    [activeBusinessConfig.featureFlags, activeStore],
  );

  const activeStoreUser = useMemo(() => {
    if (!authSession || !activeStore) return null;
    const targetId =
      authSession.role === 'owner' && authSession.linkedShopAccess
        ? authSession.linkedShopAccess.storeUserId
        : authSession.storeUserId;
    if (targetId) {
      const byId = activeStore.users.find((u) => u.id === targetId);
      if (byId) return byId;
    }
    const emailNorm = normalizeEmail(authSession.email);
    return activeStore.users.find((u) => normalizeEmail(u.email) === emailNorm) ?? null;
  }, [activeStore, authSession]);

  const allowedBillingModes = useMemo(
    () =>
      activeStoreUser
        ? getAllowedBillingModesForUser(activeStoreUser)
        : getAllowedBillingModesForStore(activeStore),
    [activeStore, activeStoreUser],
  );

  // Sync user's preferred/default mode on login or user preference update
  const activeUserModeKey = `${authSession?.email ?? ''}:${activeStoreUser?.id ?? ''}:${activeStoreUser?.defaultBillingMode ?? ''}:${allowedBillingModes.join(',')}`;
  useEffect(() => {
    if (!authSession || !activeStoreUser) return;
    const preferred = getDefaultBillingModeForUser(
      activeStoreUser,
      typeof window !== 'undefined' ? window.innerWidth : undefined,
    );
    setMode(preferred);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUserModeKey]);

  useEffect(() => {
    if (!allowedBillingModes.includes(mode)) {
      setMode(allowedBillingModes[0] ?? 'touch');
    }
  }, [allowedBillingModes, mode]);

  const planBanner = useMemo(() => getShopPlanBannerInfo(activeStore), [activeStore]);

  // Module 1: Products, Stock Movements & Physical Stock Counts (strictly scoped by businessId via repository)
  const [managedProducts, setManagedProducts] = useState<ManagedProduct[]>(() =>
    ksBillingRepository.listItems(activeBusinessConfig.businessId),
  );
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(() =>
    ksBillingRepository.listMovements(activeBusinessConfig.businessId),
  );
  const [physicalCounts, setPhysicalCounts] = useState<PhysicalStockCountRecord[]>(() =>
    ksBillingRepository.listPhysicalCounts(activeBusinessConfig.businessId),
  );

  // Module 2: Customer & Vendor Directory State (strictly scoped per businessId so Name 1 never leaks to Name 2)
  const [customerRecords, setCustomerRecords] = useState<CustomerRecord[]>(
    () => loadBusinessDirectoryBucket(activeBusinessConfig.businessId).customers,
  );
  const [vendorRecords, setVendorRecords] = useState<VendorRecord[]>(() =>
    ksBillingRepository.listVendors(activeBusinessConfig.businessId),
  );
  const [customerLedger, setCustomerLedger] = useState<CustomerLedgerEntry[]>(
    () => loadBusinessDirectoryBucket(activeBusinessConfig.businessId).customerLedger,
  );
  const [customerEstimates] = useState<CustomerEstimate[]>(
    createInitialCustomerEstimates,
  );
  const [vendorLedger, setVendorLedger] = useState<VendorLedgerEntry[]>(() =>
    ksBillingRepository.listVendorLedger(activeBusinessConfig.businessId),
  );
  const [purchaseBills, setPurchaseBills] = useState<PurchaseBill[]>(() =>
    ksBillingRepository.listPurchaseBills(activeBusinessConfig.businessId),
  );
  const [offlineOcrQueue, setOfflineOcrQueue] = useState<OfflineOcrQueueItem[]>(() =>
    ksBillingRepository.listOfflineOcrQueue(activeBusinessConfig.businessId),
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(
    () => loadBusinessDirectoryBucket(activeBusinessConfig.businessId).auditLogs,
  );
  const [moneyFlowBucket, setMoneyFlowBucket] = useState<MoneyFlowBusinessBucket>(
    () => loadMoneyFlowBucket(activeBusinessConfig.businessId),
  );
  const [partnerBucket, setPartnerBucket] = useState<PartnerBusinessBucket>(
    () => loadPartnerBucket(activeBusinessConfig.businessId),
  );
  const [quotations, setQuotations] = useState<QuotationRecord[]>(
    () => loadQuotationsForBusiness(activeBusinessConfig.businessId),
  );
  const [kotBucket, setKotBucket] = useState<KotBusinessBucket>(
    () => loadKotBucket(activeBusinessConfig.businessId),
  );
  const [kotStaffSession, setKotStaffSession] = useState<{
    storeId: string;
    businessId: string;
    accountId: string;
    role: KotStaffRole;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(KOT_STAFF_SESSION_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as {
        storeId: string;
        businessId: string;
        accountId: string;
        role: KotStaffRole;
      };
    } catch {
      return null;
    }
  });
  const [cartStockDeductedOnKot, setCartStockDeductedOnKot] = useState(false);
  const [shiftHandoverBucket, setShiftHandoverBucket] = useState<ShiftHandoverBucket>(
    () => loadShiftHandoverState(activeBusinessConfig.businessId),
  );
  const [businessCategories, setBusinessCategories] = useState<Category[]>(
    () =>
      loadBusinessCategories(
        activeBusinessConfig.businessId,
        activeBusinessConfig.featureFlags.presetType,
      ),
  );
  const [shiftHandoverOpen, setShiftHandoverOpen] = useState(false);
  const [parcelKotOpen, setParcelKotOpen] = useState(false);
  const [parcelTokenInput, setParcelTokenInput] = useState('');
  const [parcelPaymentStatus, setParcelPaymentStatus] = useState<'paid' | 'pay_later'>('pay_later');
  const [emailLinkedGateDismissedKey, setEmailLinkedGateDismissedKey] = useState<string | null>(null);
  const [emailGateSelectedAccountId, setEmailGateSelectedAccountId] = useState<string>('');
  const [emailGatePin, setEmailGatePin] = useState<string>('');
  const [emailGateError, setEmailGateError] = useState<string | null>(null);
  const [convertingQuotation, setConvertingQuotation] = useState<{
    id: string;
    quotationNumber: string;
  } | null>(null);
  const [pendingBarcodeForAdd, setPendingBarcodeForAdd] = useState<string | null>(null);

  // Derive staff permissions from authenticated session role + add-on/base licence writability
  const userRole: UserRole = effectiveShopRole === 'cashier' ? 'cashier' : 'admin';
  const activePermissions = ROLE_PERMISSIONS[userRole];
  const actorName = authSession?.displayName || activePermissions.label;

  const inventoryAddOnStatus = useMemo(
    () => isStoreAddOnWritable(activeStore, 'inventory_stock'),
    [activeStore],
  );
  const purchaseOcrAddOnStatus = useMemo(
    () => isStoreAddOnWritable(activeStore, 'purchase_ocr'),
    [activeStore],
  );
  const customersAddOnStatus = useMemo(
    () => isStoreAddOnWritable(activeStore, 'customers_directory'),
    [activeStore],
  );
  const vendorsAddOnStatus = useMemo(
    () => isStoreAddOnWritable(activeStore, 'vendors_directory'),
    [activeStore],
  );
  const voiceAddOnStatus = useMemo(
    () => isStoreAddOnWritable(activeStore, 'voice_billing'),
    [activeStore],
  );
  const moneyFlowAddOnStatus = useMemo(
    () => isStoreAddOnWritable(activeStore, 'money_flow'),
    [activeStore],
  );
  const partnerAddOnStatus = useMemo(
    () => isStoreAddOnWritable(activeStore, 'partner_money_flow'),
    [activeStore],
  );

  const inventoryPermissions = useMemo(
    () => getEffectiveModulePermissions(activePermissions, activeStore, 'inventory_stock'),
    [activePermissions, activeStore],
  );
  const customerDirectoryPermissions = useMemo(
    () => getEffectiveModulePermissions(activePermissions, activeStore, 'customers_directory'),
    [activePermissions, activeStore],
  );
  const vendorDirectoryPermissions = useMemo(
    () => getEffectiveModulePermissions(activePermissions, activeStore, 'vendors_directory'),
    [activePermissions, activeStore],
  );

  // Active billing products ONLY show sellable active items (raw materials excluded; recipes carry canMakePortions)
  const activeBillingProducts: Product[] = useMemo(
    () => getSellableBillingItems(managedProducts),
    [managedProducts],
  );

  const billingCustomers: Customer[] = useMemo(
    () =>
      customerRecords
        .filter((c) => c.status === 'active')
        .map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          gstin: c.gstin,
          city: c.city,
          type: c.customerType === 'Retail' ? 'Retail' : 'Business',
        })),
    [customerRecords],
  );

  // Shared billing state preserved across all four billing modes & customer edits
  const [selectedCustomer, setSelectedCustomer] = useState<Customer>(CASH_BILL_CUSTOMER);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [billDiscount, setBillDiscount] = useState<BillDiscount>({ type: 'percent', value: 0 });
  const [taxEnabled, setTaxEnabled] = useState<boolean>(true);
  const [roundOffEnabled, setRoundOffEnabled] = useState<boolean>(true);
  const [billNote, setBillNote] = useState<string>('');

  // Held & Recent bills (strictly scoped per businessId via repository)
  const [heldBills, setHeldBills] = useState<HeldBill[]>(() =>
    ksBillingRepository.listHeldBills(activeBusinessConfig.businessId),
  );
  const [recentBills, setRecentBills] = useState<CompletedBill[]>(() =>
    ksBillingRepository.listInvoices(activeBusinessConfig.businessId),
  );
  const [invoiceSeq, setInvoiceSeq] = useState<number>(() =>
    ksBillingRepository.getInvoiceCounter(activeBusinessConfig.businessId),
  );

  // Blocking storage error state — never swallow IndexedDB write failures
  const [storageError, setStorageError] = useState<StoragePersistenceError | null>(() =>
    ksBillingRepository.getLastStorageError(),
  );
  const [adminInitialTab, setAdminInitialTab] = useState<AdminSettingsTab>('printer');

  const desktopShortcutHints = useMemo<Partial<Record<ShortcutActionId, string>>>(() => {
    return {
      focusSearch: 'Alt+S / /',
      openCustomer: 'Alt+C',
      holdBill: 'Alt+H',
      openPayment: 'Alt+P',
      openRecentHeld: 'Alt+R',
      cycleMode: 'Alt+M',
    };
  }, []);

  // Negative stock warning banner (shown visibly when restaurant/negative-stock-enabled sale pushes stock < 0)
  const [negativeStockBanner, setNegativeStockBanner] = useState<string[]>([]);

  // Undo removed item state
  const [lastRemovedItem, setLastRemovedItem] = useState<CartItem | null>(null);

  // Modal & drawer states
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [postPayState, setPostPayState] = useState<{
    bill: CompletedBill;
    stockAlreadyDeducted: boolean;
  } | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<CompletedBill | null>(null);
  const [billsDrawerOpen, setBillsDrawerOpen] = useState(false);
  const [billsDrawerTab, setBillsDrawerTab] = useState<'held' | 'recent'>('held');
  const [reissueTargetBill, setReissueTargetBill] = useState<CompletedBill | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Hybrid Architecture & Sync State
  const [hybridState, setHybridState] = useState<HybridState>(createInitialHybridState);

  // Workspace view & cross-profile jump target
  const [activeView, setActiveView] = useState<WorkspaceView>('billing');
  const [profileJump, setProfileJump] = useState<{ role: PartyRole; id: string } | null>(null);

  const loadBusinessScopedData = useCallback((targetBusinessId: string) => {
    const items = ksBillingRepository.listItems(targetBusinessId);
    const movements = ksBillingRepository.listMovements(targetBusinessId);
    const invoices = ksBillingRepository.listInvoices(targetBusinessId);
    const held = ksBillingRepository.listHeldBills(targetBusinessId);
    const counts = ksBillingRepository.listPhysicalCounts(targetBusinessId);
    const bills = ksBillingRepository.listPurchaseBills(targetBusinessId);
    const vendors = ksBillingRepository.listVendors(targetBusinessId);
    const vLedger = ksBillingRepository.listVendorLedger(targetBusinessId);
    const ocrQueue = ksBillingRepository.listOfflineOcrQueue(targetBusinessId);
    const counter = ksBillingRepository.getInvoiceCounter(targetBusinessId);
    const dirBucket = loadBusinessDirectoryBucket(targetBusinessId);
    const mfBucket = loadMoneyFlowBucket(targetBusinessId);
    const ptnBucket = loadPartnerBucket(targetBusinessId);
    const quoteList = loadQuotationsForBusiness(targetBusinessId);
    const nextKot = loadKotBucket(targetBusinessId);
    const nextShift = loadShiftHandoverState(targetBusinessId);
    setCustomerRecords(dirBucket.customers);
    setCustomerLedger(dirBucket.customerLedger);
    setAuditLogs(dirBucket.auditLogs);
    setMoneyFlowBucket(mfBucket);
    setPartnerBucket(ptnBucket);
    setQuotations(quoteList);
    setKotBucket(nextKot);
    setShiftHandoverBucket(nextShift);
    setBusinessCategories(
      loadBusinessCategories(targetBusinessId, effectiveFeatureFlags.presetType),
    );
    setConvertingQuotation(null);
    setManagedProducts(items);
    setStockMovements(movements);
    setRecentBills(invoices);
    setHeldBills(held);
    setPhysicalCounts(counts);
    setPurchaseBills(bills);
    setVendorRecords(vendors);
    setVendorLedger(vLedger);
    setOfflineOcrQueue(ocrQueue);
    setInvoiceSeq(counter);
    setNegativeStockBanner([]);
  }, []);

  useEffect(() => {
    setBusinessCategories(
      loadBusinessCategories(activeBusinessId, effectiveFeatureFlags.presetType),
    );
  }, [activeBusinessId, effectiveFeatureFlags.presetType]);

  // Keep adminSettings synchronized with activeStore's business units & fixed template
  useEffect(() => {
    if (!activeStore) return;
    const syncedBusinesses = buildBusinessConfigsForStore(activeStore, adminSettings);
    const targetBizId = allowedBusinessIds.includes(adminSettings.activeBusinessId)
      ? adminSettings.activeBusinessId
      : allowedBusinessIds[0];
    if (
      targetBizId &&
      (targetBizId !== adminSettings.activeBusinessId ||
        !adminSettings.businesses[targetBizId])
    ) {
      const nextStore: AdminSettingsStore = {
        activeBusinessId: targetBizId,
        businesses: syncedBusinesses,
      };
      ksBillingRepository.saveAdminSettings(nextStore);
      setAdminSettings(nextStore);
      loadBusinessScopedData(targetBizId);
    }
  }, [activeStore, adminSettings, allowedBusinessIds, loadBusinessScopedData]);

  // Persist customerRecords, customerLedger, and auditLogs scoped per activeBusinessId
  useEffect(() => {
    saveBusinessDirectoryBucket(activeBusinessId, {
      customers: customerRecords,
      customerLedger,
      auditLogs,
    });
  }, [activeBusinessId, auditLogs, customerLedger, customerRecords]);

  const reloadAllFromRepository = useCallback(() => {
    const nextAdmin = ksBillingRepository.getAdminSettings();
    setAdminSettings(nextAdmin);
    loadBusinessScopedData(nextAdmin.activeBusinessId);
  }, [loadBusinessScopedData]);

  // Hydrate from IndexedDB (Dexie) on startup + subscribe to storage failures
  useEffect(() => {
    let active = true;
    const unsubscribe = ksBillingRepository.subscribeStorageError((err) => {
      if (active) setStorageError(err);
    });
    void ksBillingRepository
      .init()
      .then(() => {
        if (!active) return;
        reloadAllFromRepository();
      })
      .catch(() => {
        // Error already surfaced via subscribeStorageError -> blocking StorageErrorModal
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [reloadAllFromRepository]);

  const handleExportEmergencyBackup = useCallback(async () => {
    const json = await ksBillingRepository.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ks-billing-emergency-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  const handleSaveAdminSettings = useCallback(
    (nextStore: AdminSettingsStore) => {
      const switched = nextStore.activeBusinessId !== adminSettings.activeBusinessId;
      ksBillingRepository.saveAdminSettings(nextStore);
      setAdminSettings(nextStore);
      if (switched) {
        loadBusinessScopedData(nextStore.activeBusinessId);
        setCart([]);
        setBillDiscount({ type: 'percent', value: 0 });
        setBillNote('');
        setSelectedCustomer(CASH_BILL_CUSTOMER);
        setLastRemovedItem(null);
      }
    },
    [adminSettings.activeBusinessId, loadBusinessScopedData],
  );

  const handleSwitchBusiness = useCallback(
    (nextBusinessId: string) => {
      if (nextBusinessId === adminSettings.activeBusinessId) return;
      const targetBiz = adminSettings.businesses[nextBusinessId];
      if (!targetBiz) return;
      const nextStore: AdminSettingsStore = {
        ...adminSettings,
        activeBusinessId: nextBusinessId,
      };
      ksBillingRepository.saveAdminSettings(nextStore);
      setAdminSettings(nextStore);
      loadBusinessScopedData(nextBusinessId);
      setCart([]);
      setBillDiscount({ type: 'percent', value: 0 });
      setBillNote('');
      setSelectedCustomer(CASH_BILL_CUSTOMER);
      setLastRemovedItem(null);
      setMobileCartOpen(false);
      setToastMessage(`Switched business to ${targetBiz.businessName}`);
    },
    [adminSettings, loadBusinessScopedData],
  );

  const normalSearchRef = useRef<HTMLInputElement | null>(null);

  const liveHybridStatus = useMemo(() => deriveHybridStatus(hybridState), [hybridState]);
  const pendingOfflineCount = useMemo(
    () => hybridState.pendingQueue.filter((q) => q.status === 'Pending Sync').length,
    [hybridState.pendingQueue],
  );
  const unresolvedConflictCount = useMemo(
    () => hybridState.conflicts.filter((c) => c.status === 'Needs Review').length,
    [hybridState.conflicts],
  );
  const currentHybridDevice = useMemo(
    () =>
      hybridState.devices.find((d) => d.deviceId === hybridState.currentDeviceId) ??
      hybridState.devices[1] ??
      hybridState.devices[0],
    [hybridState.currentDeviceId, hybridState.devices],
  );

  // Collision-proof offline invoice numbering when Main PC is unavailable (Condition C)
  const invoiceNumber = useMemo(() => {
    if (hybridState.condition === 'OFFLINE_INDEPENDENT' && currentHybridDevice) {
      const nextOfflineSeq = hybridState.offlineSeqByDevice[currentHybridDevice.deviceCode] ?? 1;
      return generateOfflineInvoiceNumber(currentHybridDevice.deviceCode, nextOfflineSeq);
    }
    return generateInvoiceNumber(invoiceSeq);
  }, [currentHybridDevice, hybridState.condition, hybridState.offlineSeqByDevice, invoiceSeq]);

  const summary = useMemo(
    () => calculateBillSummary(cart, billDiscount, taxEnabled, roundOffEnabled),
    [cart, billDiscount, taxEnabled, roundOffEnabled],
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const handleUpdateMoneyFlowBucket = useCallback(
    (next: MoneyFlowBusinessBucket, msg?: string) => {
      saveMoneyFlowBucket(activeBusinessId, next);
      setMoneyFlowBucket(next);
      if (msg) showToast(msg);
    },
    [activeBusinessId, showToast],
  );

  const handleUpdatePartnerBuckets = useCallback(
    (
      nextPartner: PartnerBusinessBucket,
      nextMoneyFlow?: MoneyFlowBusinessBucket,
      msg?: string,
    ) => {
      savePartnerBucket(activeBusinessId, nextPartner);
      setPartnerBucket(nextPartner);
      if (nextMoneyFlow) {
        saveMoneyFlowBucket(activeBusinessId, nextMoneyFlow);
        setMoneyFlowBucket(nextMoneyFlow);
      }
      if (msg) showToast(msg);
    },
    [activeBusinessId, showToast],
  );

  const getCurrentBusinessBackupInput = useCallback((): BusinessBackupStateInput | null => {
    if (!activeStore) return null;
    return {
      store: activeStore,
      businessId: activeBusinessId,
      invoiceCounter: invoiceSeq,
      settings: activeBusinessConfig,
      items: managedProducts,
      movements: stockMovements,
      invoices: recentBills,
      heldBills,
      physicalCounts,
      purchaseBills,
      vendors: vendorRecords,
      vendorLedger,
      offlineOcrQueue,
      customers: customerRecords,
      customerLedger,
      auditLogs,
      moneyFlow: moneyFlowBucket,
      partner: partnerBucket,
    };
  }, [
    activeBusinessConfig,
    activeBusinessId,
    activeStore,
    auditLogs,
    customerLedger,
    customerRecords,
    heldBills,
    invoiceSeq,
    managedProducts,
    moneyFlowBucket,
    offlineOcrQueue,
    partnerBucket,
    physicalCounts,
    purchaseBills,
    recentBills,
    stockMovements,
    vendorLedger,
    vendorRecords,
  ]);

  const handleApplyRestoredBackup = useCallback(
    (payload: KsBusinessBackupPayload) => {
      const bizId = activeBusinessId;
      const d = payload.data;

      ksBillingRepository.saveItems(bizId, d.items);
      ksBillingRepository.saveMovements(bizId, d.movements);
      ksBillingRepository.saveInvoices(bizId, d.invoices);
      ksBillingRepository.saveHeldBills(bizId, d.heldBills);
      ksBillingRepository.savePhysicalCounts(bizId, d.physicalCounts);
      ksBillingRepository.savePurchaseBills(bizId, d.purchaseBills);
      ksBillingRepository.saveVendors(bizId, d.vendors);
      ksBillingRepository.saveVendorLedger(bizId, d.vendorLedger);
      ksBillingRepository.saveOfflineOcrQueue(bizId, d.offlineOcrQueue);
      ksBillingRepository.saveInvoiceCounter(bizId, d.invoiceCounter);

      saveBusinessDirectoryBucket(bizId, {
        customers: d.customers,
        customerLedger: d.customerLedger,
        auditLogs: d.auditLogs,
      });

      if (d.moneyFlow) {
        saveMoneyFlowBucket(bizId, d.moneyFlow);
        setMoneyFlowBucket(d.moneyFlow);
      }
      if (d.partner) {
        savePartnerBucket(bizId, d.partner);
        setPartnerBucket(d.partner);
      }
      if (d.settings) {
        const nextSettings = mergeRestoredBusinessSettings(adminSettings, bizId, d.settings);
        ksBillingRepository.saveAdminSettings(nextSettings);
        setAdminSettings(nextSettings);
      }

      loadBusinessScopedData(bizId);
      setCart([]);
      setBillDiscount({ type: 'percent', value: 0 });
      setBillNote('');
      setSelectedCustomer(CASH_BILL_CUSTOMER);
      setLastRemovedItem(null);
      showToast(`Restored database backup for ${payload.businessName}.`);
    },
    [activeBusinessId, adminSettings, loadBusinessScopedData, showToast],
  );

  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => setToastMessage(null), 2800);
    return () => window.clearTimeout(id);
  }, [toastMessage]);

  useEffect(() => {
    if (!lastRemovedItem) return;
    const id = window.setTimeout(() => setLastRemovedItem(null), 6500);
    return () => window.clearTimeout(id);
  }, [lastRemovedItem]);

  const handleAddProduct = useCallback(
    (product: Product, qty = 1, rateOverride?: number) => {
      const managed = managedProducts.find((p) => p.id === product.id);
      const check = isProductBlockedFromBilling(managed ?? product);
      if (check.blocked) {
        playWarningTone(Boolean(activeBusinessConfig.device.soundFeedback));
        showToast(check.reason || 'Sale price pending setup in Inventory → Pending Items.');
        return;
      }
      setCart((prev) => addProductToCart(prev, product, qty, rateOverride));
    },
    [activeBusinessConfig.device.soundFeedback, managedProducts, showToast],
  );

  // Touch Billing exact select/add rule (first tap adds qty 1; re-tap selects without incrementing)
  const handleTouchSelectOrAdd = useCallback(
    (product: Product) => {
      const managed = managedProducts.find((p) => p.id === product.id);
      const check = isProductBlockedFromBilling(managed ?? product);
      if (check.blocked) {
        playWarningTone(Boolean(activeBusinessConfig.device.soundFeedback));
        showToast(check.reason || 'Sale price pending setup in Inventory → Pending Items.');
        return {
          selectedProductId: product.id,
          currentQty: 0,
        };
      }
      const result = handleTouchProductSelect(cart, product);
      if (result.addedNew) {
        setCart(result.nextCart);
      }
      return {
        selectedProductId: result.selectedProductId,
        currentQty: result.currentQty,
      };
    },
    [activeBusinessConfig.device.soundFeedback, cart, managedProducts, showToast],
  );

  const handleUpdateQty = useCallback((productId: string, qty: number, rate?: number) => {
    setCart((prev) => {
      if (qty <= 0) {
        const target = prev.find(
          (i) => i.productId === productId && (rate === undefined || i.rate === rate),
        );
        if (target) setLastRemovedItem(target);
      }
      return updateCartItemQty(prev, productId, qty, rate);
    });
  }, []);

  const handleUpdateRate = useCallback((productId: string, rate: number) => {
    setCart((prev) => updateCartItemRate(prev, productId, rate));
  }, []);

  const handleUpdateDiscount = useCallback((productId: string, discountPercent: number) => {
    setCart((prev) => updateCartItemDiscount(prev, productId, discountPercent));
  }, []);

  const handleRemoveItem = useCallback((productId: string, rate?: number) => {
    setCart((prev) => {
      const target = prev.find(
        (i) => i.productId === productId && (rate === undefined || i.rate === rate),
      );
      if (target) {
        setLastRemovedItem(target);
      }
      return removeCartItem(prev, productId, rate);
    });
  }, []);

  const handleUndoRemove = useCallback(() => {
    if (!lastRemovedItem) return;
    setCart((prev) => restoreCartItem(prev, lastRemovedItem));
    showToast(`Restored ${lastRemovedItem.shortName} (Qty ${lastRemovedItem.qty})`);
    setLastRemovedItem(null);
  }, [lastRemovedItem, showToast]);

  const handleUpdateStoreUsers = useCallback(
    (nextUsers: StoreUser[]) => {
      if (!activeStore) return;
      updatePlatformState({
        ...platformState,
        stores: platformState.stores.map((s) =>
          s.id === activeStore.id
            ? { ...s, users: nextUsers, updatedAt: toIsoDateOnly(new Date()) }
            : s,
        ),
      });
    },
    [activeStore, platformState, updatePlatformState],
  );

  const handleUpdateQuotations = useCallback(
    (next: QuotationRecord[]) => {
      setQuotations(next);
      saveQuotationsForBusiness(activeBusinessId, next);
    },
    [activeBusinessId],
  );

  const handleUpdateKotBucket = useCallback(
    (next: KotBusinessBucket) => {
      setKotBucket(next);
      saveKotBucket(next.businessId, next);
      if (authSession && !kotStaffSession) {
        setEmailLinkedGateDismissedKey(
          `${authSession.email.toLowerCase()}:${next.businessId}`,
        );
      }
    },
    [authSession, kotStaffSession],
  );

  const handleKotStaffLogin = useCallback(
    (
      identifier: string,
      pinOrPassword: string,
      shopEmail?: string,
    ): { ok: boolean; error?: string } => {
      const res = authenticateKotLocalStaff({
        stores: platformState.stores,
        identifier,
        pinOrPassword,
        shopEmail,
        preferredBusinessId: authSession ? activeBusinessId : undefined,
      });
      if (!res.ok || !res.storeId || !res.businessId || !res.account) {
        return { ok: false, error: res.error || 'Invalid local staff credentials.' };
      }
      const nextSession = {
        storeId: res.storeId,
        businessId: res.businessId,
        accountId: res.account.id,
        role: res.account.role,
      };
      setKotStaffSession(nextSession);
      setKotBucket(loadKotBucket(res.businessId));
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(KOT_STAFF_SESSION_STORAGE_KEY, JSON.stringify(nextSession));
      }
      return { ok: true };
    },
    [activeBusinessId, authSession, platformState.stores],
  );

  const handleDeductStockOnKot = useCallback(
    (ticket: KotTicket, updatedBucket: KotBusinessBucket) => {
      if (!updatedBucket.settings.deductStockOnKot) return;
      const targetBiz = updatedBucket.businessId;
      ksBillingRepository.runAtomicTransaction(targetBiz, (tx) => {
        const res = deductStockForKotLines({
          bucket: updatedBucket,
          ticket,
          items: tx.getItems(),
          movements: tx.getMovements(),
          actorName: ticket.createdBy || actorName,
        });
        if (res.deducted) {
          tx.saveItems(res.items);
          tx.saveMovements(res.movements);
          if (targetBiz === activeBusinessId) {
            setManagedProducts(res.items);
            setStockMovements(res.movements);
          }
        }
        return res;
      });
    },
    [activeBusinessId, actorName],
  );

  const handleLaunchStaffTerminal = useCallback(
    (account: KotLocalStaffAccount) => {
      if (!activeStore) return;
      const nextSession = {
        storeId: activeStore.id,
        businessId: account.businessId,
        accountId: account.id,
        role: account.role,
      };
      setKotStaffSession(nextSession);
      setKotBucket(loadKotBucket(account.businessId));
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(KOT_STAFF_SESSION_STORAGE_KEY, JSON.stringify(nextSession));
      }
    },
    [activeStore],
  );

  const handleExitKotStaffTerminal = useCallback(() => {
    setKotStaffSession(null);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(KOT_STAFF_SESSION_STORAGE_KEY);
    }
  }, []);

  const handleTransferStoreToKitchen = useCallback(
    (params: {
      businessId?: string;
      itemId: string;
      qty: number;
      note?: string;
      actorRole: KotStaffRole | PlatformRole;
      actorName: string;
    }): { ok: boolean; error?: string } => {
      const targetBiz = params.businessId || activeBusinessId;
      const currentBucket =
        kotBucket.businessId === targetBiz ? kotBucket : loadKotBucket(targetBiz);
      return ksBillingRepository.runAtomicTransaction(targetBiz, (tx) => {
        const res = transferStoreRoomToKitchenStock({
          bucket: currentBucket,
          items: tx.getItems(),
          movements: tx.getMovements(),
          itemId: params.itemId,
          qty: params.qty,
          actorRole: params.actorRole,
          actorName: params.actorName,
          note: params.note,
        });
        if (!res.ok) {
          return { ok: false, error: res.error };
        }
        tx.saveItems(res.items);
        tx.saveMovements(res.movements);
        saveKotBucket(targetBiz, res.bucket);
        if (targetBiz === activeBusinessId || kotBucket.businessId === targetBiz) {
          setKotBucket(res.bucket);
        }
        if (targetBiz === activeBusinessId) {
          setManagedProducts(res.items);
          setStockMovements(res.movements);
        }
        return { ok: true };
      });
    },
    [activeBusinessId, kotBucket],
  );

  const handleSendSeatToCashierHold = useCallback(
    (heldBill: HeldBill, closedSeatLabel: string) => {
      const targetBiz = heldBill.businessId || activeBusinessId;
      const existing = ksBillingRepository.listHeldBills(targetBiz);
      const nextHeld = [heldBill, ...existing];
      ksBillingRepository.saveHeldBills(targetBiz, nextHeld);
      if (targetBiz === activeBusinessId) {
        setHeldBills(nextHeld);
      }
      showToast(`Seat ${closedSeatLabel} sent to Cashier Hold Line`);
    },
    [activeBusinessId, showToast],
  );

  const handleConvertQuotationToBillDraft = useCallback(
    (quotation: QuotationRecord) => {
      const draft = prepareBillDraftFromQuotation(quotation);
      setCart(draft.items);
      setSelectedCustomer(draft.customer);
      setBillDiscount(draft.billDiscount);
      setTaxEnabled(draft.taxEnabled);
      setRoundOffEnabled(draft.roundOffEnabled);
      setBillNote(draft.note);
      setConvertingQuotation({
        id: draft.sourceQuotationId,
        quotationNumber: draft.sourceQuotationNumber,
      });
      setActiveView('billing');
      showToast(
        `Loaded editable bill draft from ${draft.sourceQuotationNumber}. Stock deducts only on Save Bill.`,
      );
    },
    [showToast],
  );

  const resetActiveBill = useCallback(() => {
    setCart([]);
    setBillDiscount({ type: 'percent', value: 0 });
    setBillNote('');
    setSelectedCustomer(CASH_BILL_CUSTOMER);
    setMobileCartOpen(false);
    setLastRemovedItem(null);
    setConvertingQuotation(null);
    setCartStockDeductedOnKot(false);
  }, []);

  const handleClearCart = useCallback(() => {
    setCart([]);
    setBillDiscount({ type: 'percent', value: 0 });
    setBillNote('');
    setLastRemovedItem(null);
    setConvertingQuotation(null);
    setCartStockDeductedOnKot(false);
    showToast('Current bill cleared');
  }, [showToast]);

  const handleHoldBill = useCallback(() => {
    if (!planBanner.canCreateNewBills && cart.length > 0) {
      showToast('Licence expired or suspended — renew to save new bills.');
      return;
    }
    if (cart.length === 0) {
      if (heldBills.length > 0) {
        setBillsDrawerTab('held');
        setBillsDrawerOpen(true);
      } else {
        showToast('Add items before holding a bill');
      }
      return;
    }

    const effectiveCustomer = selectedCustomer.name.trim()
      ? selectedCustomer
      : CASH_BILL_CUSTOMER;

    const held: HeldBill = {
      id: generateUuid(),
      businessId: activeBusinessId,
      label: effectiveCustomer.name,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      customer: effectiveCustomer,
      items: cart,
      billDiscount,
      taxEnabled,
      roundOffEnabled,
      stockDeductedOnKot: cartStockDeductedOnKot || undefined,
      note: billNote,
    };
    setHeldBills((prev) => {
      const next = [held, ...prev];
      ksBillingRepository.saveHeldBills(activeBusinessId, next);
      return next;
    });
    resetActiveBill();
    showToast(`Bill held for ${effectiveCustomer.name}`);
  }, [
    activeBusinessId,
    billDiscount,
    billNote,
    cart,
    heldBills.length,
    planBanner.canCreateNewBills,
    resetActiveBill,
    roundOffEnabled,
    selectedCustomer,
    showToast,
    taxEnabled,
    cartStockDeductedOnKot,
  ]);

  const handleResumeHeld = useCallback(
    (held: HeldBill) => {
      setCart(held.items);
      setSelectedCustomer(held.customer);
      setBillDiscount(held.billDiscount);
      setTaxEnabled(held.taxEnabled);
      setRoundOffEnabled(held.roundOffEnabled);
      setBillNote(held.note);
      setCartStockDeductedOnKot(Boolean(held.stockDeductedOnKot));
      setHeldBills((prev) => {
        const next = prev.filter((b) => b.id !== held.id);
        ksBillingRepository.saveHeldBills(activeBusinessId, next);
        return next;
      });
      setBillsDrawerOpen(false);
      showToast(`Restored held bill for ${held.customer.name}`);
    },
    [activeBusinessId, showToast],
  );

  // Custom desktop keyboard shortcuts (Alt+S/C/H/P/R/M + "/") — desktop/keyboard devices only
  useEffect(() => {
    if (activeView !== 'billing') return;
    const anyModalOpen =
      customerModalOpen ||
      checkoutOpen ||
      billsDrawerOpen ||
      Boolean(activeReceipt) ||
      voiceModalOpen ||
      mobileCartOpen ||
      Boolean(storageError);

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isDesktopKeyboardDevice()) return;
      const isModifier = e.altKey || e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (!isModifier && e.key === '/' && !anyModalOpen && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        if (allowedBillingModes.includes('normal')) {
          setMode('normal');
          window.setTimeout(() => {
            normalSearchRef.current?.focus();
            normalSearchRef.current?.select();
          }, 30);
        }
        return;
      }
      if (!e.altKey || anyModalOpen) return;
      if (key === 's' && allowedBillingModes.includes('normal')) {
        e.preventDefault();
        setMode('normal');
        window.setTimeout(() => normalSearchRef.current?.focus(), 30);
      } else if (key === 'c') {
        e.preventDefault();
        setCustomerModalOpen(true);
      } else if (key === 'h' && cart.length > 0) {
        e.preventDefault();
        handleHoldBill();
      } else if (key === 'p' && cart.length > 0) {
        e.preventDefault();
        if (!planBanner.canCreateNewBills) {
          showToast('Licence expired or suspended — renew to save new bills.');
        } else {
          setCheckoutOpen(true);
        }
      } else if (key === 'r') {
        e.preventDefault();
        setBillsDrawerTab('recent');
        setBillsDrawerOpen(true);
      } else if (key === 'm' && allowedBillingModes.length > 1) {
        e.preventDefault();
        setMode((curr) => allowedBillingModes[(allowedBillingModes.indexOf(curr) + 1) % allowedBillingModes.length]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeView,
    activeReceipt,
    allowedBillingModes,
    billsDrawerOpen,
    cart.length,
    checkoutOpen,
    customerModalOpen,
    handleHoldBill,
    mobileCartOpen,
    planBanner.canCreateNewBills,
    showToast,
    storageError,
    voiceModalOpen,
  ]);

  // Billing Customer Selection / Quick Creation — syncs cleanly with Customer Directory without clearing cart
  const handleApplyCustomer = useCallback(
    (customer: Customer, _nextCustomers: Customer[], created: boolean) => {
      if (created && customer.id !== CASH_BILL_CUSTOMER.id) {
        const now = formatNowTimestamp();
        const newRec: CustomerRecord = {
          id: customer.id,
          role: 'customer',
          name: customer.name,
          phone: customer.phone || '',
          gstin: customer.gstin || '',
          city: customer.city || 'Chennai',
          customerType: customer.gstin ? 'Business' : 'Retail',
          openingBalance: 0,
          creditLimit: customer.gstin ? 50000 : 10000,
          preferredLanguage: 'English',
          whatsappOptIn: true,
          status: 'active',
          createdAt: now,
          createdBy: actorName,
          updatedAt: now,
          updatedBy: actorName,
        };
        setCustomerRecords((prev) => {
          if (prev.some((c) => c.id === customer.id)) return prev;
          return [newRec, ...prev];
        });
        setAuditLogs((prev) => [
          {
            id: `aud-cust-bill-${Date.now()}`,
            entityType: 'customer',
            entityId: customer.id,
            action: 'Created',
            actor: actorName,
            actorRole: activePermissions.label,
            timestamp: now,
            summary: `Created from Billing quick customer entry (${customer.name}).`,
          },
          ...prev,
        ]);
      } else if (customer.id !== CASH_BILL_CUSTOMER.id) {
        // Update phone/gstin if edited on an existing customer from Billing modal
        setCustomerRecords((prev) =>
          prev.map((rec) =>
            rec.id === customer.id
              ? {
                  ...rec,
                  name: customer.name,
                  phone: customer.phone || rec.phone,
                  gstin: customer.gstin ?? rec.gstin,
                  updatedAt: formatNowTimestamp(),
                  updatedBy: actorName,
                }
              : rec,
          ),
        );
      }

      setSelectedCustomer(customer);
      showToast(
        created
          ? `Saved new customer: ${customer.name}`
          : `Customer set to ${customer.name}`,
      );
    },
    [activePermissions.label, actorName, showToast],
  );

  // Confirm Sales Invoice -> Atomic stock/recipe deduction via repository; Offline queues collision-proof bill safely
  const handleCompletePayment = useCallback(
    (
      paymentMethod: PaymentMethod,
      amountTendered: number,
      splitBreakdown?: SplitPaymentBreakdown,
    ) => {
      if (!planBanner.canCreateNewBills) {
        playWarningTone(Boolean(activeBusinessConfig.device.soundFeedback));
        showToast(
          'Licence expired or suspended — renew to save new bills. Existing data remains viewable and exportable.',
        );
        setCheckoutOpen(false);
        return;
      }
      const effectiveCustomer = selectedCustomer.name.trim()
        ? selectedCustomer
        : CASH_BILL_CUSTOMER;

      const draftBill: CompletedBill = {
        id: generateUuid(),
        businessId: activeBusinessId,
        invoiceNumber,
        createdAt: formatNowTimestamp(),
        customer: effectiveCustomer,
        items: cart,
        summary,
        billDiscount,
        taxEnabled,
        paymentMethod,
        amountTendered,
        ...(splitBreakdown ? { splitBreakdown } : {}),
        changeDue: Math.max(0, amountTendered - summary.grandTotal),
        note: billNote,
        modeUsed: mode,
        status: 'Confirmed',
      };

      let finalCompletedBill: CompletedBill = draftBill;

      if (hybridState.condition === 'OFFLINE_INDEPENDENT' && currentHybridDevice) {
        // Condition C: Main PC unavailable — store locally in device queue without faking server sync
        const queued = enqueueOfflineTransaction(
          hybridState,
          {
            deviceId: currentHybridDevice.deviceId,
            deviceCode: currentHybridDevice.deviceCode,
            deviceName: currentHybridDevice.deviceName,
            type: 'Offline Invoice',
            customer: effectiveCustomer,
            paymentMethod,
            amountTendered,
            grandTotal: summary.grandTotal,
            createdAt: formatNowTimestamp(),
            items: cart.map((item) => {
              const prod = managedProducts.find((p) => p.id === item.productId);
              return {
                productId: item.productId,
                productName: item.shortName || item.name,
                qty: item.qty,
                rate: item.rate,
                snapshotStockAtSale: prod?.stock ?? 0,
              };
            }),
          },
          invoiceNumber,
        );
        setHybridState(queued.nextState);
        const nextInvoices = [draftBill, ...recentBills];
        ksBillingRepository.saveInvoices(activeBusinessId, nextInvoices);
        setRecentBills(nextInvoices);
        showToast(
          `Saved offline invoice ${invoiceNumber} locally — queued for Main PC sync`,
        );
      } else {
        // Condition A (Main PC + Internet) or Condition B (LAN Only) — Atomic DB Transaction via Repository (invoice + stock + payment + counter in ONE Dexie tx)
        try {
          const nextCounter = invoiceSeq + 1;
          const txResult = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
            const effectiveFlags = cartStockDeductedOnKot
              ? { ...activeBusinessConfig.featureFlags, stockDeductionTrigger: 'kot_confirm' as const }
              : activeBusinessConfig.featureFlags;
            const res = confirmInvoiceWithStockAtomic({
              businessId: activeBusinessId,
              bill: draftBill,
              items: tx.getItems(),
              movements: tx.getMovements(),
              featureFlags: effectiveFlags,
              actorName,
              syncStatus: hybridState.condition === 'LAN_ONLY' ? 'Pending Sync' : 'Synced',
            });
            tx.saveItems(res.items);
            tx.saveMovements(res.movements);
            tx.saveInvoices([res.bill, ...tx.getInvoices()]);
            tx.saveInvoiceCounter?.(nextCounter);
            return res;
          });

          finalCompletedBill = txResult.bill;
          setManagedProducts(txResult.items);
          setStockMovements(txResult.movements);
          setRecentBills(ksBillingRepository.listInvoices(activeBusinessId));
          setInvoiceSeq(nextCounter);

          if (txResult.negativeStockWarnings.length > 0) {
            setNegativeStockBanner(txResult.negativeStockWarnings);
            showToast(
              `Bill saved with negative stock warning: ${txResult.negativeStockWarnings[0]}`,
            );
          } else if (activeBusinessConfig.featureFlags.stockDeductionTrigger === 'kot_confirm') {
            showToast(`Bill ${invoiceNumber} saved — stock deducts on KOT confirm`);
          }
        } catch (err) {
          if (err instanceof InsufficientStockError) {
            playWarningTone(Boolean(activeBusinessConfig.device.soundFeedback));
            showToast(err.message);
            return;
          }
          throw err;
        }

        if (hybridState.condition === 'LAN_ONLY') {
          setHybridState((prev) => ({
            ...prev,
            cloudSyncPendingCount: prev.cloudSyncPendingCount + 1,
            syncLog: [
              {
                id: `slog-lan-${Date.now()}`,
                timestamp: formatHybridTimestamp(),
                event: 'LAN Sale Saved (Cloud Queued)',
                detail: `Invoice ${invoiceNumber} saved on Main PC over local LAN. Cloud backup will run when internet returns.`,
                outcome: 'info',
              },
              ...prev.syncLog.slice(0, 29),
            ],
          }));
        }
      }

      // Post to Customer Ledger ONLY (never touches Vendor Ledger)
      if (effectiveCustomer.id !== CASH_BILL_CUSTOMER.id) {
        const today = formatTodayDate();
        const invoiceEntry: CustomerLedgerEntry = {
          id: `cl-inv-${Date.now()}`,
          customerId: effectiveCustomer.id,
          date: today,
          type: 'Sales Invoice',
          reference: invoiceNumber,
          debit: roundMoney(summary.grandTotal),
          credit: 0,
          paymentMode: paymentMethod,
          status: 'Confirmed',
          notes: `${cart.length} line item(s) billed via ${mode} mode`,
        };
        const paidAmt = roundMoney(Math.min(amountTendered, summary.grandTotal));
        const paymentEntry: CustomerLedgerEntry | null =
          paidAmt > 0
            ? {
                id: `cl-pay-${Date.now() + 1}`,
                customerId: effectiveCustomer.id,
                date: today,
                type: 'Payment Received',
                reference: `RCPT-${invoiceNumber.slice(-4)}`,
                debit: 0,
                credit: paidAmt,
                paymentMode: paymentMethod,
                status: 'Confirmed',
                notes: `Settled at checkout (${paymentMethod}) for ${invoiceNumber}`,
              }
            : null;
        setCustomerLedger((prev) =>
          paymentEntry ? [paymentEntry, invoiceEntry, ...prev] : [invoiceEntry, ...prev],
        );
      }

      if (convertingQuotation) {
        const nextQuotes = markQuotationConverted(
          quotations,
          convertingQuotation.id,
          finalCompletedBill.invoiceNumber,
        );
        handleUpdateQuotations(nextQuotes);
      }

      const stockAlreadyDeductedAtPay =
        cartStockDeductedOnKot ||
        activeBusinessConfig.featureFlags.stockDeductionTrigger !== 'kot_confirm';
      playPaymentSuccessChime(Boolean(activeBusinessConfig.device.soundFeedback));
      setCheckoutOpen(false);
      setMobileCartOpen(false);
      setPostPayState({
        bill: finalCompletedBill,
        stockAlreadyDeducted: stockAlreadyDeductedAtPay,
      });
      resetActiveBill();
    },
    [
      activeBusinessConfig.featureFlags,
      activeBusinessId,
      actorName,
      billDiscount,
      billNote,
      cart,
      convertingQuotation,
      currentHybridDevice,
      handleUpdateQuotations,
      hybridState,
      invoiceNumber,
      managedProducts,
      mode,
      planBanner.canCreateNewBills,
      quotations,
      recentBills,
      resetActiveBill,
      selectedCustomer,
      showToast,
      summary,
      taxEnabled,
    ],
  );

  // Atomic Bill Cancel / Return -> reverses direct & recipe ingredient movements via repository
  const handleCancelOrReturnBill = useCallback(
    (bill: CompletedBill, cancelMode: 'Cancelled' | 'Returned', reason: string) => {
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const cancelled = cancelOrReturnInvoiceAtomic({
            businessId: activeBusinessId,
            invoiceId: bill.id || bill.invoiceNumber,
            mode: cancelMode,
            reason,
            items: tx.getItems(),
            movements: tx.getMovements(),
            invoices: tx.getInvoices(),
            actorName,
          });
          tx.saveItems(cancelled.items);
          tx.saveMovements(cancelled.movements);
          tx.saveInvoices(cancelled.invoices);
          return cancelled;
        });

        setManagedProducts(res.items);
        setStockMovements(res.movements);
        setRecentBills(res.invoices);
        showToast(
          `${cancelMode} ${bill.invoiceNumber} — reversed ${res.reversalMovements.length} stock movement(s)`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to cancel invoice');
      }
    },
    [activeBusinessId, actorName, showToast],
  );

  // Atomic Cancel + Reissue (Admin only; reason required; never reuses cancelled invoice number; logs before/after audit)
  const handleConfirmReissueBill = useCallback(
    (payload: {
      originalBill: CompletedBill;
      reason: string;
      nextItems: CartItem[];
      nextPaymentMethod: PaymentMethod;
      nextAmountTendered: number;
      nextNote: string;
    }) => {
      if (!authSession || !activeStore) return;
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const out = cancelAndReissueInvoiceAtomic({
            session: authSession,
            businessId: activeBusinessId,
            storeId: activeStore.id,
            originalBillId: payload.originalBill.id || payload.originalBill.invoiceNumber,
            reason: payload.reason,
            nextItems: payload.nextItems,
            nextPaymentMethod: payload.nextPaymentMethod,
            nextAmountTendered: payload.nextAmountTendered,
            nextNote: payload.nextNote,
            items: tx.getItems(),
            movements: tx.getMovements(),
            invoices: tx.getInvoices(),
            currentInvoiceCounter: tx.getInvoiceCounter?.() ?? invoiceSeq,
            featureFlags: effectiveFeatureFlags,
            customerLedger,
            syncStatus: hybridState.condition === 'LAN_ONLY' ? 'Pending Sync' : 'Synced',
          });
          tx.saveItems(out.items);
          tx.saveMovements(out.movements);
          tx.saveInvoices(out.invoices);
          tx.saveInvoiceCounter?.(out.nextInvoiceCounter);
          return out;
        });

        setManagedProducts(res.items);
        setStockMovements(res.movements);
        setRecentBills(res.invoices);
        setInvoiceSeq(res.nextInvoiceCounter);
        setCustomerLedger(res.customerLedger);
        updatePlatformState(appendBillAuditLog(platformState, res.auditEntry));
        setReissueTargetBill(null);
        setBillsDrawerOpen(false);
        setActiveReceipt(res.reissuedBill);
        showToast(
          `Cancelled ${res.cancelledBill.invoiceNumber} & reissued as ${res.reissuedBill.invoiceNumber}`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to cancel and reissue bill');
      }
    },
    [
      activeBusinessId,
      activeStore,
      authSession,
      customerLedger,
      effectiveFeatureFlags,
      hybridState.condition,
      invoiceSeq,
      platformState,
      showToast,
      updatePlatformState,
    ],
  );

  // =========================================================================
  // HYBRID ARCHITECTURE & SYNC HANDLERS (All 3 Conditions + 9 Failure Tests)
  // =========================================================================
  const handleSetHybridCondition = useCallback(
    (nextCondition: HybridOperatingCondition, reason?: string) => {
      setHybridState((prev) => setHybridCondition(prev, nextCondition, reason));
      const label =
        nextCondition === 'MAIN_PC_ONLINE'
          ? 'Condition A: Main PC + Internet Online'
          : nextCondition === 'LAN_ONLY'
            ? 'Condition B: Internet Unavailable (LAN Active)'
            : 'Condition C: Independent Offline Billing';
      showToast(label);
    },
    [showToast],
  );

  const handleRunHybridSync = useCallback(() => {
    const pendingOfflineInvSet = new Set(
      hybridState.pendingQueue
        .filter((q) => q.status === 'Pending Sync')
        .map((q) => q.offlineInvoiceNumber.toUpperCase()),
    );
    const existingInvoices = recentBills
      .map((b) => b.invoiceNumber)
      .filter((num) => !pendingOfflineInvSet.has(num.toUpperCase()));
    const result = reconcileOfflineQueue({
      hybridState,
      products: managedProducts,
      movements: stockMovements,
      existingInvoiceNumbers: existingInvoices,
    });

    setHybridState(result.nextHybridState);
    if (result.blockedReason) {
      showToast(result.blockedReason);
      return;
    }

    ksBillingRepository.saveItems(activeBusinessId, result.nextProducts);
    ksBillingRepository.saveMovements(activeBusinessId, result.nextMovements);
    setManagedProducts(result.nextProducts);
    setStockMovements(result.nextMovements);

    if (result.newConflicts.length > 0) {
      showToast(
        `Sync finished with ${result.newConflicts.length} conflict(s) — Admin review required`,
      );
    } else if (result.skippedDuplicates > 0 && result.processedCount === 0) {
      showToast(`Idempotent guard: skipped ${result.skippedDuplicates} duplicate transaction(s)`);
    } else {
      showToast(
        `Synchronized ${result.processedCount} transaction(s) cleanly${
          result.skippedDuplicates > 0 ? ` (${result.skippedDuplicates} duplicate skipped)` : ''
        }`,
      );
    }
  }, [activeBusinessId, hybridState, managedProducts, recentBills, showToast, stockMovements]);

  const handleToggleDeviceAuth = useCallback(
    (deviceId: string) => {
      setHybridState((prev) => {
        const nextDevices = prev.devices.map((d) =>
          d.deviceId === deviceId
            ? {
                ...d,
                authStatus: (d.authStatus === 'Authorized' ? 'Revoked' : 'Authorized') as
                  | 'Authorized'
                  | 'Revoked',
              }
            : d,
        );
        const target = nextDevices.find((d) => d.deviceId === deviceId);
        return {
          ...prev,
          devices: nextDevices,
          syncLog: [
            {
              id: `slog-auth-${Date.now()}`,
              timestamp: formatHybridTimestamp(),
              event: `Device ${target?.authStatus ?? 'Updated'}`,
              detail: `${target?.deviceName ?? deviceId} authorization set to ${target?.authStatus ?? 'Updated'}.`,
              outcome: target?.authStatus === 'Revoked' ? 'warning' : 'success',
            },
            ...prev.syncLog.slice(0, 29),
          ],
        };
      });
      showToast('Updated device authorization status');
    },
    [showToast],
  );

  const handleResolveConflict = useCallback(
    (conflictId: string, resolution: SyncConflictRecord['status'], note: string) => {
      setHybridState((prev) => {
        const nextConflicts = prev.conflicts.map((c) =>
          c.id === conflictId ? { ...c, status: resolution, resolutionNote: note } : c,
        );
        const remaining = nextConflicts.filter((c) => c.status === 'Needs Review').length;
        return {
          ...prev,
          conflicts: nextConflicts,
          syncLog: [
            {
              id: `slog-res-${Date.now()}`,
              timestamp: formatHybridTimestamp(),
              event: `Conflict ${resolution}`,
              detail: `${note} (${remaining} unresolved remaining).`,
              outcome: 'success',
            },
            ...prev.syncLog.slice(0, 29),
          ],
        };
      });
      showToast(`Conflict marked "${resolution}"`);
    },
    [showToast],
  );

  const handleResetHybridDemo = useCallback(() => {
    setHybridState(createInitialHybridState());
    showToast('Reset Hybrid Network & Sync prototype state');
  }, [showToast]);

  const handleRunFailureScenario = useCallback(
    (scenarioId: FailureScenarioId) => {
      const pendingOfflineInvSet = new Set(
        hybridState.pendingQueue
          .filter((q) => q.status === 'Pending Sync')
          .map((q) => q.offlineInvoiceNumber.toUpperCase()),
      );
      const existingInvoices = recentBills
        .map((b) => b.invoiceNumber)
        .filter((num) => !pendingOfflineInvSet.has(num.toUpperCase()));
      const nowLabel = formatNowTimestamp();

      const findProd = (pluOrId: string, fallbackIdx = 0) =>
        managedProducts.find((p) => p.id === pluOrId || p.plu === pluOrId) ??
        managedProducts[fallbackIdx] ??
        managedProducts[0];

      const pRam = findProd('136', 0);
      const pMouse = findProd('112', 1);
      const pCctv = findProd('102', 2);
      const pHpLaptop = findProd('107', 0);

      if (scenarioId === 'internet_failure') {
        const next = setHybridCondition(
          hybridState,
          'LAN_ONLY',
          'Scenario 1 (Internet Failure): WAN disconnected. Main PC continues serving local LAN counters; cloud sync queued.',
        );
        setHybridState({
          ...next,
          cloudSyncPendingCount: next.cloudSyncPendingCount + 1,
        });
        showToast('Scenario 1: Internet offline — LAN billing continues seamlessly');
        return;
      }

      if (scenarioId === 'main_pc_failure') {
        const next = setHybridCondition(
          hybridState,
          'OFFLINE_INDEPENDENT',
          'Scenario 2 (Main PC Failure): Main Counter PC unreachable. Authorized devices switched to independent offline billing.',
        );
        setHybridState(next);
        showToast('Scenario 2: Main PC offline — independent offline billing active');
        return;
      }

      if (scenarioId === 'router_wifi_failure') {
        let next = setHybridCondition(
          hybridState,
          'OFFLINE_INDEPENDENT',
          'Scenario 3 (Router / Wi-Fi Failure): Shop LAN router dropped. Floor Sales Tablet continues billing on local storage.',
        );
        const tabDev = next.devices.find((d) => d.deviceId === 'KS-TAB-03') ?? next.devices[2];
        const totalAmt = pMouse.price * 2;
        const queued = enqueueOfflineTransaction(next, {
          deviceId: tabDev.deviceId,
          deviceCode: tabDev.deviceCode,
          deviceName: tabDev.deviceName,
          type: 'Offline Invoice',
          customer: CASH_BILL_CUSTOMER,
          paymentMethod: 'Cash',
          amountTendered: totalAmt,
          grandTotal: totalAmt,
          createdAt: nowLabel,
          items: [
            {
              productId: pMouse.id,
              productName: pMouse.shortName,
              qty: 2,
              rate: pMouse.price,
              snapshotStockAtSale: pMouse.stock,
            },
          ],
        });
        next = queued.nextState;
        setHybridState(next);
        showToast(`Scenario 3: Wi-Fi lost — Tablet queued ${queued.transaction.offlineInvoiceNumber}`);
        return;
      }

      if (scenarioId === 'power_failure') {
        let next = setHybridCondition(
          hybridState,
          'OFFLINE_INDEPENDENT',
          'Scenario 4 (Power Failure): Mains power lost; Main PC shut down. Battery mobile terminal continues billing safely.',
        );
        const mobDev = next.devices.find((d) => d.deviceId === 'KS-MOB-04') ?? next.devices[3];
        const queued = enqueueOfflineTransaction(next, {
          deviceId: mobDev.deviceId,
          deviceCode: mobDev.deviceCode,
          deviceName: mobDev.deviceName,
          type: 'Offline Invoice',
          customer: CASH_BILL_CUSTOMER,
          paymentMethod: 'UPI',
          amountTendered: pRam.price,
          grandTotal: pRam.price,
          createdAt: nowLabel,
          items: [
            {
              productId: pRam.id,
              productName: pRam.shortName,
              qty: 1,
              rate: pRam.price,
              snapshotStockAtSale: pRam.stock,
            },
          ],
        });
        next = queued.nextState;
        setHybridState(next);
        showToast(`Scenario 4: Power out — Mobile saved ${queued.transaction.offlineInvoiceNumber}`);
        return;
      }

      if (scenarioId === 'multi_device_offline') {
        let next = setHybridCondition(
          hybridState,
          'OFFLINE_INDEPENDENT',
          'Scenario 5 (Multiple Devices Offline): Counter 2, Tablet 3, and Mobile 4 each bill independently with unique device prefixes.',
        );
        const targets = [
          { devId: 'KS-CTR-PC-02', prod: pRam, qty: 1, cust: INITIAL_CUSTOMERS[0] ?? CASH_BILL_CUSTOMER },
          { devId: 'KS-TAB-03', prod: pMouse, qty: 2, cust: CASH_BILL_CUSTOMER },
          { devId: 'KS-MOB-04', prod: pCctv, qty: 1, cust: INITIAL_CUSTOMERS[1] ?? CASH_BILL_CUSTOMER },
        ];
        for (const t of targets) {
          const dev = next.devices.find((d) => d.deviceId === t.devId);
          if (!dev) continue;
          const totalAmt = t.prod.price * t.qty;
          next = enqueueOfflineTransaction(next, {
            deviceId: dev.deviceId,
            deviceCode: dev.deviceCode,
            deviceName: dev.deviceName,
            type: 'Offline Invoice',
            customer: t.cust,
            paymentMethod: 'Cash',
            amountTendered: totalAmt,
            grandTotal: totalAmt,
            createdAt: nowLabel,
            items: [
              {
                productId: t.prod.id,
                productName: t.prod.shortName,
                qty: t.qty,
                rate: t.prod.price,
                snapshotStockAtSale: t.prod.stock,
              },
            ],
          }).nextState;
        }
        setHybridState(next);
        showToast('Scenario 5: 3 devices queued unique collision-free offline invoices');
        return;
      }

      if (scenarioId === 'duplicate_sync') {
        let working = setHybridCondition(
          hybridState,
          'MAIN_PC_ONLINE',
          'Scenario 6 (Duplicate Synchronization): Testing idempotent guard against replayed transaction upload.',
        );
        const dev = working.devices.find((d) => d.deviceId === 'KS-CTR-PC-02') ?? working.devices[1];
        const replayTxnId = `TXN-IDEMP-${Date.now().toString(36).toUpperCase()}`;
        const firstQueued = enqueueOfflineTransaction(
          working,
          {
            deviceId: dev.deviceId,
            deviceCode: dev.deviceCode,
            deviceName: dev.deviceName,
            type: 'Offline Invoice',
            customer: INITIAL_CUSTOMERS[0] ?? CASH_BILL_CUSTOMER,
            paymentMethod: 'UPI',
            amountTendered: pMouse.price,
            grandTotal: pMouse.price,
            createdAt: nowLabel,
            items: [
              {
                productId: pMouse.id,
                productName: pMouse.shortName,
                qty: 1,
                rate: pMouse.price,
                snapshotStockAtSale: pMouse.stock,
              },
            ],
          },
          undefined,
          replayTxnId,
        );
        const pass1 = reconcileOfflineQueue({
          hybridState: firstQueued.nextState,
          products: managedProducts,
          movements: stockMovements,
          existingInvoiceNumbers: existingInvoices,
        });
        const replayQueued = enqueueOfflineTransaction(
          pass1.nextHybridState,
          {
            deviceId: dev.deviceId,
            deviceCode: dev.deviceCode,
            deviceName: dev.deviceName,
            type: 'Offline Invoice',
            customer: INITIAL_CUSTOMERS[0] ?? CASH_BILL_CUSTOMER,
            paymentMethod: 'UPI',
            amountTendered: pMouse.price,
            grandTotal: pMouse.price,
            createdAt: nowLabel,
            items: [
              {
                productId: pMouse.id,
                productName: pMouse.shortName,
                qty: 1,
                rate: pMouse.price,
                snapshotStockAtSale: pMouse.stock,
              },
            ],
          },
          firstQueued.transaction.offlineInvoiceNumber,
          replayTxnId,
        );
        const pass2 = reconcileOfflineQueue({
          hybridState: replayQueued.nextState,
          products: pass1.nextProducts,
          movements: pass1.nextMovements,
          existingInvoiceNumbers: existingInvoices,
        });
        setManagedProducts(pass2.nextProducts);
        setStockMovements(pass2.nextMovements);
        setHybridState(pass2.nextHybridState);
        showToast('Scenario 6: Replayed transaction skipped cleanly (zero duplicate stock deduction)');
        return;
      }

      if (scenarioId === 'last_stock_simultaneous') {
        const targetStock = Math.max(1, pHpLaptop.stock);
        const eachQty = Math.max(2, Math.ceil((targetStock + 1) / 2));
        const totalAmt = pHpLaptop.price * eachQty;
        let working = setHybridCondition(
          hybridState,
          'OFFLINE_INDEPENDENT',
          `Scenario 7 (Simultaneous Last Stock): Two offline terminals sell ${eachQty} + ${eachQty} of ${pHpLaptop.shortName} against snapshot stock ${targetStock}.`,
        );
        const devA = working.devices.find((d) => d.deviceId === 'KS-CTR-PC-02') ?? working.devices[1];
        const devB = working.devices.find((d) => d.deviceId === 'KS-MOB-04') ?? working.devices[3];
        working = enqueueOfflineTransaction(working, {
          deviceId: devA.deviceId,
          deviceCode: devA.deviceCode,
          deviceName: devA.deviceName,
          type: 'Offline Invoice',
          customer: INITIAL_CUSTOMERS[0] ?? CASH_BILL_CUSTOMER,
          paymentMethod: 'Card',
          amountTendered: totalAmt,
          grandTotal: totalAmt,
          createdAt: nowLabel,
          items: [
            {
              productId: pHpLaptop.id,
              productName: pHpLaptop.shortName,
              qty: eachQty,
              rate: pHpLaptop.price,
              snapshotStockAtSale: targetStock,
            },
          ],
        }).nextState;
        working = enqueueOfflineTransaction(working, {
          deviceId: devB.deviceId,
          deviceCode: devB.deviceCode,
          deviceName: devB.deviceName,
          type: 'Offline Invoice',
          customer: INITIAL_CUSTOMERS[1] ?? CASH_BILL_CUSTOMER,
          paymentMethod: 'UPI',
          amountTendered: totalAmt,
          grandTotal: totalAmt,
          createdAt: nowLabel,
          items: [
            {
              productId: pHpLaptop.id,
              productName: pHpLaptop.shortName,
              qty: eachQty,
              rate: pHpLaptop.price,
              snapshotStockAtSale: targetStock,
            },
          ],
        }).nextState;
        working = setHybridCondition(
          working,
          'MAIN_PC_ONLINE',
          'Main PC restored — reconciling simultaneous offline last-stock sales.',
        );
        const reconciled = reconcileOfflineQueue({
          hybridState: working,
          products: managedProducts,
          movements: stockMovements,
          existingInvoiceNumbers: existingInvoices,
        });
        setManagedProducts(reconciled.nextProducts);
        setStockMovements(reconciled.nextMovements);
        setHybridState(reconciled.nextHybridState);
        showToast('Scenario 7: Both sales preserved & LAST_STOCK_OVERSOLD flagged for Admin review');
        return;
      }

      if (scenarioId === 'main_server_recovery') {
        const restored = setHybridCondition(
          hybridState,
          'MAIN_PC_ONLINE',
          'Scenario 8 (Main Server Recovery): Main PC online again — running idempotent queue reconciliation.',
        );
        const reconciled = reconcileOfflineQueue({
          hybridState: restored,
          products: managedProducts,
          movements: stockMovements,
          existingInvoiceNumbers: existingInvoices,
        });
        setManagedProducts(reconciled.nextProducts);
        setStockMovements(reconciled.nextMovements);
        setHybridState(reconciled.nextHybridState);
        showToast(
          `Scenario 8: Main PC recovered — synced ${reconciled.processedCount} queued transaction(s)`,
        );
        return;
      }

      if (scenarioId === 'conflicting_offline_txns') {
        let working: HybridState = {
          ...hybridState,
          devices: hybridState.devices.map((d) =>
            d.deviceId === 'KS-MOB-04' ? { ...d, authStatus: 'Revoked' } : d,
          ),
        };
        const mobDev = working.devices.find((d) => d.deviceId === 'KS-MOB-04') ?? working.devices[3];
        const tabDev = working.devices.find((d) => d.deviceId === 'KS-TAB-03') ?? working.devices[2];

        working = enqueueOfflineTransaction(working, {
          deviceId: mobDev.deviceId,
          deviceCode: mobDev.deviceCode,
          deviceName: mobDev.deviceName,
          type: 'Offline Invoice',
          customer: CASH_BILL_CUSTOMER,
          paymentMethod: 'Cash',
          amountTendered: pRam.price,
          grandTotal: pRam.price,
          createdAt: nowLabel,
          items: [
            {
              productId: pRam.id,
              productName: pRam.shortName,
              qty: 1,
              rate: pRam.price,
              snapshotStockAtSale: pRam.stock,
            },
          ],
        }).nextState;

        working = enqueueOfflineTransaction(
          working,
          {
            deviceId: tabDev.deviceId,
            deviceCode: tabDev.deviceCode,
            deviceName: tabDev.deviceName,
            type: 'Offline Invoice',
            customer: CASH_BILL_CUSTOMER,
            paymentMethod: 'UPI',
            amountTendered: pMouse.price,
            grandTotal: pMouse.price,
            createdAt: nowLabel,
            items: [
              {
                productId: pMouse.id,
                productName: pMouse.shortName,
                qty: 1,
                rate: pMouse.price,
                snapshotStockAtSale: pMouse.stock,
              },
            ],
          },
          'KS-2026-0001',
        ).nextState;

        working = setHybridCondition(
          working,
          'MAIN_PC_ONLINE',
          'Scenario 9 (Conflicting Offline Transactions): Reconciling revoked-device & invoice-collision entries without overwriting history.',
        );
        const reconciled = reconcileOfflineQueue({
          hybridState: working,
          products: managedProducts,
          movements: stockMovements,
          existingInvoiceNumbers: existingInvoices,
        });
        setManagedProducts(reconciled.nextProducts);
        setStockMovements(reconciled.nextMovements);
        setHybridState(reconciled.nextHybridState);
        showToast(
          'Scenario 9: Revoked device & invoice collision flagged (CONFLICT NEEDS REVIEW)',
        );
      }
    },
    [hybridState, managedProducts, recentBills, showToast, stockMovements],
  );

  // =========================================================================
  // VOICE BILLING SHARED-CART CALLBACKS (Never auto-finalizes payment/invoice)
  // =========================================================================
  const handleVoiceAddItems = useCallback(
    (entries: { product: Product; qty: number }[]) => {
      if (entries.length === 0) return;
      setCart((prev) => {
        let next = prev;
        for (const entry of entries) {
          next = addProductToCart(next, entry.product, entry.qty);
        }
        return next;
      });
      const totalQtyAdded = entries.reduce((sum, e) => sum + e.qty, 0);
      showToast(
        `Voice added ${entries.length} item(s) (${totalQtyAdded} qty) to shared cart`,
      );
    },
    [showToast],
  );

  const handleVoiceRemoveLastItem = useCallback(() => {
    if (cart.length === 0) return;
    const last = cart[cart.length - 1];
    handleRemoveItem(last.productId, last.rate);
  }, [cart, handleRemoveItem]);

  const handleVoiceSelectCustomer = useCallback(
    (customer: Customer) => {
      setSelectedCustomer(customer);
      showToast(`Customer set via Voice: ${customer.name}`);
    },
    [showToast],
  );

  const handleVoiceOpenPayment = useCallback(() => {
    if (!planBanner.canCreateNewBills) {
      showToast('Licence expired or suspended — renew to save new bills.');
      return;
    }
    if (cart.length === 0) {
      showToast('Add items to the cart before opening payment');
      return;
    }
    setVoiceModalOpen(false);
    setCheckoutOpen(true);
  }, [cart.length, planBanner.canCreateNewBills, showToast]);

  // =========================================================================
  // MODULE 1 HANDLERS: Products, CSV Import, Stock Movements, OCR Purchase
  // =========================================================================
  const handleSaveProduct = useCallback(
    (product: ManagedProduct, isEdit: boolean) => {
      const normalizedProduct: ManagedProduct = {
        ...product,
        id: product.id || generateUuid(),
        businessId: activeBusinessId,
        unitConfig: normalizeItemUnitConfig(product.unit, product.unitConfig),
      };

      const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
        const currentItems = tx.getItems();
        const nextItems = isEdit
          ? currentItems.map((p) => (p.id === normalizedProduct.id ? normalizedProduct : p))
          : [normalizedProduct, ...currentItems];
        tx.saveItems(nextItems);

        let nextMovements = tx.getMovements();
        if (!isEdit && normalizedProduct.trackStock && normalizedProduct.stock > 0) {
          const stockUnit = normalizedProduct.unitConfig?.stockUnit || normalizedProduct.unit;
          const unitCostPaise = rupeesToPaise(normalizedProduct.purchasePrice);
          const openingMove: StockMovement = {
            id: generateUuid(),
            businessId: activeBusinessId,
            reference: `OPEN-${normalizedProduct.plu}`,
            productId: normalizedProduct.id,
            productName: normalizedProduct.shortName || normalizedProduct.name,
            type: 'Opening Stock',
            previousQty: 0,
            changedQty: normalizedProduct.stock,
            newQty: normalizedProduct.stock,
            unit: stockUnit,
            employee: actorName,
            timestamp: formatNowTimestamp(),
            notes: 'Opening stock recorded on item creation',
            unitCostPaise,
            totalCostPaise: Math.round(unitCostPaise * normalizedProduct.stock),
            syncStatus: 'Synced',
          };
          nextMovements = [openingMove, ...nextMovements];
          tx.saveMovements(nextMovements);
        }

        return { items: nextItems, movements: nextMovements };
      });

      setManagedProducts(res.items);
      setStockMovements(res.movements);

      if (activeStore?.enabledAddons.includes('kot_scheduler') && normalizedProduct.isMenuItem !== undefined) {
        const syncedKot = upsertKotDishFromProduct(kotBucket, normalizedProduct);
        if (syncedKot.ok && syncedKot.bucket !== kotBucket) {
          handleUpdateKotBucket(syncedKot.bucket);
        }
      }

      showToast(
        isEdit
          ? `Updated item: ${normalizedProduct.name}`
          : normalizedProduct.sellable
            ? `Saved "${normalizedProduct.name}" — ready in Billing`
            : `Saved raw material "${normalizedProduct.name}" (Stock Only)`,
      );
    },
    [activeBusinessId, activeStore, actorName, handleUpdateKotBucket, kotBucket, showToast],
  );

  const handleUpdateBusinessCategories = useCallback(
    (nextCategories: Category[], reassignedProducts?: ManagedProduct[]) => {
      setBusinessCategories(nextCategories);
      saveBusinessCategories(activeBusinessId, nextCategories);
      if (reassignedProducts) {
        ksBillingRepository.saveItems(activeBusinessId, reassignedProducts);
        setManagedProducts(reassignedProducts);
      }
      showToast('Business categories updated');
    },
    [activeBusinessId, showToast],
  );

  const handleSyncCatalogProductsFromKot = useCallback(
    (nextProducts: ManagedProduct[]) => {
      ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
        tx.saveItems(nextProducts);
        return nextProducts;
      });
      setManagedProducts(nextProducts);
    },
    [activeBusinessId],
  );

  const handleBulkMarkMenuProducts = useCallback(
    (
      updates: {
        productId: string;
        isMenuItem: boolean;
        category?: string;
        cookTimeSec?: number;
      }[],
    ) => {
      if (updates.length === 0) return;
      const updateMap = new Map(updates.map((u) => [u.productId, u]));
      const nextProducts = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
        const items = tx.getItems().map((item) => {
          const patch = updateMap.get(item.id);
          if (!patch) return item;
          return {
            ...item,
            isMenuItem: patch.isMenuItem,
            kotCategory: patch.isMenuItem ? patch.category || 'Main' : undefined,
            kotCookTimeSec: patch.isMenuItem
              ? Math.max(5, Number(patch.cookTimeSec) || 120)
              : undefined,
            notKotMenuItem: !patch.isMenuItem,
          };
        });
        tx.saveItems(items);
        return items;
      });
      setManagedProducts(nextProducts);

      let workingBucket = kotBucket;
      for (const patch of updates) {
        const prod = nextProducts.find((p) => p.id === patch.productId);
        if (!prod) continue;
        const sync = upsertKotDishFromProduct(workingBucket, prod);
        if (sync.ok) workingBucket = sync.bucket;
      }
      if (workingBucket !== kotBucket) {
        handleUpdateKotBucket(workingBucket);
      }
      showToast(`Updated ${updates.length} item(s) for KOT onboarding`);
    },
    [activeBusinessId, handleUpdateKotBucket, kotBucket, showToast],
  );

  const handleImportProducts = useCallback(
    (imported: ManagedProduct[]) => {
      if (imported.length === 0) return;
      const stamped = imported.map((p) => ({
        ...p,
        id: p.id || generateUuid(),
        businessId: activeBusinessId,
        unitConfig: normalizeItemUnitConfig(p.unit, p.unitConfig),
      }));
      const now = formatNowTimestamp();

      const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
        const nextItems = [...stamped, ...tx.getItems()];
        tx.saveItems(nextItems);
        const openingMoves: StockMovement[] = stamped
          .filter((p) => p.trackStock && p.stock > 0)
          .map((p) => {
            const unitCostPaise = rupeesToPaise(p.purchasePrice);
            return {
              id: generateUuid(),
              businessId: activeBusinessId,
              reference: `CSV-${p.plu}`,
              productId: p.id,
              productName: p.shortName || p.name,
              type: 'Opening Stock',
              previousQty: 0,
              changedQty: p.stock,
              newQty: p.stock,
              unit: p.unitConfig?.stockUnit || p.unit,
              employee: actorName,
              timestamp: now,
              notes: 'Imported via Excel / CSV bulk upload',
              unitCostPaise,
              totalCostPaise: Math.round(unitCostPaise * p.stock),
              syncStatus: 'Synced',
            };
          });
        const nextMovements =
          openingMoves.length > 0 ? [...openingMoves, ...tx.getMovements()] : tx.getMovements();
        if (openingMoves.length > 0) tx.saveMovements(nextMovements);
        return { items: nextItems, movements: nextMovements };
      });

      setManagedProducts(res.items);
      setStockMovements(res.movements);
      showToast(`Imported ${stamped.length} item(s) — live in Billing`);
    },
    [activeBusinessId, actorName, showToast],
  );

  const handleToggleProductStatus = useCallback(
    (productId: string) => {
      const next = managedProducts.map((p) =>
        p.id === productId
          ? {
              ...p,
              status: (p.status === 'active' ? 'inactive' : 'active') as 'active' | 'inactive',
              updatedAt: new Date().toISOString(),
            }
          : p,
      );
      ksBillingRepository.saveItems(activeBusinessId, next);
      setManagedProducts(next);
      showToast('Updated item active status');
    },
    [activeBusinessId, managedProducts, showToast],
  );

  const handleBulkUpdateSellable = useCallback(
    (payload: {
      itemIds: string[];
      sellable: boolean;
      fixedPrice?: number;
      marginType?: MarginType;
      marginValue?: number;
      categoryId?: string;
    }) => {
      const next = ksBillingRepository.bulkUpdateSellable(activeBusinessId, payload.itemIds, {
        sellable: payload.sellable,
        price: payload.fixedPrice,
        marginType: payload.marginType,
        marginValue: payload.marginValue,
        categoryId: payload.categoryId,
      });
      setManagedProducts(next);
      showToast(
        payload.sellable
          ? `Made ${payload.itemIds.length} item(s) sellable in Billing`
          : `Hidden ${payload.itemIds.length} item(s) from Billing (stock retained)`,
      );
    },
    [activeBusinessId, showToast],
  );

  const handleRecordStockMovement = useCallback(
    (params: {
      productId: string;
      type: StockMovementType;
      deltaQty: number;
      reference: string;
      notes: string;
      reason?: string;
      reversedMovementId?: string;
    }) => {
      const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
        const applied = applyStockMovement(tx.getItems(), tx.getMovements(), {
          ...params,
          businessId: activeBusinessId,
          employee: actorName,
          allowNegativeStock: activeBusinessConfig.featureFlags.allowNegativeStock,
        });
        if (applied.movement) {
          tx.saveItems(applied.products);
          tx.saveMovements(applied.movements);
        }
        return applied;
      });

      if (res.movement) {
        setManagedProducts(res.products);
        setStockMovements(res.movements);
        if (res.movement.newQty < 0) {
          setNegativeStockBanner([
            `${res.movement.productName} went negative (${res.movement.newQty} ${res.movement.unit})`,
          ]);
        }
        showToast(
          `${params.type}: ${res.movement.productName} (${res.movement.previousQty} -> ${res.movement.newQty})`,
        );
      }
    },
    [
      activeBusinessConfig.featureFlags.allowNegativeStock,
      activeBusinessId,
      actorName,
      showToast,
    ],
  );

  const handlePostPhysicalStockCount = useCallback(
    (payload: { countedQuantities: Record<string, number>; notes: string }) => {
      const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
        const built = buildPhysicalStockCount({
          businessId: activeBusinessId,
          countedBy: actorName,
          notes: payload.notes,
          countedQuantities: payload.countedQuantities,
          items: tx.getItems(),
          movements: tx.getMovements(),
        });
        tx.saveItems(built.items);
        tx.saveMovements(built.movements);
        tx.savePhysicalCounts([built.record, ...tx.getPhysicalCounts()]);
        return built;
      });

      setManagedProducts(res.items);
      setStockMovements(res.movements);
      setPhysicalCounts(ksBillingRepository.listPhysicalCounts(activeBusinessId));
      showToast(
        `Physical count ${res.record.reference} saved (${res.adjustedCount} variance adjustment(s))`,
      );
    },
    [activeBusinessId, actorName, showToast],
  );

  const handleQuickAddVendor = useCallback(
    (input: { name: string; phone: string; gstin: string; address: string }): VendorRecord => {
      const now = formatNowTimestamp();
      const newVendor: VendorRecord = {
        id: generateUuid(),
        businessId: activeBusinessId,
        role: 'vendor',
        name: input.name.trim(),
        phone: input.phone.trim(),
        gstin: input.gstin.trim().toUpperCase(),
        address: input.address.trim(),
        openingBalance: 0,
        vendorType: input.gstin.trim() ? 'GST' : 'Non-GST',
        creditPeriodDays: 15,
        status: 'active',
        createdAt: now,
        createdBy: actorName,
        updatedAt: now,
        updatedBy: actorName,
      };
      setVendorRecords((prev) => {
        const next = [newVendor, ...prev];
        ksBillingRepository.saveVendors(activeBusinessId, next);
        return next;
      });
      setAuditLogs((prev) => [
        {
          id: generateUuid(),
          entityType: 'vendor',
          entityId: newVendor.id,
          action: 'Created',
          actor: actorName,
          actorRole: activePermissions.label,
          timestamp: now,
          summary: `Quick-added vendor "${newVendor.name}" during Purchase Bill Entry.`,
        },
        ...prev,
      ]);
      showToast(`Added vendor "${newVendor.name}"`);
      return newVendor;
    },
    [activeBusinessId, activePermissions.label, actorName, showToast],
  );

  // Save Draft Purchase Bill (no stock or vendor ledger change until Confirmed)
  const handleSavePurchaseDraft = useCallback(
    (input: PurchaseBillDraftInput) => {
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const saved = savePurchaseBillDraftAtomic({
            input: { ...input, businessId: activeBusinessId },
            bills: tx.getPurchaseBills(),
            actorName,
          });
          tx.savePurchaseBills(saved.bills);
          return saved;
        });
        setPurchaseBills(res.bills);
        showToast(
          `Saved Purchase Draft ${res.bill.billNumber || '(unnumbered)'} — stock unchanged until confirmed`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not save purchase draft.');
      }
    },
    [activeBusinessId, actorName, showToast],
  );

  // Confirm (or Edit Confirmed) Purchase Bill atomically -> Stock + Vendor Ledger + Pending Items
  const handleConfirmPurchaseBill = useCallback(
    (input: PurchaseBillDraftInput, editReason?: string) => {
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const existing = input.id
            ? tx.getPurchaseBills().find((b) => b.id === input.id)
            : undefined;
          const out =
            existing && existing.status === 'Confirmed'
              ? editConfirmedPurchaseBillAtomic({
                  billId: existing.id,
                  updatedInput: { ...input, businessId: activeBusinessId },
                  items: tx.getItems(),
                  movements: tx.getMovements(),
                  bills: tx.getPurchaseBills(),
                  vendorLedger: tx.getVendorLedger(),
                  actorName,
                  editReason,
                  allowNegativeStock: activeBusinessConfig.featureFlags.allowNegativeStock,
                })
              : confirmPurchaseBillAtomic({
                  input: { ...input, businessId: activeBusinessId },
                  items: tx.getItems(),
                  movements: tx.getMovements(),
                  bills: tx.getPurchaseBills(),
                  vendorLedger: tx.getVendorLedger(),
                  actorName,
                  allowNegativeStock: activeBusinessConfig.featureFlags.allowNegativeStock,
                });

          tx.saveItems(out.items);
          tx.saveMovements(out.movements);
          tx.savePurchaseBills(out.bills);
          tx.saveVendorLedger(out.vendorLedger);
          return out;
        });

        setManagedProducts(res.items);
        setStockMovements(res.movements);
        setPurchaseBills(res.bills);
        setVendorLedger(res.vendorLedger);
        const pendingCount = res.bill.lines.filter(
          (l) => l.pendingSalePrice || l.pendingRack || l.pendingStockPutAway,
        ).length;
        showToast(
          `Confirmed bill ${res.bill.billNumber} (₹${res.bill.grandTotal.toFixed(2)}) — stock & vendor ledger updated${
            pendingCount > 0 ? ` · ${pendingCount} pending setup` : ''
          }`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not confirm purchase bill.');
      }
    },
    [
      activeBusinessConfig.featureFlags.allowNegativeStock,
      activeBusinessId,
      actorName,
      showToast,
    ],
  );

  // Side-by-Side Vendor Bill OCR Importer (PC & Tablet only; idempotent + isolated)
  const handleImportVendorBill = useCallback(
    (input: VendorBillImportInput) => {
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const out = saveVendorBillImportIdempotent({
            input: { ...input, businessId: activeBusinessId },
            items: tx.getItems(),
            movements: tx.getMovements(),
            bills: tx.getPurchaseBills(),
            vendorLedger: tx.getVendorLedger(),
            actorName,
            allowNegativeStock: activeBusinessConfig.featureFlags.allowNegativeStock,
          });
          if (!out.ok || out.duplicateBlocked) {
            return out;
          }
          tx.saveItems(out.items);
          tx.saveMovements(out.movements);
          tx.savePurchaseBills(out.bills);
          tx.saveVendorLedger(out.vendorLedger);
          return out;
        });

        if (!res.ok) {
          showToast(res.error || 'Duplicate or invalid vendor bill.');
          return {
            ok: false,
            error: res.error,
            duplicateBlocked: res.duplicateBlocked,
          };
        }
        if (res.duplicateBlocked) {
          showToast('Bill already imported — stock was not double-added.');
          return { ok: true, duplicateBlocked: true };
        }

        setManagedProducts(res.items);
        setStockMovements(res.movements);
        setPurchaseBills(res.bills);
        setVendorLedger(res.vendorLedger);
        showToast(
          `Imported bill ${res.bill?.billNumber ?? ''} (₹${(res.bill?.grandTotal ?? 0).toFixed(2)}) — stock & ledger updated`,
        );
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to import vendor bill.';
        showToast(msg);
        return { ok: false, error: msg };
      }
    },
    [
      activeBusinessConfig.featureFlags.allowNegativeStock,
      activeBusinessId,
      actorName,
      showToast,
    ],
  );

  // Cancel Purchase Bill with mandatory reason -> reverses stock & vendor ledger atomically
  const handleCancelPurchaseBill = useCallback(
    (billId: string, reason: string) => {
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const out = cancelPurchaseBillAtomic({
            billId,
            reason,
            items: tx.getItems(),
            movements: tx.getMovements(),
            bills: tx.getPurchaseBills(),
            vendorLedger: tx.getVendorLedger(),
            actorName,
          });
          tx.saveItems(out.items);
          tx.saveMovements(out.movements);
          tx.savePurchaseBills(out.bills);
          tx.saveVendorLedger(out.vendorLedger);
          return out;
        });
        setManagedProducts(res.items);
        setStockMovements(res.movements);
        setPurchaseBills(res.bills);
        setVendorLedger(res.vendorLedger);
        showToast(`Cancelled bill ${res.bill.billNumber} — stock & vendor ledger reversed`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not cancel purchase bill.');
      }
    },
    [activeBusinessId, actorName, showToast],
  );

  // Pay Vendor (one or many bills, partial allowed) -> updates bill balances & Vendor Ledger atomically
  const handleSettleVendorBills = useCallback(
    (payload: {
      vendorId: string;
      allocations: VendorBillAllocation[];
      mode: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>;
      referenceNo: string;
      paidAt: string;
      notes: string;
    }) => {
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const out = settleVendorBillsAtomic({
            businessId: activeBusinessId,
            vendorId: payload.vendorId,
            allocations: payload.allocations,
            mode: payload.mode,
            referenceNo: payload.referenceNo,
            paidAt: payload.paidAt,
            notes: payload.notes,
            bills: tx.getPurchaseBills(),
            vendorLedger: tx.getVendorLedger(),
            actorName,
          });
          tx.savePurchaseBills(out.bills);
          tx.saveVendorLedger(out.vendorLedger);
          return out;
        });
        setPurchaseBills(res.bills);
        setVendorLedger(res.vendorLedger);
        showToast(
          `Paid ${formatCurrency(res.totalSettled)} across ${res.settledBillCount} bill(s) via ${payload.mode}`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not record vendor payment.');
      }
    },
    [activeBusinessId, actorName, showToast],
  );

  // Pay Vendor Advance -> records advance payment, optionally reduces open bills FIFO, and tracks remaining advance
  const handleRecordVendorAdvance = useCallback(
    (payload: {
      vendorId: string;
      amount: number;
      mode: Exclude<PurchasePaymentMode, 'Credit' | 'Advance'>;
      referenceNo: string;
      paidAt: string;
      notes: string;
      autoApplyToOpenBills: boolean;
    }) => {
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const out = recordVendorAdvanceAtomic({
            businessId: activeBusinessId,
            vendorId: payload.vendorId,
            amount: payload.amount,
            mode: payload.mode,
            referenceNo: payload.referenceNo,
            paidAt: payload.paidAt,
            notes: payload.notes,
            autoApplyToOpenBills: payload.autoApplyToOpenBills,
            bills: tx.getPurchaseBills(),
            vendorLedger: tx.getVendorLedger(),
            actorName,
          });
          tx.savePurchaseBills(out.bills);
          tx.saveVendorLedger(out.vendorLedger);
          return out;
        });
        setPurchaseBills(res.bills);
        setVendorLedger(res.vendorLedger);
        showToast(
          `Advance ${formatCurrency(res.advanceAmount)} recorded (${res.appliedBillCount > 0 ? `applied ${formatCurrency(res.appliedAmount)} to ${res.appliedBillCount} open bill(s), ` : ''}remaining advance: ${formatCurrency(res.remainingAdvanceBalance)})`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not record vendor advance.');
      }
    },
    [activeBusinessId, actorName, showToast],
  );

  // Inline resolution from Pending Items screen (Sale Price, Rack, Stock Placed)
  const handleResolvePendingItem = useCallback(
    (payload: {
      purchaseBillId: string;
      lineId: string;
      salePrice?: number;
      pricingPercent?: number;
      rackNumber?: string;
      putAwayLocation?: string;
      markStockPlaced?: boolean;
    }) => {
      try {
        const res = ksBillingRepository.runAtomicTransaction(activeBusinessId, (tx) => {
          const out = resolvePendingItemSetupAtomic({
            ...payload,
            items: tx.getItems(),
            bills: tx.getPurchaseBills(),
            actorName,
          });
          tx.saveItems(out.items);
          tx.savePurchaseBills(out.bills);
          return out;
        });
        setManagedProducts(res.items);
        setPurchaseBills(res.bills);
        showToast('Saved pending item setup — ready for billing & stock shelf');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not update pending item.');
      }
    },
    [activeBusinessId, actorName, showToast],
  );

  // Offline OCR Queue persistence via repository
  const handleSaveToOfflineOcrQueue = useCallback(
    (item: OfflineOcrQueueItem) => {
      setOfflineOcrQueue((prev) => {
        const next = [item, ...prev];
        ksBillingRepository.saveOfflineOcrQueue(activeBusinessId, next);
        return next;
      });
      showToast(`Saved "${item.sourceLabel}" to Offline OCR Queue`);
    },
    [activeBusinessId, showToast],
  );

  const handleRemoveFromOfflineOcrQueue = useCallback(
    (queueId: string) => {
      setOfflineOcrQueue((prev) => {
        const next = prev.filter((q) => q.id !== queueId);
        ksBillingRepository.saveOfflineOcrQueue(activeBusinessId, next);
        return next;
      });
    },
    [activeBusinessId],
  );

  // =========================================================================
  // MODULE 2 HANDLERS: Customer & Vendor Directories (Separate Ledgers + Linking)
  // =========================================================================
  const handleSaveCustomer = useCallback(
    (record: CustomerRecord, isEdit: boolean) => {
      const now = formatNowTimestamp();
      if (isEdit) {
        setCustomerRecords((prev) => prev.map((c) => (c.id === record.id ? record : c)));
      } else {
        setCustomerRecords((prev) => [record, ...prev]);
      }
      setAuditLogs((prev) => [
        {
          id: `aud-c-${Date.now()}`,
          entityType: 'customer',
          entityId: record.id,
          action: isEdit ? 'Updated' : 'Created',
          actor: actorName,
          actorRole: activePermissions.label,
          timestamp: now,
          summary: isEdit
            ? `Updated customer profile "${record.name}".`
            : `Added customer "${record.name}" to Customer Directory.`,
        },
        ...prev,
      ]);
      showToast(
        isEdit
          ? `Updated customer: ${record.name}`
          : `Saved customer "${record.name}" — searchable in Billing`,
      );
    },
    [activePermissions.label, actorName, showToast],
  );

  const handleSaveVendor = useCallback(
    (record: VendorRecord, isEdit: boolean) => {
      const now = formatNowTimestamp();
      const scopedRecord: VendorRecord = {
        ...record,
        businessId: activeBusinessId,
      };
      setVendorRecords((prev) => {
        const next = isEdit
          ? prev.map((v) => (v.id === scopedRecord.id ? scopedRecord : v))
          : [scopedRecord, ...prev];
        ksBillingRepository.saveVendors(activeBusinessId, next);
        return next;
      });
      setAuditLogs((prev) => [
        {
          id: generateUuid(),
          entityType: 'vendor',
          entityId: scopedRecord.id,
          action: isEdit ? 'Updated' : 'Created',
          actor: actorName,
          actorRole: activePermissions.label,
          timestamp: now,
          summary: isEdit
            ? `Updated vendor profile "${scopedRecord.name}".`
            : `Added vendor "${scopedRecord.name}" to Vendor Directory.`,
        },
        ...prev,
      ]);
      showToast(
        isEdit
          ? `Updated vendor: ${scopedRecord.name}`
          : `Saved vendor "${scopedRecord.name}" — ready for Purchase Entry`,
      );
    },
    [activeBusinessId, activePermissions.label, actorName, showToast],
  );

  const handleTogglePartyStatus = useCallback(
    (role: PartyRole, id: string) => {
      const now = formatNowTimestamp();
      let nextStatus: 'active' | 'inactive' = 'inactive';
      if (role === 'customer') {
        const existing = customerRecords.find((c) => c.id === id);
        nextStatus = existing?.status === 'active' ? 'inactive' : 'active';
        setCustomerRecords((prev) =>
          prev.map((c) =>
            c.id === id
              ? { ...c, status: nextStatus, updatedAt: now, updatedBy: actorName }
              : c,
          ),
        );
      } else {
        const existing = vendorRecords.find((v) => v.id === id);
        nextStatus = existing?.status === 'active' ? 'inactive' : 'active';
        setVendorRecords((prev) =>
          prev.map((v) =>
            v.id === id
              ? { ...v, status: nextStatus, updatedAt: now, updatedBy: actorName }
              : v,
          ),
        );
      }
      setAuditLogs((prev) => [
        {
          id: `aud-stat-${Date.now()}`,
          entityType: role,
          entityId: id,
          action: nextStatus === 'active' ? 'Reactivated' : 'Deactivated',
          actor: actorName,
          actorRole: activePermissions.label,
          timestamp: now,
          summary: `Record ${nextStatus === 'active' ? 'reactivated' : 'deactivated'}.`,
        },
        ...prev,
      ]);
      showToast('Updated record status');
    },
    [activePermissions.label, actorName, customerRecords, showToast, vendorRecords],
  );

  const handleLinkCustomerVendor = useCallback(
    (customerId: string, vendorId: string) => {
      const res = linkCustomerAndVendor({
        customers: customerRecords,
        vendors: vendorRecords,
        auditLogs,
        customerId,
        vendorId,
        actor: actorName,
        actorRole: activePermissions.label,
      });
      setCustomerRecords(res.customers);
      setVendorRecords(res.vendors);
      setAuditLogs(res.auditLogs);
      showToast('Linked Customer & Vendor profiles (ledgers remain completely separate)');
    },
    [activePermissions.label, actorName, auditLogs, customerRecords, showToast, vendorRecords],
  );

  const handleUnlinkCustomerVendor = useCallback(
    (customerId: string, vendorId: string) => {
      const res = unlinkCustomerAndVendor({
        customers: customerRecords,
        vendors: vendorRecords,
        auditLogs,
        customerId,
        vendorId,
        actor: actorName,
        actorRole: activePermissions.label,
      });
      setCustomerRecords(res.customers);
      setVendorRecords(res.vendors);
      setAuditLogs(res.auditLogs);
      showToast('Unlinked profiles — both records and ledgers retained');
    },
    [activePermissions.label, actorName, auditLogs, customerRecords, showToast, vendorRecords],
  );

  const handleOpenOppositeProfile = useCallback((oppositeRole: PartyRole, id: string) => {
    setProfileJump({ role: oppositeRole, id });
    setActiveView(oppositeRole === 'customer' ? 'customers' : 'vendors');
  }, []);

  const handleRecordPayment = useCallback(
    (role: PartyRole, id: string, amount: number, payMode: string, notes: string) => {
      const today = formatTodayDate();
      const now = formatNowTimestamp();
      if (role === 'customer') {
        const entry: CustomerLedgerEntry = {
          id: `cl-rec-${Date.now()}`,
          customerId: id,
          date: today,
          type: 'Payment Received',
          reference: `RCPT-${Date.now().toString().slice(-4)}`,
          debit: 0,
          credit: roundMoney(amount),
          paymentMode: payMode,
          status: 'Confirmed',
          notes: notes || `Payment received via ${payMode}`,
        };
        setCustomerLedger((prev) => [entry, ...prev]);
        setAuditLogs((prev) => [
          {
            id: `aud-pay-c-${Date.now()}`,
            entityType: 'customer',
            entityId: id,
            action: 'Payment Recorded',
            actor: actorName,
            actorRole: activePermissions.label,
            timestamp: now,
            summary: `Recorded payment received of ₹${amount.toFixed(2)} via ${payMode}.`,
          },
          ...prev,
        ]);
        showToast(`Recorded ₹${amount.toFixed(2)} received in Customer Ledger`);
      } else {
        const entry: VendorLedgerEntry = {
          id: generateUuid(),
          businessId: activeBusinessId,
          vendorId: id,
          date: today,
          type: 'Payment Made',
          reference: `PAY-${Date.now().toString().slice(-4)}`,
          debit: roundMoney(amount),
          credit: 0,
          paymentMode: payMode,
          status: 'Confirmed',
          notes: notes || `Payment made via ${payMode}`,
        };
        setVendorLedger((prev) => {
          const next = [entry, ...prev];
          ksBillingRepository.saveVendorLedger(activeBusinessId, next);
          return next;
        });
        setAuditLogs((prev) => [
          {
            id: generateUuid(),
            entityType: 'vendor',
            entityId: id,
            action: 'Payment Recorded',
            actor: actorName,
            actorRole: activePermissions.label,
            timestamp: now,
            summary: `Recorded vendor payout of ₹${amount.toFixed(2)} via ${payMode}.`,
          },
          ...prev,
        ]);
        showToast(`Recorded ₹${amount.toFixed(2)} payout in Vendor Ledger`);
      }
    },
    [activeBusinessId, activePermissions.label, actorName, showToast],
  );

  const handleUpdateNotes = useCallback(
    (role: PartyRole, id: string, notes: string) => {
      const now = formatNowTimestamp();
      if (role === 'customer') {
        setCustomerRecords((prev) =>
          prev.map((c) => (c.id === id ? { ...c, notes, updatedAt: now, updatedBy: actorName } : c)),
        );
      } else {
        setVendorRecords((prev) =>
          prev.map((v) => (v.id === id ? { ...v, notes, updatedAt: now, updatedBy: actorName } : v)),
        );
      }
      setAuditLogs((prev) => [
        {
          id: `aud-note-${Date.now()}`,
          entityType: role,
          entityId: id,
          action: 'Updated',
          actor: actorName,
          actorRole: activePermissions.label,
          timestamp: now,
          summary: `Updated internal profile notes.`,
        },
        ...prev,
      ]);
      showToast('Saved profile notes');
    },
    [activePermissions.label, actorName, showToast],
  );

  const handleOpenBillsDrawer = useCallback((tab: 'held' | 'recent') => {
    setBillsDrawerTab(tab);
    setBillsDrawerOpen(true);
  }, []);

  const pendingItemsCount = useMemo(
    () => collectPendingSetupItems(purchaseBills, managedProducts).length,
    [purchaseBills, managedProducts],
  );

  // Summary view for Vendor Directory compatibility (Draft bills excluded until confirmed)
  const directoryPurchaseBills: PurchaseBillRecord[] = useMemo(
    () =>
      purchaseBills
        .filter((b) => b.status !== 'Draft')
        .map((b) => ({
          id: b.id,
          vendorId: b.vendorId,
          vendorName: b.vendorName,
          invoiceNumber: b.billNumber,
          invoiceDate: b.billDate,
          itemCount: b.lines.length,
          totalQty: roundMoney(b.lines.reduce((s, l) => s + l.qty, 0)),
          subtotal: b.subtotal,
          gstTotal: b.gstTotal,
          grandTotal: b.grandTotal,
          status: b.status === 'Cancelled' ? 'Cancelled' : 'Confirmed',
          source:
            b.source === 'OCR Gemini'
              ? 'OCR Upload'
              : b.source === 'OCR Offline'
                ? 'OCR Camera'
                : 'Manual',
        })),
    [purchaseBills],
  );

  const blockingStorageModal = storageError ? (
    <StorageErrorModal
      error={storageError}
      onRetry={() => ksBillingRepository.retryFailedPersistence()}
      onExportBackup={handleExportEmergencyBackup}
      onOpenStorageSettings={() => {
        setAdminInitialTab('printer');
        setActiveView('admin');
      }}
    />
  ) : null;

  const handleGoogleLogin = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const user = await signInWithGoogle();
      setFirebaseAuthEmail(user.email);
      setFirebaseAuthName(user.displayName);
      setPrototypeAuth(null);
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(PROTOTYPE_SESSION_STORAGE_KEY);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleEmailTestLogin = useCallback(
    (email: string) => {
      if (!emailTestLoginEnabled) return;
      const normalized = normalizeEmail(email);
      if (!normalized) return;
      setAuthError(null);
      const nextSession = {
        email: normalized,
        authSource: 'test_email' as const,
      };
      setPrototypeAuth(nextSession);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(PROTOTYPE_SESSION_STORAGE_KEY, JSON.stringify(nextSession));
      }
      const res = authzProvider.resolveLoginForGoogleEmail(normalized, platformState, {
        authSource: 'test_email',
      });
      if (res.authorized && typeof window !== 'undefined') {
        const dest = getDefaultHashForRole(res.session.role);
        window.location.hash = dest;
        setHashLocation(dest);
      }
      setActiveView('billing');
    },
    [emailTestLoginEnabled, platformState],
  );

  const handlePrototypeLogin = useCallback(
    (email: string, displayName?: string) => {
      if (!prototypeEnabled) return;
      setAuthError(null);
      const nextProto = {
        email: normalizeEmail(email),
        displayName,
        authSource: 'prototype' as const,
      };
      setPrototypeAuth(nextProto);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(PROTOTYPE_SESSION_STORAGE_KEY, JSON.stringify(nextProto));
      }
      const res = authzProvider.resolveLoginForGoogleEmail(nextProto.email, platformState, {
        displayName,
        authSource: 'prototype',
      });
      if (res.authorized && typeof window !== 'undefined') {
        const dest = getDefaultHashForRole(res.session.role);
        window.location.hash = dest;
        setHashLocation(dest);
      }
      setActiveView('billing');
    },
    [platformState, prototypeEnabled],
  );

  const handleSignOut = useCallback(async () => {
    setPrototypeAuth(null);
    setFirebaseAuthEmail(null);
    setFirebaseAuthName(null);
    setKotStaffSession(null);
    setEmailLinkedGateDismissedKey(null);
    setEmailGateSelectedAccountId('');
    setEmailGatePin('');
    setEmailGateError(null);
    setAuthError(null);
    setActiveView('billing');
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(PROTOTYPE_SESSION_STORAGE_KEY);
      window.localStorage.removeItem(KOT_STAFF_SESSION_STORAGE_KEY);
      window.location.hash = '';
      setHashLocation('');
    }
    try {
      await signOutFirebaseUser();
    } catch {
      // Ignore if Firebase auth is uninitialized in local prototype
    }
  }, []);

  const navigateShopView = useCallback(
    (nextView: WorkspaceView) => {
      if (!authSession || !activeStore) return;
      if (canAccessShopView(effectiveShopRole, nextView, activeStore.enabledAddons)) {
        setActiveView(nextView);
      } else {
        setActiveView('billing');
        showToast('Access restricted for your role or store add-ons.');
      }
    },
    [activeStore, authSession, effectiveShopRole, showToast],
  );

  const safeShopView: WorkspaceView =
    authSession &&
    activeStore &&
    canAccessShopView(effectiveShopRole, activeView, activeStore.enabledAddons)
      ? activeView
      : 'billing';

  const voiceAllowed = activeStore ? isVoiceBillingAllowed(activeStore.enabledAddons) : false;
  const reportsAllowed =
    authSession && activeStore
      ? isInventoryReportsAllowed(effectiveShopRole, activeStore.enabledAddons)
      : false;

  // =========================================================================
  // LOCAL STAFF KOT TERMINALS (Table Servant & Kitchen Master)
  // =========================================================================
  if (kotStaffSession) {
    const staffStore = platformState.stores.find((s) => s.id === kotStaffSession.storeId) ?? null;
    const staffBizUnit = staffStore?.businessUnits.find(
      (u) => u.businessId === kotStaffSession.businessId,
    );
    const liveStaffBucket =
      kotBucket.businessId === kotStaffSession.businessId
        ? kotBucket
        : loadKotBucket(kotStaffSession.businessId);
    const staffAccount = (liveStaffBucket.staffAccounts ?? []).find(
      (a) => a.id === kotStaffSession.accountId && a.active,
    );
    const licenceGate = staffStore ? isKotStoreLoginAllowed(staffStore) : { allowed: false };
    const kotAllowed =
      Boolean(staffStore) &&
      Boolean(staffBizUnit) &&
      Boolean(staffAccount) &&
      licenceGate.allowed;

    if (kotAllowed && staffStore && staffBizUnit && staffAccount) {
      const kotStatus = isStoreAddOnWritable(staffStore, 'kot_scheduler');
      const staffProducts = ksBillingRepository.listItems(staffBizUnit.businessId);
      if (staffAccount.role === 'table_servant') {
        return (
          <>
            <TableServantView
              businessName={staffBizUnit.name}
              isWithGst={staffBizUnit.gstType === 'with_gst'}
              bucket={liveStaffBucket}
              account={staffAccount}
              catalogProducts={staffProducts}
              writable={kotStatus.writable}
              readOnlyReason={kotStatus.reason}
              onUpdateBucket={handleUpdateKotBucket}
              onKotCreatedForStock={handleDeductStockOnKot}
              onSendSeatToCashierHold={handleSendSeatToCashierHold}
              onSignOut={handleExitKotStaffTerminal}
              onNotify={showToast}
            />
            {toastMessage && (
              <div
                role="status"
                aria-live="polite"
                className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-lg whitespace-nowrap"
              >
                {toastMessage}
              </div>
            )}
          </>
        );
      }

      if (staffAccount.role === 'store_keeper') {
        return (
          <>
            <StoreKeeperView
              businessName={staffBizUnit.name}
              isWithGst={staffBizUnit.gstType === 'with_gst'}
              bucket={liveStaffBucket}
              account={staffAccount}
              catalogProducts={staffProducts}
              writable={kotStatus.writable}
              readOnlyReason={kotStatus.reason}
              onTransferToKitchen={({ itemId, qty, note }) =>
                handleTransferStoreToKitchen({
                  businessId: staffBizUnit.businessId,
                  itemId,
                  qty,
                  note,
                  actorRole: staffAccount.role,
                  actorName: staffAccount.name,
                })
              }
              onSignOut={handleExitKotStaffTerminal}
              onNotify={showToast}
            />
            {toastMessage && (
              <div
                role="status"
                aria-live="polite"
                className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-lg whitespace-nowrap"
              >
                {toastMessage}
              </div>
            )}
          </>
        );
      }

      return (
        <>
          <KitchenMasterView
            businessName={staffBizUnit.name}
            isWithGst={staffBizUnit.gstType === 'with_gst'}
            bucket={liveStaffBucket}
            account={staffAccount}
            writable={kotStatus.writable}
            readOnlyReason={kotStatus.reason}
            onUpdateBucket={handleUpdateKotBucket}
            onSignOut={handleExitKotStaffTerminal}
            onNotify={showToast}
          />
          {toastMessage && (
            <div
              role="status"
              aria-live="polite"
              className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-lg whitespace-nowrap"
            >
              {toastMessage}
            </div>
          )}
        </>
      );
    }
  }

  // =========================================================================
  // AUTH & ROLE ROUTE GUARDS (Zero flash of forbidden UI)
  // =========================================================================
  if (!authSession || deniedResolution) {
    return (
      <>
        <LoginScreen
          deniedResolution={deniedResolution}
          authBusy={authBusy}
          authError={authError}
          onGoogleLogin={handleGoogleLogin}
          onEmailTestLogin={handleEmailTestLogin}
          onPrototypeLogin={handlePrototypeLogin}
          onKotStaffLogin={handleKotStaffLogin}
          onSignOut={handleSignOut}
        />
        {blockingStorageModal}
      </>
    );
  }

  if (effectiveHashRoute === '#/console') {
    if (authSession.role !== 'super_admin') {
      return null;
    }
    return (
      <>
        <CompanyConsole
          session={authSession}
          platformState={platformState}
          adminSettings={adminSettings}
          hybridState={hybridState}
          onSetHybridCondition={handleSetHybridCondition}
          onRunHybridSync={handleRunHybridSync}
          onToggleDeviceAuth={handleToggleDeviceAuth}
          onResolveConflict={handleResolveConflict}
          onRunFailureScenario={handleRunFailureScenario}
          onResetHybridDemo={handleResetHybridDemo}
          onUpdatePlatformState={updatePlatformState}
          onUpdateAdminSettings={handleSaveAdminSettings}
          onSwitchToBilling={() => {
            window.location.hash = '#/app';
            setHashLocation('#/app');
            setActiveView('billing');
          }}
          onPrototypeLogin={handlePrototypeLogin}
          onSignOut={handleSignOut}
        />
        <OfflineIndicator />
        {blockingStorageModal}
      </>
    );
  }

  if (effectiveHashRoute === '#/owner') {
    if (authSession.role !== 'owner') {
      return null;
    }
    const ownerStores = platformState.stores.filter((s) =>
      (authSession.ownerStoreIds ?? []).includes(s.id),
    );
    return (
      <>
        <OwnerDashboard
          session={authSession}
          ownerStores={ownerStores}
          onSwitchToShop={
            authSession.linkedShopAccess
              ? () => {
                  window.location.hash = '#/app';
                  setHashLocation('#/app');
                  setActiveView('billing');
                }
              : undefined
          }
          onPrototypeLogin={prototypeEnabled ? handlePrototypeLogin : undefined}
          onSignOut={handleSignOut}
        />
        <OfflineIndicator />
        {blockingStorageModal}
      </>
    );
  }

  // =========================================================================
  // SHOP APP VIEW ROUTING (#/app — Preserves Billing state across view switches)
  // =========================================================================
  const liveEmailGateKey = `${authSession.email.toLowerCase()}:${activeBusinessId}`;
  const emailLinkedPrompt = resolveEmailLinkedSubAccountPrompt({
    store: activeStore,
    shopEmail: authSession.email,
    bucket: kotBucket,
  });

  if (
    emailLinkedPrompt.shouldPrompt &&
    emailLinkedGateDismissedKey !== liveEmailGateKey &&
    activeStore
  ) {
    const gateAccounts = emailLinkedPrompt.accounts;
    const activeGateAccount =
      gateAccounts.find((a) => a.id === emailGateSelectedAccountId) ?? gateAccounts[0];

    return (
      <div
        data-testid="kot-email-local-gate"
        className="min-h-screen bg-slate-100 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-emerald-100 text-emerald-800">
                Linked Sub-Account Gate
              </span>
              <h2 className="text-base font-bold text-slate-900 mt-1">
                {activeBusinessConfig.businessName}
              </h2>
              <p className="text-xs text-slate-500">
                Signed in as <span className="font-mono font-semibold">{authSession.email}</span>.
                Choose a linked Table Servant / Kitchen Master / Store Keeper or continue to Shop.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!activeGateAccount) return;
              if (!emailGatePin.trim()) {
                setEmailGateError('Enter your PIN / password.');
                return;
              }
              if (!verifyStaffPinSync(emailGatePin.trim(), activeGateAccount)) {
                setEmailGateError('Incorrect PIN / password for selected account.');
                return;
              }
              setEmailGateError(null);
              setEmailGatePin('');
              handleLaunchStaffTerminal(activeGateAccount);
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">
                Select Local Sub-Account
              </label>
              <select
                value={activeGateAccount?.id ?? ''}
                onChange={(e) => {
                  setEmailGateSelectedAccountId(e.target.value);
                  setEmailGateError(null);
                }}
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm bg-white"
              >
                {gateAccounts.map((acc) => {
                  const roleLabel =
                    acc.role === 'table_servant'
                      ? 'Table Servant'
                      : acc.role === 'store_keeper'
                        ? 'Store Keeper'
                        : 'Kitchen Master';
                  return (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.username}) — {roleLabel}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">
                PIN / Password
              </label>
              <input
                type="password"
                value={emailGatePin}
                onChange={(e) => {
                  setEmailGatePin(e.target.value);
                  setEmailGateError(null);
                }}
                placeholder="Enter staff PIN"
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>

            {emailGateError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                {emailGateError}
              </div>
            )}

            <button
              type="submit"
              className="w-full h-10 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
            >
              Open Staff Terminal
            </button>
          </form>

          <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setEmailLinkedGateDismissedKey(liveEmailGateKey);
                setEmailGateError(null);
                setEmailGatePin('');
              }}
              className="w-full h-9 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
            >
              Continue to Shop App (Admin / Billing)
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (safeShopView === 'admin') {
    return (
      <>
        <AdminSettingsPanel
          store={{ ...adminSettings, activeBusinessId }}
          onSaveStore={handleSaveAdminSettings}
          onBackToBilling={() => {
            setAdminInitialTab('printer');
            setActiveView('billing');
          }}
          initialTab={adminInitialTab}
          storeBusinessUnitCount={activeStore?.businessUnits.length ?? 1}
          platformRole={effectiveShopRole}
          platformStoreRecord={activeStore}
          onUpdateStoreUsers={handleUpdateStoreUsers}
          onSignOut={handleSignOut}
        />
        <OfflineIndicator />
        {blockingStorageModal}
      </>
    );
  }

  if (
    safeShopView === 'products' ||
    safeShopView === 'quotations' ||
    safeShopView === 'kot' ||
    safeShopView === 'customers' ||
    safeShopView === 'vendors' ||
    safeShopView === 'money_flow' ||
    safeShopView === 'partner' ||
    safeShopView === 'exports'
  ) {
    return (
      <>
        <WorkspaceShell
          activeView={safeShopView}
          platformRole={effectiveShopRole}
          authSource={authSession.authSource}
          actorEmail={authSession.email}
          enabledAddons={activeStore?.enabledAddons ?? []}
          planBanner={planBanner}
          onNavigate={navigateShopView}
          onSwitchToConsole={
            authSession.role === 'super_admin'
              ? () => {
                  window.location.hash = '#/console';
                  setHashLocation('#/console');
                }
              : undefined
          }
          onSwitchToOwnerView={
            authSession.role === 'owner' && authSession.linkedShopAccess
              ? () => {
                  window.location.hash = '#/owner';
                  setHashLocation('#/owner');
                }
              : undefined
          }
          onSignOut={handleSignOut}
          businesses={businessList}
          activeBusinessId={activeBusinessId}
          onSwitchBusiness={handleSwitchBusiness}
          pendingItemsCount={pendingItemsCount}
        >
          {safeShopView === 'products' && !inventoryAddOnStatus.writable && (
            <div
              data-testid="addon-readonly-banner"
              className="mb-3 px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                Read-only mode: {inventoryAddOnStatus.reason} Existing items and reports remain
                viewable &amp; exportable; new entries are disabled.
              </span>
            </div>
          )}

          {safeShopView === 'products' && (
            <InventoryModule
              businessId={activeBusinessId}
              featureFlags={effectiveFeatureFlags}
              categories={businessCategories}
              onUpdateCategories={handleUpdateBusinessCategories}
              kotEnabled={Boolean(activeStore?.enabledAddons.includes('kot_scheduler'))}
              kotDishCategories={kotBucket.dishCategories}
              products={managedProducts}
              movements={stockMovements}
              invoices={recentBills}
              physicalCounts={physicalCounts}
              vendors={vendorRecords}
              vendorLedger={vendorLedger}
              purchaseBills={purchaseBills}
              offlineOcrQueue={offlineOcrQueue}
              initialPrefillBarcode={pendingBarcodeForAdd}
              onClearPrefillBarcode={() => setPendingBarcodeForAdd(null)}
              permissions={inventoryPermissions}
              actorName={actorName}
              canViewReports={reportsAllowed}
              canUsePurchaseOcr={purchaseOcrAddOnStatus.writable}
              onSaveProduct={handleSaveProduct}
              onImportProducts={handleImportProducts}
              onToggleProductStatus={handleToggleProductStatus}
              onBulkUpdateSellable={handleBulkUpdateSellable}
              onRecordStockMovement={handleRecordStockMovement}
              onPostPhysicalStockCount={handlePostPhysicalStockCount}
              onQuickAddVendor={handleQuickAddVendor}
              onSavePurchaseDraft={handleSavePurchaseDraft}
              onConfirmPurchaseBill={handleConfirmPurchaseBill}
              onImportVendorBill={handleImportVendorBill}
              isGstBusiness={
                activeStore?.businessUnits.find((b) => b.businessId === activeBusinessId)
                  ?.gstType === 'with_gst'
              }
              onCancelPurchaseBill={handleCancelPurchaseBill}
              onSettleVendorBills={handleSettleVendorBills}
              onRecordVendorAdvance={handleRecordVendorAdvance}
              onResolvePendingItem={handleResolvePendingItem}
              onSaveToOfflineOcrQueue={handleSaveToOfflineOcrQueue}
              onRemoveFromOfflineOcrQueue={handleRemoveFromOfflineOcrQueue}
            />
          )}

          {safeShopView === 'customers' && !customersAddOnStatus.writable && (
            <div
              data-testid="addon-readonly-banner"
              className="mb-3 px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                Read-only mode: {customersAddOnStatus.reason} Existing customers and ledgers remain
                viewable &amp; exportable; new entries are disabled.
              </span>
            </div>
          )}

          {safeShopView === 'customers' && (
            <DirectoryModule
              key="customers-directory"
              role="customer"
              customers={customerRecords}
              vendors={vendorRecords}
              customerLedger={customerLedger}
              customerEstimates={customerEstimates}
              vendorLedger={vendorLedger}
              purchaseBills={directoryPurchaseBills}
              auditLogs={auditLogs}
              permissions={customerDirectoryPermissions}
              actorName={actorName}
              initialSelectedId={profileJump?.role === 'customer' ? profileJump.id : null}
              onClearInitialSelected={() => setProfileJump(null)}
              onSaveCustomer={handleSaveCustomer}
              onSaveVendor={handleSaveVendor}
              onTogglePartyStatus={handleTogglePartyStatus}
              onLinkCustomerVendor={handleLinkCustomerVendor}
              onUnlinkCustomerVendor={handleUnlinkCustomerVendor}
              onOpenOppositeProfile={handleOpenOppositeProfile}
              onRecordPayment={handleRecordPayment}
              onUpdateNotes={handleUpdateNotes}
            />
          )}

          {safeShopView === 'vendors' && !vendorsAddOnStatus.writable && (
            <div
              data-testid="addon-readonly-banner"
              className="mb-3 px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                Read-only mode: {vendorsAddOnStatus.reason} Existing vendors and ledgers remain
                viewable &amp; exportable; new entries are disabled.
              </span>
            </div>
          )}

          {safeShopView === 'vendors' && (
            <DirectoryModule
              key="vendors-directory"
              role="vendor"
              customers={customerRecords}
              vendors={vendorRecords}
              customerLedger={customerLedger}
              customerEstimates={customerEstimates}
              vendorLedger={vendorLedger}
              purchaseBills={directoryPurchaseBills}
              auditLogs={auditLogs}
              permissions={vendorDirectoryPermissions}
              actorName={actorName}
              initialSelectedId={profileJump?.role === 'vendor' ? profileJump.id : null}
              onClearInitialSelected={() => setProfileJump(null)}
              onSaveCustomer={handleSaveCustomer}
              onSaveVendor={handleSaveVendor}
              onTogglePartyStatus={handleTogglePartyStatus}
              onLinkCustomerVendor={handleLinkCustomerVendor}
              onUnlinkCustomerVendor={handleUnlinkCustomerVendor}
              onOpenOppositeProfile={handleOpenOppositeProfile}
              onRecordPayment={handleRecordPayment}
              onUpdateNotes={handleUpdateNotes}
            />
          )}

          {safeShopView === 'money_flow' && (
            <MoneyFlowModule
              businessId={activeBusinessId}
              businessName={activeBusinessConfig.businessName}
              isWithGst={
                activeStore?.businessUnits.find((b) => b.businessId === activeBusinessId)
                  ?.gstType === 'with_gst'
              }
              bucket={moneyFlowBucket}
              invoices={recentBills}
              purchaseBills={purchaseBills}
              customerLedger={customerLedger}
              writable={moneyFlowAddOnStatus.writable}
              readOnlyReason={moneyFlowAddOnStatus.reason}
              actorName={actorName}
              onUpdateBucket={handleUpdateMoneyFlowBucket}
            />
          )}

          {safeShopView === 'partner' && (
            <PartnerModule
              businessId={activeBusinessId}
              businessName={activeBusinessConfig.businessName}
              isWithGst={
                activeStore?.businessUnits.find((b) => b.businessId === activeBusinessId)
                  ?.gstType === 'with_gst'
              }
              partnerBucket={partnerBucket}
              moneyFlowBucket={moneyFlowBucket}
              invoices={recentBills}
              items={managedProducts}
              writable={partnerAddOnStatus.writable}
              readOnlyReason={partnerAddOnStatus.reason}
              actorName={actorName}
              onUpdateBuckets={handleUpdatePartnerBuckets}
            />
          )}

          {safeShopView === 'quotations' && (
            <QuotationModule
              businessId={activeBusinessId}
              businessName={activeBusinessConfig.businessName}
              businessConfig={activeBusinessConfig}
              isWithGst={
                activeStore?.businessUnits.find((b) => b.businessId === activeBusinessId)
                  ?.gstType === 'with_gst'
              }
              quotations={quotations}
              items={managedProducts}
              customers={customerRecords}
              writable={isStoreAddOnWritable(activeStore, 'quotation').writable}
              readOnlyReason={isStoreAddOnWritable(activeStore, 'quotation').reason}
              actorName={actorName}
              onUpdateQuotations={handleUpdateQuotations}
              onConvertToBillDraft={handleConvertQuotationToBillDraft}
            />
          )}

          {safeShopView === 'kot' && (
            <KotSchedulerModule
              businessId={activeBusinessId}
              businessName={activeBusinessConfig.businessName}
              isWithGst={
                activeStore?.businessUnits.find((b) => b.businessId === activeBusinessId)
                  ?.gstType === 'with_gst'
              }
              bucket={kotBucket}
              currentCart={cart}
              catalogProducts={managedProducts}
              invoices={recentBills}
              writable={isStoreAddOnWritable(activeStore, 'kot_scheduler').writable}
              readOnlyReason={isStoreAddOnWritable(activeStore, 'kot_scheduler').reason}
              actorName={actorName}
              shopEmail={authSession.email}
              recipeAndWastageEnabled={isRecipeAndWastageEnabled(effectiveFeatureFlags)}
              onUpdateBucket={handleUpdateKotBucket}
              onSyncCatalogProducts={handleSyncCatalogProductsFromKot}
              onBulkMarkMenuProducts={handleBulkMarkMenuProducts}
              onKotCreatedForStock={handleDeductStockOnKot}
              onLaunchStaffTerminal={handleLaunchStaffTerminal}
              onNotify={showToast}
            />
          )}

          {safeShopView === 'exports' && (
            <ExportsComplianceModule
              actorRole={effectiveShopRole}
              actorName={actorName}
              enabledAddons={activeStore?.enabledAddons ?? []}
              businessConfig={activeBusinessConfig}
              gstType={
                activeStore?.businessUnits.find((b) => b.businessId === activeBusinessId)
                  ?.gstType ?? 'without_gst'
              }
              items={managedProducts}
              customers={customerRecords}
              customerLedger={customerLedger}
              vendors={vendorRecords}
              invoices={recentBills}
              purchaseBills={purchaseBills}
              getCurrentBackupInput={getCurrentBusinessBackupInput}
              onApplyRestoredBackup={handleApplyRestoredBackup}
              onSaveTallyLedgerMapping={(mapping: TallyLedgerMapping) => {
                const updatedBiz = {
                  ...activeBusinessConfig,
                  tallyLedgerMapping: mapping,
                  updatedAt: new Date().toISOString(),
                };
                handleSaveAdminSettings({
                  ...adminSettings,
                  businesses: {
                    ...adminSettings.businesses,
                    [activeBusinessId]: updatedBiz,
                  },
                });
              }}
              onToggleEinvoiceApplicable={(enabled: boolean) => {
                const updatedBiz = {
                  ...activeBusinessConfig,
                  featureFlags: {
                    ...activeBusinessConfig.featureFlags,
                    einvoiceApplicable: enabled,
                  },
                  updatedAt: new Date().toISOString(),
                };
                handleSaveAdminSettings({
                  ...adminSettings,
                  businesses: {
                    ...adminSettings.businesses,
                    [activeBusinessId]: updatedBiz,
                  },
                });
              }}
              onNotify={showToast}
            />
          )}
        </WorkspaceShell>

        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-lg whitespace-nowrap"
          >
            {toastMessage}
          </div>
        )}
        <OfflineIndicator />
        {blockingStorageModal}
      </>
    );
  }

  const hybridBannerTone =
    liveHybridStatus === 'CONFLICT NEEDS REVIEW'
      ? 'bg-rose-50 border-rose-200 text-rose-900'
      : liveHybridStatus === 'OFFLINE' || liveHybridStatus === 'PENDING SYNC'
        ? 'bg-amber-50 border-amber-200 text-amber-900'
        : liveHybridStatus === 'LOCAL SERVER CONNECTED'
          ? 'bg-blue-50 border-blue-200 text-blue-900'
          : 'bg-white border-slate-200 text-slate-800';

  const handleAttemptOpenCheckout = () => {
    if (!planBanner.canCreateNewBills) {
      playWarningTone(Boolean(activeBusinessConfig.device.soundFeedback));
      showToast(
        `Licence ${planBanner.status} — Renew to save new bills. Old bills & reports remain viewable and exportable.`,
      );
      return;
    }
    setCheckoutOpen(true);
  };

  return (
    <div
      data-testid="billing-zero-scroll-shell"
      className={BILLING_ZERO_SCROLL_SHELL_CLASS}
    >
      <BillingHeader
        mode={mode}
        onModeChange={(nextMode) => setMode(nextMode)}
        allowedModes={allowedBillingModes}
        platformRole={effectiveShopRole}
        authSource={authSession.authSource}
        enabledAddons={activeStore?.enabledAddons ?? []}
        planBanner={planBanner}
        onSwitchToConsole={
          authSession.role === 'super_admin'
            ? () => {
                window.location.hash = '#/console';
                setHashLocation('#/console');
              }
            : undefined
        }
        onSwitchToOwnerView={
          authSession.role === 'owner' && authSession.linkedShopAccess
            ? () => {
                window.location.hash = '#/owner';
                setHashLocation('#/owner');
              }
            : undefined
        }
        onSignOut={handleSignOut}
        prototypeEmail={authSession.email}
        onPrototypeLogin={prototypeEnabled ? handlePrototypeLogin : undefined}
        customer={selectedCustomer}
        onOpenCustomerModal={() => setCustomerModalOpen(true)}
        heldCount={heldBills.length}
        recentCount={recentBills.length}
        onHoldCurrentBill={handleHoldBill}
        onOpenBillsDrawer={handleOpenBillsDrawer}
        onOpenAdminSettings={() => navigateShopView('admin')}
        onOpenWorkspace={navigateShopView}
        onOpenShiftHandover={() => setShiftHandoverOpen(true)}
        onOpenVoiceBilling={() => {
          if (!voiceAllowed) return;
          if (!voiceAddOnStatus.writable) {
            showToast(voiceAddOnStatus.reason || 'Voice billing add-on is read-only / expired.');
            return;
          }
          setVoiceModalOpen(true);
        }}
        businesses={businessList}
        activeBusinessId={activeBusinessId}
        onSwitchBusiness={handleSwitchBusiness}
        pendingItemsCount={pendingItemsCount}
        shortcutHints={desktopShortcutHints}
        hybridOnline={liveHybridStatus !== 'OFFLINE' && hybridState.condition !== 'OFFLINE_INDEPENDENT'}
        hybridStatusLabel={liveHybridStatus}
      />

      {/* Main Responsive Billing Workspace */}
      <main className={BILLING_ZERO_SCROLL_MAIN_CLASS}>
        <MobileModeSwitcher
          mode={mode}
          onModeChange={(nextMode) => setMode(nextMode)}
          allowedModes={allowedBillingModes}
        />

        {convertingQuotation && (
          <div
            data-testid="quotation-draft-banner"
            className="mb-2.5 px-3.5 py-2 rounded-xl border border-blue-300 bg-blue-50 text-blue-950 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span>
              <strong>Draft loaded from {convertingQuotation.quotationNumber}:</strong> Edit
              quantities, prices, or discounts freely — stock deducts ONLY when you click Save /
              OK at checkout.
            </span>
            <button
              type="button"
              onClick={handleClearCart}
              className="h-7 px-2.5 rounded-lg border border-blue-300 bg-white hover:bg-blue-100 text-blue-900 font-semibold cursor-pointer"
            >
              Discard Draft
            </button>
          </div>
        )}

        {!planBanner.canCreateNewBills && (
          <div
            role="alert"
            data-testid="expired-licence-banner"
            className="mb-2.5 px-3.5 py-2.5 rounded-xl border border-rose-300 bg-rose-50 text-rose-950 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
              <span>
                <strong>Licence {planBanner.status}:</strong> Saving new bills is blocked for{' '}
                <strong>{activeStore?.companyName}</strong> (affects all business names). Existing
                bills, receipts, stock, and reports remain viewable and exportable.
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleOpenBillsDrawer('recent')}
              className="h-7 px-2.5 rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-rose-900 font-bold cursor-pointer"
            >
              View &amp; Export Recent Bills
            </button>
          </div>
        )}

        {negativeStockBanner.length > 0 && (
          <div
            role="alert"
            data-testid="negative-stock-warning-banner"
            className="mb-2.5 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex items-start justify-between gap-2 text-xs"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <span className="font-bold">
                  Negative Stock Warning / எதிர்மறை கையிருப்பு எச்சரிக்கை:
                </span>{' '}
                <span>{negativeStockBanner.join(' · ')}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNegativeStockBanner([])}
              aria-label="Dismiss negative stock warning"
              className="p-1 rounded-md text-amber-700 hover:bg-amber-100 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Conflict warning only; Online/Offline dot lives on KS logo & Voice CTA lives solely in BillingHeader */}
        {(liveHybridStatus === 'CONFLICT NEEDS REVIEW' || unresolvedConflictCount > 0) && (
          <div
            data-testid="billing-hybrid-status-btn"
            className={`shrink-0 mb-1.5 sm:mb-2 px-2.5 sm:px-3 py-1 rounded-xl border flex items-center gap-2 ${hybridBannerTone}`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-hidden="true" />
            <span
              data-testid="billing-hybrid-status-text"
              className="font-mono text-[11px] font-bold tracking-tight whitespace-nowrap"
            >
              {liveHybridStatus}
            </span>
            <span className="text-[11px] opacity-80 truncate">
              {unresolvedConflictCount} sync conflict(s) require Console review
            </span>
          </div>
        )}

        <div className={BILLING_ZERO_SCROLL_GRID_CLASS}>
          {/* Primary Billing Canvas (8 cols on desktop) */}
          <section
            aria-label={`${mode} billing workspace`}
            className={BILLING_ZERO_SCROLL_SECTION_CLASS}
          >
            {mode === 'touch' && (
              <ErrorBoundary
                fallbackTitle="Touch Billing Display Recovery"
                onReset={() => setMode('touch')}
              >
                <TouchBillingView
                  categories={businessCategories}
                  products={activeBillingProducts}
                  cart={cart}
                  soundEnabled={Boolean(activeBusinessConfig.device.soundFeedback)}
                  onSelectOrAddProduct={handleTouchSelectOrAdd}
                  onSetProductQty={(productId, qty) => handleUpdateQty(productId, qty)}
                  onRemoveProductWithUndo={(productId) => handleRemoveItem(productId)}
                />
              </ErrorBoundary>
            )}

            {mode === 'normal' && (
              <NormalBillingView
                products={activeBillingProducts}
                cart={cart}
                taxEnabled={taxEnabled}
                soundEnabled={Boolean(activeBusinessConfig.device.soundFeedback)}
                outOfStockBehavior={
                  effectiveFeatureFlags.outOfStockBehavior ??
                  (effectiveFeatureFlags.allowNegativeStock ? 'warn' : 'block')
                }
                instantExactAdd={Boolean(
                  effectiveFeatureFlags.normalBillingInstantExactAdd,
                )}
                searchShortcutHint={desktopShortcutHints.focusSearch}
                onAddProduct={handleAddProduct}
                onUpdateQty={handleUpdateQty}
                onUpdateRate={handleUpdateRate}
                onUpdateDiscount={handleUpdateDiscount}
                onRemoveItem={handleRemoveItem}
                searchInputRef={normalSearchRef}
              />
            )}

            {mode === 'machine' && (
              <MachineBillingView
                products={activeBillingProducts}
                cart={cart}
                taxEnabled={taxEnabled}
                soundEnabled={Boolean(activeBusinessConfig.device.soundFeedback)}
                onAddProduct={handleAddProduct}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
              />
            )}

            {mode === 'scan' && (
              <ScanBillingView
                products={activeBillingProducts}
                soundEnabled={Boolean(activeBusinessConfig.device.soundFeedback)}
                onAddProduct={handleAddProduct}
                onAddUnknownBarcodeProduct={(barcode) => {
                  if (canAccessShopView(authSession.role, 'products', activeStore?.enabledAddons ?? [])) {
                    setPendingBarcodeForAdd(barcode);
                    setActiveView('products');
                  } else {
                    playWarningTone(Boolean(activeBusinessConfig.device.soundFeedback));
                    showToast('Product management is not enabled for your role/store.');
                  }
                }}
              />
            )}
          </section>

          {/* Desktop Right Cart Rail (4 cols) */}
          <div className={BILLING_ZERO_SCROLL_CART_RAIL_CLASS}>
            <CartPanel
              invoiceNumber={invoiceNumber}
              customer={selectedCustomer}
              cart={cart}
              summary={summary}
              billDiscount={billDiscount}
              taxEnabled={taxEnabled}
              roundOffEnabled={roundOffEnabled}
              note={billNote}
              onUpdateQty={handleUpdateQty}
              onRemoveItem={handleRemoveItem}
              onBillDiscountChange={setBillDiscount}
              onToggleTax={() => setTaxEnabled((t) => !t)}
              onToggleRoundOff={() => setRoundOffEnabled((r) => !r)}
              onNoteChange={setBillNote}
              onOpenCustomerModal={() => setCustomerModalOpen(true)}
              onClearCart={handleClearCart}
              onHoldBill={handleHoldBill}
              onOpenCheckout={handleAttemptOpenCheckout}
              kotParcelEnabled={isParcelKotAllowed(activeStore)}
              onOpenParcelKot={() => {
                setParcelTokenInput(`BAG-${kotBucket.kotSeq + 1}`);
                setParcelPaymentStatus('pay_later');
                setParcelKotOpen(true);
              }}
              shortcutHints={desktopShortcutHints}
            />
          </div>
        </div>
      </main>

      {/* Mobile & Tablet Bottom Billing Bar: Cart Icon, Item Count, Total, View Bill, Payment */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2.5 py-1.5 shadow-lg">
        <div className="flex items-center justify-between gap-2 max-w-2xl mx-auto">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0 relative">
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              {summary.totalQty > 0 && (
                <span
                  data-testid="mobile-cart-badge"
                  className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-blue-700 text-white font-mono text-[10px] font-bold flex items-center justify-center"
                >
                  {summary.totalQty}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div
                data-testid="mobile-grand-total"
                className="font-mono tabular-nums text-sm font-extrabold text-slate-900 leading-tight"
              >
                {formatCurrency(summary.grandTotal)}
              </div>
              <div className="text-[10px] text-slate-500 truncate leading-tight">
                {summary.itemCount} {summary.itemCount === 1 ? 'item' : 'items'} · {summary.totalQty} Qty
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              View Bill
            </button>
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={handleAttemptOpenCheckout}
              className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Payment</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Slide-Up View Bill Sheet */}
      {mobileCartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="View bill"
          className="lg:hidden fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs flex flex-col justify-end"
        >
          <div className="h-[84vh] w-full bg-white rounded-t-2xl overflow-hidden shadow-2xl">
            <CartPanel
              invoiceNumber={invoiceNumber}
              customer={selectedCustomer}
              cart={cart}
              summary={summary}
              billDiscount={billDiscount}
              taxEnabled={taxEnabled}
              roundOffEnabled={roundOffEnabled}
              note={billNote}
              onUpdateQty={handleUpdateQty}
              onRemoveItem={handleRemoveItem}
              onBillDiscountChange={setBillDiscount}
              onToggleTax={() => setTaxEnabled((t) => !t)}
              onToggleRoundOff={() => setRoundOffEnabled((r) => !r)}
              onNoteChange={setBillNote}
              onOpenCustomerModal={() => setCustomerModalOpen(true)}
              onClearCart={handleClearCart}
              onHoldBill={handleHoldBill}
              onOpenCheckout={handleAttemptOpenCheckout}
              kotParcelEnabled={isParcelKotAllowed(activeStore)}
              onOpenParcelKot={() => {
                setMobileCartOpen(false);
                setParcelTokenInput(`BAG-${kotBucket.kotSeq + 1}`);
                setParcelPaymentStatus('pay_later');
                setParcelKotOpen(true);
              }}
              onCloseMobileSheet={() => setMobileCartOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Undo Removed Item Banner */}
      {lastRemovedItem && (
        <div
          role="status"
          aria-live="polite"
          data-testid="undo-banner"
          className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-xl flex items-center gap-3 whitespace-nowrap"
        >
          <span>
            Removed <strong>{lastRemovedItem.shortName}</strong> ({lastRemovedItem.qty} Qty)
          </span>
          <button
            type="button"
            onClick={handleUndoRemove}
            className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Undo</span>
          </button>
        </div>
      )}

      {/* Subtle Toast Confirmation (hidden while Undo banner is visible to avoid overlap) */}
      {toastMessage && !lastRemovedItem && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-lg whitespace-nowrap"
        >
          {toastMessage}
        </div>
      )}

      <OfflineIndicator />

      {/* Modals & Drawers */}
      <CustomerModal
        isOpen={customerModalOpen}
        customers={billingCustomers}
        selectedCustomer={selectedCustomer}
        onApplyCustomer={handleApplyCustomer}
        onClose={() => setCustomerModalOpen(false)}
      />

      <CheckoutModal
        isOpen={checkoutOpen}
        invoiceNumber={invoiceNumber}
        customer={selectedCustomer}
        summary={summary}
        onClose={() => setCheckoutOpen(false)}
        onComplete={handleCompletePayment}
      />

      <PostPayDispatchModal
        bill={postPayState?.bill ?? null}
        kotEnabled={isParcelKotAllowed(activeStore)}
        counterPrinterName={resolveCounterPrinterName(activeBusinessConfig)}
        kitchenPrinterSummary={
          kotBucket.settings.defaultKitchenPrinter || 'Station KOT Printers'
        }
        onDispatch={(action: PostPayDispatchAction) => {
          if (!postPayState) return;
          const { bill, stockAlreadyDeducted } = postPayState;
          const plan = resolvePostPayDispatchPlan(action, {
            kotEnabled: isParcelKotAllowed(activeStore),
          });
          if (plan.recordPaymentOnly) {
            showToast(`Payment saved for ${bill.invoiceNumber} (No print)`);
            setPostPayState(null);
            return;
          }

          if (plan.counterPrint) {
            const counterPrinter = resolveCounterPrinterName(activeBusinessConfig);
            const counterRes = triggerDirectPrint({
              target: 'counter',
              printerName: counterPrinter,
              content: `Bill ${bill.invoiceNumber}\nTotal: ₹${bill.summary.grandTotal}\nPayment: ${bill.paymentMethod}`,
              directPrintEnabled: activeBusinessConfig.printer.directPrintEnabled,
            });
            if (!counterRes.ok) {
              showToast(counterRes.error || 'Counter printer unavailable.');
            }
          }

          if (plan.kitchenSend) {
            const res = sendParcelCartToKitchen(kotBucket, {
              lines: bill.items,
              tokenOrBagNo: bill.invoiceNumber.slice(-5),
              paymentStatus: bill.paymentMethod === 'Credit' ? 'pay_later' : 'paid',
              customerName: bill.customer.name,
              customerNotes: bill.note || `Bill ${bill.invoiceNumber}`,
              actorName,
            });
            if (res.ok && res.ticket) {
              handleUpdateKotBucket(res.bucket);
              // Idempotency guard: never double-deduct stock if checkout already deducted it
              if (!stockAlreadyDeducted && res.bucket.settings.deductStockOnKot) {
                handleDeductStockOnKot(res.ticket, res.bucket);
              }
              if (plan.kitchenPrint) {
                const chunks = getPrinterRoutingForTicket(res.ticket, res.bucket);
                const targets =
                  chunks.length > 0
                    ? chunks
                    : [
                        {
                          printerName:
                            res.bucket.settings.defaultKitchenPrinter ||
                            'Main Kitchen Printer',
                          text: formatSortedPaperKot(res.ticket).text,
                        },
                      ];
                for (const chunk of targets) {
                  const kRes = triggerDirectPrint({
                    target: 'kitchen_station',
                    printerName: chunk.printerName,
                    content: chunk.text,
                    directPrintEnabled: true,
                  });
                  if (!kRes.ok) {
                    showToast(kRes.error || 'Kitchen printer unavailable.');
                    break;
                  }
                }
              }
              showToast(
                `${bill.invoiceNumber} dispatched to Kitchen${
                  plan.kitchenPrint ? ' + Printed' : ''
                }`,
              );
            } else {
              showToast(res.error || 'Could not dispatch order to Kitchen.');
            }
          } else if (plan.counterPrint) {
            showToast(`Printed bill ${bill.invoiceNumber}`);
          }

          setPostPayState(null);
        }}
        onOpenReceiptPreview={(bill) => {
          setPostPayState(null);
          setActiveReceipt(bill);
        }}
        onClose={() => setPostPayState(null)}
      />

      <ReceiptModal
        bill={activeReceipt}
        businessConfig={activeBusinessConfig}
        onClose={() => setActiveReceipt(null)}
        onStartNewBill={() => setActiveReceipt(null)}
      />

      <BillsDrawer
        isOpen={billsDrawerOpen}
        activeTab={billsDrawerTab}
        onTabChange={setBillsDrawerTab}
        heldBills={heldBills}
        recentBills={recentBills}
        onResumeHeld={handleResumeHeld}
        onViewReceipt={(bill) => {
          setBillsDrawerOpen(false);
          setActiveReceipt(bill);
        }}
        onCancelOrReturnBill={
          effectiveShopRole === 'admin' || effectiveShopRole === 'super_admin'
            ? handleCancelOrReturnBill
            : undefined
        }
        onReissueBill={
          effectiveShopRole === 'admin' || effectiveShopRole === 'super_admin'
            ? (bill) => {
                setBillsDrawerOpen(false);
                setReissueTargetBill(bill);
              }
            : undefined
        }
        onClose={() => setBillsDrawerOpen(false)}
      />

      <ReissueBillModal
        bill={reissueTargetBill}
        onClose={() => setReissueTargetBill(null)}
        onConfirmReissue={handleConfirmReissueBill}
      />

      <ShiftHandoverModal
        isOpen={shiftHandoverOpen}
        businessName={activeBusinessConfig.businessName}
        isWithGst={
          activeStore?.businessUnits.find((b) => b.businessId === activeBusinessId)
            ?.gstType === 'with_gst'
        }
        bucket={shiftHandoverBucket}
        bills={recentBills}
        kotBucket={kotBucket}
        actorName={actorName}
        onUpdateOpeningCash={(openingCash) => {
          const next = { ...shiftHandoverBucket, openingCash };
          setShiftHandoverBucket(next);
          saveShiftHandoverState(activeBusinessId, next);
          showToast('Opening cash float updated');
        }}
        onRecordHandover={({ closingCountedCash, nextOpeningCash, note }) => {
          const res = recordShiftHandover(shiftHandoverBucket, {
            businessName: activeBusinessConfig.businessName,
            bills: recentBills,
            kotBucket,
            closingCountedCash,
            nextOpeningCash,
            actorName,
            note,
          });
          setShiftHandoverBucket(res.bucket);
          saveShiftHandoverState(activeBusinessId, res.bucket);
          showToast('Shift handover saved');
        }}
        onClose={() => setShiftHandoverOpen(false)}
      />

      {parcelKotOpen && isParcelKotAllowed(activeStore) && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="parcel-kot-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!planBanner.canCreateNewBills) {
                playWarningTone(Boolean(activeBusinessConfig.device.soundFeedback));
                showToast('Licence expired/suspended — renew to send Parcel KOT.');
                return;
              }
              const res = sendParcelCartToKitchen(kotBucket, {
                lines: cart,
                tokenOrBagNo: parcelTokenInput || `BAG-${kotBucket.kotSeq + 1}`,
                paymentStatus: parcelPaymentStatus,
                customerName: selectedCustomer.name,
                customerNotes: billNote,
                actorName,
              });
              if (!res.ok || !res.ticket) {
                playWarningTone(Boolean(activeBusinessConfig.device.soundFeedback));
                showToast(res.error || 'Could not dispatch Parcel KOT.');
                return;
              }
              handleUpdateKotBucket(res.bucket);
              handleDeductStockOnKot(res.ticket, res.bucket);
              if (res.bucket.settings.deductStockOnKot) {
                setCartStockDeductedOnKot(true);
              }
              const tagText = `Parcel ${res.ticket.kotNumber} (Bag #${res.ticket.tokenNumber} · ${
                parcelPaymentStatus === 'paid' ? 'Paid' : 'Pay-Later'
              })`;
              setBillNote((prev) => (prev ? `${prev} · ${tagText}` : tagText));
              setParcelKotOpen(false);
              showToast(`${tagText} sent to Kitchen!`);
              if (parcelPaymentStatus === 'paid') {
                handleAttemptOpenCheckout();
              }
            }}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Parcel → Send to Kitchen
              </h2>
              <button
                type="button"
                onClick={() => setParcelKotOpen(false)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600">
              Dispatch {cart.length} parcel item(s) straight to Kitchen Display with Token / Bag
              number and payment tag.
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
                Token / Bag No.
              </label>
              <input
                type="text"
                required
                value={parcelTokenInput}
                onChange={(e) => setParcelTokenInput(e.target.value)}
                placeholder="e.g. BAG-14 or T-102"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono font-bold"
              />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1.5">
                Payment Tag
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setParcelPaymentStatus('paid')}
                  className={`h-9 rounded-lg border text-xs font-bold cursor-pointer ${
                    parcelPaymentStatus === 'paid'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-300 bg-white text-slate-600'
                  }`}
                >
                  Paid (Proceed to Checkout)
                </button>
                <button
                  type="button"
                  onClick={() => setParcelPaymentStatus('pay_later')}
                  className={`h-9 rounded-lg border text-xs font-bold cursor-pointer ${
                    parcelPaymentStatus === 'pay_later'
                      ? 'border-amber-600 bg-amber-50 text-amber-900'
                      : 'border-slate-300 bg-white text-slate-600'
                  }`}
                >
                  Pay-Later Tag
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setParcelKotOpen(false)}
                className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold cursor-pointer"
              >
                Send Parcel to Kitchen
              </button>
            </div>
          </form>
        </div>
      )}

      {voiceAllowed && voiceAddOnStatus.writable && (
        <VoiceBillingModal
          isOpen={voiceModalOpen}
          businessId={activeBusinessId}
          products={activeBillingProducts}
          customers={billingCustomers}
          cart={cart}
          summary={summary}
          hybridCondition={hybridState.condition}
          voiceGeminiFallbackEnabled={effectiveFeatureFlags.voiceGeminiFallbackEnabled}
          webSpeechMicEnabled={Boolean(effectiveFeatureFlags.webSpeechMicEnabled)}
          onAddItemsToCart={handleVoiceAddItems}
          onSetCartItemQty={(productId, qty) => handleUpdateQty(productId, qty)}
          onRemoveCartItem={(productId) => handleRemoveItem(productId)}
          onRemoveLastCartItem={handleVoiceRemoveLastItem}
          onSelectCustomer={handleVoiceSelectCustomer}
          onHoldBill={() => {
            setVoiceModalOpen(false);
            handleHoldBill();
          }}
          onOpenPaymentScreen={handleVoiceOpenPayment}
          onClose={() => setVoiceModalOpen(false)}
        />
      )}

      {blockingStorageModal}
    </div>
  );
}
