import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Mic,
  Network,
  ReceiptText,
  RotateCcw,
  ShoppingBag,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { BillingHeader, MobileModeSwitcher } from './components/BillingHeader';
import { BillsDrawer } from './components/BillsDrawer';
import { CartPanel } from './components/CartPanel';
import { CheckoutModal } from './components/CheckoutModal';
import { CustomerModal } from './components/CustomerModal';
import { MachineBillingView } from './components/MachineBillingView';
import { NormalBillingView } from './components/NormalBillingView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ReceiptModal } from './components/ReceiptModal';
import { ScanBillingView } from './components/ScanBillingView';
import { TouchBillingView } from './components/TouchBillingView';
import { WorkspaceShell, WorkspaceView } from './components/WorkspaceShell';
import { AdminSettingsPanel } from './components/admin/AdminSettingsPanel';
import { DirectoryModule } from './components/directory/DirectoryModule';
import { HybridSyncWorkspace } from './components/hybrid/HybridSyncWorkspace';
import { InventoryModule } from './components/inventory/InventoryModule';
import { VoiceBillingModal } from './components/voice/VoiceBillingModal';
import { AdminSettingsStore } from './types/adminSettings';
import { loadAdminSettings, saveAdminSettings } from './utils/adminSettings';
import {
  CASH_BILL_CUSTOMER,
  CATEGORIES,
  INITIAL_CUSTOMERS,
  PRODUCTS,
} from './data/catalog';
import {
  createInitialAuditLogs,
  createInitialCustomerEstimates,
  createInitialCustomerLedger,
  createInitialCustomerRecords,
  createInitialManagedProducts,
  createInitialPurchaseBills,
  createInitialStockMovements,
  createInitialVendorLedger,
  createInitialVendorRecords,
} from './data/sampleModules';
import {
  BillDiscount,
  BillingMode,
  CartItem,
  CompletedBill,
  Customer,
  HeldBill,
  PaymentMethod,
  Product,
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
  OcrInvoiceDraft,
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
  calculateOcrTotals,
  roundMoney,
  suggestNextPlu,
  suggestShortcutCode,
} from './utils/inventoryLogic';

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

function createInitialRecentBills(): CompletedBill[] {
  const bill1Items = addProductToCart(addProductToCart([], PRODUCTS[1], 1), PRODUCTS[11], 2);
  const bill1Summary = calculateBillSummary(bill1Items, { type: 'percent', value: 0 }, true, true);

  const bill2Items = addProductToCart([], PRODUCTS[3], 1);
  const bill2Summary = calculateBillSummary(bill2Items, { type: 'percent', value: 0 }, true, true);

  return [
    {
      invoiceNumber: 'KS-2026-0002',
      createdAt: 'Today, 10:15 AM',
      customer: INITIAL_CUSTOMERS[1],
      items: bill2Items,
      summary: bill2Summary,
      billDiscount: { type: 'percent', value: 0 },
      taxEnabled: true,
      paymentMethod: 'UPI',
      amountTendered: bill2Summary.grandTotal,
      changeDue: 0,
      note: '',
      modeUsed: 'touch',
    },
    {
      invoiceNumber: 'KS-2026-0001',
      createdAt: 'Today, 09:42 AM',
      customer: INITIAL_CUSTOMERS[0],
      items: bill1Items,
      summary: bill1Summary,
      billDiscount: { type: 'percent', value: 0 },
      taxEnabled: true,
      paymentMethod: 'Cash',
      amountTendered: bill1Summary.grandTotal,
      changeDue: 0,
      note: '',
      modeUsed: 'touch',
    },
  ];
}

export default function App() {
  // Default billing mode based on viewport width: Mobile & Tablet -> Touch, Desktop -> Normal
  const [mode, setMode] = useState<BillingMode>(() =>
    typeof window !== 'undefined' ? getDefaultBillingMode(window.innerWidth) : 'normal',
  );

  // Module 1: Products & Inventory State (sample prototype data synced live with Billing)
  const [managedProducts, setManagedProducts] = useState<ManagedProduct[]>(
    createInitialManagedProducts,
  );
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(
    createInitialStockMovements,
  );

  // Module 2: Customer & Vendor Directory State (strictly separate records and ledgers)
  const [customerRecords, setCustomerRecords] = useState<CustomerRecord[]>(
    createInitialCustomerRecords,
  );
  const [vendorRecords, setVendorRecords] = useState<VendorRecord[]>(
    createInitialVendorRecords,
  );
  const [customerLedger, setCustomerLedger] = useState<CustomerLedgerEntry[]>(
    createInitialCustomerLedger,
  );
  const [customerEstimates] = useState<CustomerEstimate[]>(
    createInitialCustomerEstimates,
  );
  const [vendorLedger, setVendorLedger] = useState<VendorLedgerEntry[]>(
    createInitialVendorLedger,
  );
  const [purchaseBills, setPurchaseBills] = useState<PurchaseBillRecord[]>(
    createInitialPurchaseBills,
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(createInitialAuditLogs);

  // RBAC role selector (preview Owner / Admin, Store Manager, Billing Staff permissions live)
  const [userRole, setUserRole] = useState<UserRole>('admin');
  const activePermissions = ROLE_PERMISSIONS[userRole];
  const actorName =
    userRole === 'admin'
      ? 'Karthik S.'
      : userRole === 'manager'
        ? 'Anitha R.'
        : 'Counter Staff';

  // Active billing products & customer search list derived live from managed modules
  const activeBillingProducts: Product[] = useMemo(
    () => managedProducts.filter((p) => p.status === 'active'),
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
  const [invoiceSeq, setInvoiceSeq] = useState<number>(3);

  // Held & Recent bills
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [recentBills, setRecentBills] = useState<CompletedBill[]>(createInitialRecentBills);

  // Undo removed item state
  const [lastRemovedItem, setLastRemovedItem] = useState<CartItem | null>(null);

  // Modal & drawer states
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<CompletedBill | null>(null);
  const [billsDrawerOpen, setBillsDrawerOpen] = useState(false);
  const [billsDrawerTab, setBillsDrawerTab] = useState<'held' | 'recent'>('held');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Hybrid Architecture & Sync State
  const [hybridState, setHybridState] = useState<HybridState>(createInitialHybridState);

  // Workspace view & cross-profile jump target
  const [activeView, setActiveView] = useState<WorkspaceView>('billing');
  const [profileJump, setProfileJump] = useState<{ role: PartyRole; id: string } | null>(null);

  // Admin Panel: Invoice & Device Settings (persisted locally; never resets active billing cart)
  const [adminSettings, setAdminSettings] = useState<AdminSettingsStore>(() =>
    loadAdminSettings(),
  );

  const activeBusinessConfig = useMemo(
    () =>
      adminSettings.businesses[adminSettings.activeBusinessId] ??
      Object.values(adminSettings.businesses)[0],
    [adminSettings],
  );

  const handleSaveAdminSettings = useCallback((nextStore: AdminSettingsStore) => {
    setAdminSettings(nextStore);
    saveAdminSettings(nextStore);
  }, []);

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

  const handleAddProduct = useCallback((product: Product, qty = 1, rateOverride?: number) => {
    setCart((prev) => addProductToCart(prev, product, qty, rateOverride));
  }, []);

  // Touch Billing exact select/add rule (first tap adds qty 1; re-tap selects without incrementing)
  const handleTouchSelectOrAdd = useCallback(
    (product: Product) => {
      const result = handleTouchProductSelect(cart, product);
      if (result.addedNew) {
        setCart(result.nextCart);
      }
      return {
        selectedProductId: result.selectedProductId,
        currentQty: result.currentQty,
      };
    },
    [cart],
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

  const resetActiveBill = useCallback(() => {
    setCart([]);
    setBillDiscount({ type: 'percent', value: 0 });
    setBillNote('');
    setSelectedCustomer(CASH_BILL_CUSTOMER);
    setMobileCartOpen(false);
    setLastRemovedItem(null);
  }, []);

  const handleClearCart = useCallback(() => {
    setCart([]);
    setBillDiscount({ type: 'percent', value: 0 });
    setBillNote('');
    setLastRemovedItem(null);
    showToast('Current bill cleared');
  }, [showToast]);

  const handleHoldBill = useCallback(() => {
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
      id: `hold-${Date.now()}`,
      label: effectiveCustomer.name,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      customer: effectiveCustomer,
      items: cart,
      billDiscount,
      taxEnabled,
      roundOffEnabled,
      note: billNote,
    };
    setHeldBills((prev) => [held, ...prev]);
    resetActiveBill();
    showToast(`Bill held for ${effectiveCustomer.name}`);
  }, [
    billDiscount,
    billNote,
    cart,
    heldBills.length,
    resetActiveBill,
    roundOffEnabled,
    selectedCustomer,
    showToast,
    taxEnabled,
  ]);

  const handleResumeHeld = useCallback(
    (held: HeldBill) => {
      setCart(held.items);
      setSelectedCustomer(held.customer);
      setBillDiscount(held.billDiscount);
      setTaxEnabled(held.taxEnabled);
      setRoundOffEnabled(held.roundOffEnabled);
      setBillNote(held.note);
      setHeldBills((prev) => prev.filter((b) => b.id !== held.id));
      setBillsDrawerOpen(false);
      showToast(`Restored held bill for ${held.customer.name}`);
    },
    [showToast],
  );

  // Global POS keyboard shortcuts (F2 Search, F4 Customer, F8 Hold, F9 Pay) — active only in billing view
  useEffect(() => {
    if (activeView !== 'billing') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setMode('normal');
        window.setTimeout(() => normalSearchRef.current?.focus(), 40);
      } else if (e.key === 'F4') {
        e.preventDefault();
        setCustomerModalOpen(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (cart.length > 0) handleHoldBill();
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (cart.length > 0) setCheckoutOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, cart.length, handleHoldBill]);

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

  // Confirm Sales Invoice -> Online/LAN updates Main PC stock immediately; Offline queues collision-proof bill safely
  const handleCompletePayment = useCallback(
    (paymentMethod: PaymentMethod, amountTendered: number) => {
      const effectiveCustomer = selectedCustomer.name.trim()
        ? selectedCustomer
        : CASH_BILL_CUSTOMER;

      const completed: CompletedBill = {
        invoiceNumber,
        createdAt: formatNowTimestamp(),
        customer: effectiveCustomer,
        items: cart,
        summary,
        billDiscount,
        taxEnabled,
        paymentMethod,
        amountTendered,
        changeDue: Math.max(0, amountTendered - summary.grandTotal),
        note: billNote,
        modeUsed: mode,
      };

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
        showToast(
          `Saved offline invoice ${invoiceNumber} locally — queued for Main PC sync`,
        );
      } else {
        // Condition A (Main PC + Internet) or Condition B (LAN Only) — Main PC is live authority
        let nextProducts = managedProducts;
        let nextMovements = stockMovements;
        for (const item of cart) {
          const res = applyStockMovement(nextProducts, nextMovements, {
            productId: item.productId,
            type: 'Confirmed Sales Invoice',
            deltaQty: -item.qty,
            reference: invoiceNumber,
            employee: actorName,
            notes: `POS ${mode.toUpperCase()} sale to ${effectiveCustomer.name}`,
            syncStatus: 'Synced',
          });
          nextProducts = res.products;
          nextMovements = res.movements;
        }
        setManagedProducts(nextProducts);
        setStockMovements(nextMovements);
        setInvoiceSeq((s) => s + 1);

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
                notes: `Settled at checkout (${paymentMethod})`,
              }
            : null;
        setCustomerLedger((prev) =>
          paymentEntry ? [paymentEntry, invoiceEntry, ...prev] : [invoiceEntry, ...prev],
        );
      }

      setRecentBills((prev) => [completed, ...prev]);
      setCheckoutOpen(false);
      setMobileCartOpen(false);
      setActiveReceipt(completed);
      resetActiveBill();
    },
    [
      actorName,
      billDiscount,
      billNote,
      cart,
      currentHybridDevice,
      hybridState,
      invoiceNumber,
      managedProducts,
      mode,
      resetActiveBill,
      selectedCustomer,
      showToast,
      stockMovements,
      summary,
      taxEnabled,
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
  }, [hybridState, managedProducts, recentBills, showToast, stockMovements]);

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

      const findProd = (id: string, fallbackIdx = 0) =>
        managedProducts.find((p) => p.id === id) ?? managedProducts[fallbackIdx];

      const pRam = findProd('p-136', 0);
      const pMouse = findProd('p-112', 1);
      const pCctv = findProd('p-102', 2);
      const pHpLaptop = findProd('p-107', 0);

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
    if (cart.length === 0) {
      showToast('Add items to the cart before opening payment');
      return;
    }
    setVoiceModalOpen(false);
    setCheckoutOpen(true);
  }, [cart.length, showToast]);

  // =========================================================================
  // MODULE 1 HANDLERS: Products, CSV Import, Stock Movements, OCR Purchase
  // =========================================================================
  const handleSaveProduct = useCallback(
    (product: ManagedProduct, isEdit: boolean) => {
      if (isEdit) {
        setManagedProducts((prev) =>
          prev.map((p) => (p.id === product.id ? product : p)),
        );
        showToast(`Updated product: ${product.name}`);
      } else {
        setManagedProducts((prev) => [product, ...prev]);
        if (product.stock > 0) {
          const openingMove: StockMovement = {
            id: `mov-open-${Date.now()}`,
            reference: `OPEN-${product.plu}`,
            productId: product.id,
            productName: product.shortName || product.name,
            type: 'Opening Stock',
            previousQty: 0,
            changedQty: product.stock,
            newQty: product.stock,
            unit: product.unit,
            employee: actorName,
            timestamp: formatNowTimestamp(),
            notes: 'Opening stock recorded on product creation',
            syncStatus: 'Synced',
          };
          setStockMovements((prev) => [openingMove, ...prev]);
        }
        showToast(`Saved product "${product.name}" — ready in Billing`);
      }
    },
    [actorName, showToast],
  );

  const handleImportProducts = useCallback(
    (imported: ManagedProduct[]) => {
      if (imported.length === 0) return;
      setManagedProducts((prev) => [...imported, ...prev]);
      const now = formatNowTimestamp();
      const openingMoves: StockMovement[] = imported
        .filter((p) => p.stock > 0)
        .map((p, idx) => ({
          id: `mov-csv-${Date.now()}-${idx}`,
          reference: `CSV-${p.plu}`,
          productId: p.id,
          productName: p.shortName || p.name,
          type: 'Opening Stock',
          previousQty: 0,
          changedQty: p.stock,
          newQty: p.stock,
          unit: p.unit,
          employee: actorName,
          timestamp: now,
          notes: 'Imported via Excel / CSV bulk upload',
          syncStatus: 'Synced',
        }));
      if (openingMoves.length > 0) {
        setStockMovements((prev) => [...openingMoves, ...prev]);
      }
      showToast(`Imported ${imported.length} product(s) — live in Billing`);
    },
    [actorName, showToast],
  );

  const handleToggleProductStatus = useCallback(
    (productId: string) => {
      setManagedProducts((prev) =>
        prev.map((p) =>
          p.id === productId
            ? {
                ...p,
                status: p.status === 'active' ? 'inactive' : 'active',
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      );
      showToast('Updated product active status');
    },
    [showToast],
  );

  const handleRecordStockMovement = useCallback(
    (params: {
      productId: string;
      type: StockMovementType;
      deltaQty: number;
      reference: string;
      notes: string;
      reversedMovementId?: string;
    }) => {
      const res = applyStockMovement(managedProducts, stockMovements, {
        ...params,
        employee: actorName,
      });
      if (res.movement) {
        setManagedProducts(res.products);
        setStockMovements(res.movements);
        showToast(
          `${params.type}: ${res.movement.productName} (${res.movement.previousQty} -> ${res.movement.newQty})`,
        );
      }
    },
    [actorName, managedProducts, showToast, stockMovements],
  );

  const handleQuickCreateVendor = useCallback(
    (name: string, phone: string, gstin?: string): VendorRecord => {
      const now = formatNowTimestamp();
      const newVendor: VendorRecord = {
        id: `vend-${Date.now()}`,
        role: 'vendor',
        name: name.trim(),
        phone: phone.trim(),
        gstin: gstin?.trim() || '',
        openingBalance: 0,
        vendorType: gstin?.trim() ? 'GST' : 'Non-GST',
        creditPeriodDays: 15,
        status: 'active',
        createdAt: now,
        createdBy: actorName,
        updatedAt: now,
        updatedBy: actorName,
      };
      setVendorRecords((prev) => [newVendor, ...prev]);
      setAuditLogs((prev) => [
        {
          id: `aud-vquick-${Date.now()}`,
          entityType: 'vendor',
          entityId: newVendor.id,
          action: 'Created',
          actor: actorName,
          actorRole: activePermissions.label,
          timestamp: now,
          summary: `Quick-created vendor "${newVendor.name}" during Purchase Invoice OCR.`,
        },
        ...prev,
      ]);
      showToast(`Added vendor "${newVendor.name}"`);
      return newVendor;
    },
    [activePermissions.label, actorName, showToast],
  );

  // Explicit user confirmation of Purchase Invoice OCR -> updates stock & Vendor Ledger ONLY
  const handleConfirmOcrPurchase = useCallback(
    (draft: OcrInvoiceDraft) => {
      const totals = calculateOcrTotals(draft);
      let workingProducts = [...managedProducts];
      let workingMovements = [...stockMovements];
      const nowIso = new Date().toISOString();

      for (const item of draft.items) {
        let targetProductId = item.matchedProductId;

        if (item.matchAction === 'create_new' || !targetProductId) {
          const plu = suggestNextPlu(workingProducts);
          const shortcutCode = suggestShortcutCode(
            item.extractedName,
            workingProducts.map((p) => p.shortcutCode),
          );
          const createdProduct: ManagedProduct = {
            id: `p-ocr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            plu,
            shortcutCode,
            sku: `SKU-${plu}`,
            barcode: `890${plu.padStart(4, '0')}`,
            name: item.extractedName,
            shortName:
              item.extractedName.length > 18
                ? `${item.extractedName.slice(0, 16)}…`
                : item.extractedName,
            tamilName: item.extractedName,
            categoryId: 'other',
            price: roundMoney(item.purchasePrice * 1.2),
            purchasePrice: roundMoney(item.purchasePrice),
            taxRate: item.gstRate,
            gstMode: 'exclusive',
            unit: item.unit || 'Nos',
            stock: 0,
            minStock: 5,
            brand: 'General',
            rackNumber: 'R-04',
            marginType: 'percent',
            marginValue: 20,
            supplierId: draft.vendorId,
            supplierName: draft.vendorName,
            description: `Created from Purchase Invoice ${draft.invoiceNumber}`,
            status: 'active',
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          workingProducts = [createdProduct, ...workingProducts];
          targetProductId = createdProduct.id;
        }

        const res = applyStockMovement(workingProducts, workingMovements, {
          productId: targetProductId,
          type: 'Confirmed Purchase',
          deltaQty: item.quantity,
          reference: draft.invoiceNumber,
          employee: actorName,
          notes: `OCR confirmed purchase from ${draft.vendorName} @ ₹${item.purchasePrice.toFixed(2)}`,
        });
        workingProducts = res.products;
        workingMovements = res.movements;
      }

      setManagedProducts(workingProducts);
      setStockMovements(workingMovements);

      // Append Purchase Bill & Vendor Ledger entry ONLY (never touches Customer Ledger)
      if (draft.vendorId) {
        const totalQty = roundMoney(draft.items.reduce((acc, i) => acc + i.quantity, 0));
        const billRecord: PurchaseBillRecord = {
          id: `pb-${Date.now()}`,
          vendorId: draft.vendorId,
          vendorName: draft.vendorName,
          invoiceNumber: draft.invoiceNumber,
          invoiceDate: draft.invoiceDate,
          itemCount: draft.items.length,
          totalQty,
          subtotal: totals.subtotal,
          gstTotal: totals.enteredGstTotal,
          grandTotal: totals.calculatedGrandTotal,
          status: 'Confirmed',
          source: draft.sourceMethod === 'camera' ? 'OCR Camera' : 'OCR Upload',
        };
        setPurchaseBills((prev) => [billRecord, ...prev]);

        const ledgerEntry: VendorLedgerEntry = {
          id: `vl-ocr-${Date.now()}`,
          vendorId: draft.vendorId,
          date: draft.invoiceDate,
          type: 'Purchase Bill',
          reference: draft.invoiceNumber,
          debit: 0,
          credit: totals.calculatedGrandTotal,
          status: 'Confirmed',
          notes: `OCR confirmed (${draft.items.length} items) from ${draft.vendorName}`,
        };
        setVendorLedger((prev) => [ledgerEntry, ...prev]);
      }

      showToast(
        `Purchase ${draft.invoiceNumber} confirmed — stock & vendor ledger updated`,
      );
    },
    [actorName, managedProducts, showToast, stockMovements],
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
      if (isEdit) {
        setVendorRecords((prev) => prev.map((v) => (v.id === record.id ? record : v)));
      } else {
        setVendorRecords((prev) => [record, ...prev]);
      }
      setAuditLogs((prev) => [
        {
          id: `aud-v-${Date.now()}`,
          entityType: 'vendor',
          entityId: record.id,
          action: isEdit ? 'Updated' : 'Created',
          actor: actorName,
          actorRole: activePermissions.label,
          timestamp: now,
          summary: isEdit
            ? `Updated vendor profile "${record.name}".`
            : `Added vendor "${record.name}" to Vendor Directory.`,
        },
        ...prev,
      ]);
      showToast(
        isEdit
          ? `Updated vendor: ${record.name}`
          : `Saved vendor "${record.name}" — ready for Purchase Entry`,
      );
    },
    [activePermissions.label, actorName, showToast],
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
          id: `vl-pay-${Date.now()}`,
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
        setVendorLedger((prev) => [entry, ...prev]);
        setAuditLogs((prev) => [
          {
            id: `aud-pay-v-${Date.now()}`,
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
    [activePermissions.label, actorName, showToast],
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

  const existingPurchaseInvoiceNumbers = useMemo(
    () => purchaseBills.map((b) => b.invoiceNumber),
    [purchaseBills],
  );

  // =========================================================================
  // VIEW ROUTING (Preserves Billing state across all view switches)
  // =========================================================================
  if (activeView === 'admin') {
    return (
      <>
        <AdminSettingsPanel
          store={adminSettings}
          onSaveStore={handleSaveAdminSettings}
          onBackToBilling={() => setActiveView('billing')}
          hybridStatus={liveHybridStatus}
          pendingSyncCount={pendingOfflineCount}
          unresolvedConflictCount={unresolvedConflictCount}
          onOpenHybridManager={() => setActiveView('hybrid')}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (
    activeView === 'products' ||
    activeView === 'customers' ||
    activeView === 'vendors' ||
    activeView === 'hybrid'
  ) {
    return (
      <>
        <WorkspaceShell
          activeView={activeView}
          userRole={userRole}
          onUserRoleChange={setUserRole}
          onNavigate={(view) => setActiveView(view)}
        >
          {activeView === 'products' && (
            <InventoryModule
              products={managedProducts}
              movements={stockMovements}
              vendors={vendorRecords}
              existingPurchaseInvoiceNumbers={existingPurchaseInvoiceNumbers}
              permissions={activePermissions}
              actorName={actorName}
              onSaveProduct={handleSaveProduct}
              onImportProducts={handleImportProducts}
              onToggleProductStatus={handleToggleProductStatus}
              onRecordStockMovement={handleRecordStockMovement}
              onQuickCreateVendor={handleQuickCreateVendor}
              onConfirmOcrPurchase={handleConfirmOcrPurchase}
            />
          )}

          {activeView === 'customers' && (
            <DirectoryModule
              key="customers-directory"
              role="customer"
              customers={customerRecords}
              vendors={vendorRecords}
              customerLedger={customerLedger}
              customerEstimates={customerEstimates}
              vendorLedger={vendorLedger}
              purchaseBills={purchaseBills}
              auditLogs={auditLogs}
              permissions={activePermissions}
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

          {activeView === 'vendors' && (
            <DirectoryModule
              key="vendors-directory"
              role="vendor"
              customers={customerRecords}
              vendors={vendorRecords}
              customerLedger={customerLedger}
              customerEstimates={customerEstimates}
              vendorLedger={vendorLedger}
              purchaseBills={purchaseBills}
              auditLogs={auditLogs}
              permissions={activePermissions}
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

          {activeView === 'hybrid' && (
            <HybridSyncWorkspace
              hybridState={hybridState}
              permissions={activePermissions}
              onSetCondition={handleSetHybridCondition}
              onRunSync={handleRunHybridSync}
              onToggleDeviceAuth={handleToggleDeviceAuth}
              onResolveConflict={handleResolveConflict}
              onRunFailureScenario={handleRunFailureScenario}
              onResetHybridDemo={handleResetHybridDemo}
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

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      <BillingHeader
        mode={mode}
        onModeChange={(nextMode) => setMode(nextMode)}
        customer={selectedCustomer}
        onOpenCustomerModal={() => setCustomerModalOpen(true)}
        heldCount={heldBills.length}
        recentCount={recentBills.length}
        onHoldCurrentBill={handleHoldBill}
        onOpenBillsDrawer={handleOpenBillsDrawer}
        onOpenAdminSettings={() => setActiveView('admin')}
        onOpenWorkspace={(view) => setActiveView(view)}
        onOpenVoiceBilling={() => setVoiceModalOpen(true)}
      />

      {/* Main Responsive Billing Workspace */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-2 sm:px-5 py-2 sm:py-3.5 pb-16 lg:pb-4">
        <MobileModeSwitcher mode={mode} onModeChange={(nextMode) => setMode(nextMode)} />

        {/* Compact Non-Sticky Hybrid Status & Voice Quick Strip */}
        <div
          className={`mb-2.5 px-2.5 sm:px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${hybridBannerTone}`}
        >
          <button
            type="button"
            data-testid="billing-hybrid-status-btn"
            onClick={() => setActiveView('hybrid')}
            className="flex items-center gap-2 min-w-0 text-left hover:opacity-85 cursor-pointer"
          >
            {liveHybridStatus === 'CONFLICT NEEDS REVIEW' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-hidden="true" />
            ) : liveHybridStatus === 'OFFLINE' || liveHybridStatus === 'PENDING SYNC' ? (
              <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
            ) : liveHybridStatus === 'LOCAL SERVER CONNECTED' ? (
              <Network className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
            ) : (
              <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
            )}
            <span
              data-testid="billing-hybrid-status-text"
              className="font-mono text-[11px] font-bold tracking-tight whitespace-nowrap"
            >
              {liveHybridStatus}
            </span>
            <span className="hidden sm:inline text-[11px] opacity-80 truncate">
              {hybridState.condition === 'OFFLINE_INDEPENDENT'
                ? `Independent offline billing (${invoiceNumber}) · Snapshot stock · ${pendingOfflineCount} pending`
                : hybridState.condition === 'LAN_ONLY'
                  ? `Main PC LAN server active · Cloud sync queued (${hybridState.cloudSyncPendingCount})`
                  : unresolvedConflictCount > 0
                    ? `${unresolvedConflictCount} sync conflict(s) require Admin review`
                    : `Main PC Server (${currentHybridDevice?.deviceCode ?? 'POS2'}) · Live shared stock`}
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="billing-voice-cta"
              onClick={() => setVoiceModalOpen(true)}
              className="h-7 px-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Mic className="w-3 h-3" aria-hidden="true" />
              <span>Voice Billing</span>
              <span className="hidden md:inline text-blue-100 font-normal">
                · Tamil / EN / Tanglish
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Primary Billing Canvas (8 cols on desktop) */}
          <section
            aria-label={`${mode} billing workspace`}
            className="lg:col-span-8 xl:col-span-8 min-w-0"
          >
            {mode === 'touch' && (
              <TouchBillingView
                categories={CATEGORIES}
                products={activeBillingProducts}
                cart={cart}
                onSelectOrAddProduct={handleTouchSelectOrAdd}
                onSetProductQty={(productId, qty) => handleUpdateQty(productId, qty)}
                onRemoveProductWithUndo={(productId) => handleRemoveItem(productId)}
              />
            )}

            {mode === 'normal' && (
              <NormalBillingView
                products={activeBillingProducts}
                cart={cart}
                taxEnabled={taxEnabled}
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
                onAddProduct={handleAddProduct}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
              />
            )}

            {mode === 'scan' && (
              <ScanBillingView
                products={activeBillingProducts}
                onAddProduct={handleAddProduct}
              />
            )}
          </section>

          {/* Desktop Right Cart Rail (4 cols) */}
          <div className="hidden lg:block lg:col-span-4 xl:col-span-4 lg:sticky lg:top-[72px] lg:h-[calc(100vh-88px)]">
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
              onOpenCheckout={() => setCheckoutOpen(true)}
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
              onClick={() => setCheckoutOpen(true)}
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
              onOpenCheckout={() => setCheckoutOpen(true)}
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
        onClose={() => setBillsDrawerOpen(false)}
      />

      <VoiceBillingModal
        isOpen={voiceModalOpen}
        products={activeBillingProducts}
        customers={billingCustomers}
        cart={cart}
        summary={summary}
        hybridCondition={hybridState.condition}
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
    </div>
  );
}
