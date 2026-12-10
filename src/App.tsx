import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReceiptText, RotateCcw, ShoppingBag } from 'lucide-react';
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
import { AdminSettingsPanel } from './components/admin/AdminSettingsPanel';
import { AdminSettingsStore } from './types/adminSettings';
import { loadAdminSettings, saveAdminSettings } from './utils/adminSettings';
import {
  CASH_BILL_CUSTOMER,
  CATEGORIES,
  INITIAL_CUSTOMERS,
  PRODUCTS,
} from './data/catalog';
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

  // Shared billing state preserved across all four billing modes & customer edits
  const [customers, setCustomers] = useState<Customer[]>(INITIAL_CUSTOMERS);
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
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Admin Panel: Invoice & Device Settings (persisted locally; never resets active billing cart)
  const [activeView, setActiveView] = useState<'billing' | 'admin'>('billing');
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

  const invoiceNumber = useMemo(() => generateInvoiceNumber(invoiceSeq), [invoiceSeq]);

  const summary = useMemo(
    () => calculateBillSummary(cart, billDiscount, taxEnabled, roundOffEnabled),
    [cart, billDiscount, taxEnabled, roundOffEnabled],
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => setToastMessage(null), 2600);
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

  const handleApplyCustomer = useCallback(
    (customer: Customer, nextCustomers: Customer[], created: boolean) => {
      setCustomers(nextCustomers);
      setSelectedCustomer(customer);
      showToast(
        created
          ? `Saved new customer: ${customer.name}`
          : `Customer set to ${customer.name}`,
      );
    },
    [showToast],
  );

  const handleCompletePayment = useCallback(
    (paymentMethod: PaymentMethod, amountTendered: number) => {
      const effectiveCustomer = selectedCustomer.name.trim()
        ? selectedCustomer
        : CASH_BILL_CUSTOMER;

      const completed: CompletedBill = {
        invoiceNumber,
        createdAt: new Date().toLocaleString([], {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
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

      setRecentBills((prev) => [completed, ...prev]);
      setInvoiceSeq((s) => s + 1);
      setCheckoutOpen(false);
      setMobileCartOpen(false);
      setActiveReceipt(completed);
      resetActiveBill();
    },
    [
      billDiscount,
      billNote,
      cart,
      invoiceNumber,
      mode,
      resetActiveBill,
      selectedCustomer,
      summary,
      taxEnabled,
    ],
  );

  const handleOpenBillsDrawer = useCallback((tab: 'held' | 'recent') => {
    setBillsDrawerTab(tab);
    setBillsDrawerOpen(true);
  }, []);

  if (activeView === 'admin') {
    return (
      <>
        <AdminSettingsPanel
          store={adminSettings}
          onSaveStore={handleSaveAdminSettings}
          onBackToBilling={() => setActiveView('billing')}
        />
        <OfflineIndicator />
      </>
    );
  }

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
      />

      {/* Main Responsive Billing Workspace */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-2 sm:px-5 py-2 sm:py-4 pb-16 lg:pb-4">
        <MobileModeSwitcher mode={mode} onModeChange={(nextMode) => setMode(nextMode)} />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Primary Billing Canvas (8 cols on desktop) */}
          <section
            aria-label={`${mode} billing workspace`}
            className="lg:col-span-8 xl:col-span-8 min-w-0"
          >
            {mode === 'touch' && (
              <TouchBillingView
                categories={CATEGORIES}
                products={PRODUCTS}
                cart={cart}
                onSelectOrAddProduct={handleTouchSelectOrAdd}
                onSetProductQty={(productId, qty) => handleUpdateQty(productId, qty)}
                onRemoveProductWithUndo={(productId) => handleRemoveItem(productId)}
              />
            )}

            {mode === 'normal' && (
              <NormalBillingView
                products={PRODUCTS}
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
                products={PRODUCTS}
                cart={cart}
                taxEnabled={taxEnabled}
                onAddProduct={handleAddProduct}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
              />
            )}

            {mode === 'scan' && (
              <ScanBillingView
                products={PRODUCTS}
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
        customers={customers}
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
    </div>
  );
}
