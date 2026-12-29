import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Calculator,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FileText,
  Grid2x2,
  LayoutGrid,
  LogOut,
  Mic,
  Package,
  PauseCircle,
  PieChart,
  ScanBarcode,
  Settings,
  TableProperties,
  User,
  Users,
  UtensilsCrossed,
  Wallet,
  ChevronDown,
} from 'lucide-react';
import { BusinessInvoiceConfig } from '../types/adminSettings';
import { BillingMode, Customer } from '../types/billing';
import { AddonId, AuthSessionSource, PlatformRole } from '../types/platform';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { ShortcutActionId } from '../utils/desktopShortcuts';
import {
  ShopPlanBannerInfo,
  getVisibleShopNavIds,
  isVoiceBillingAllowed,
} from '../utils/shopGating';
import { PrototypeLoginSwitcher } from './auth/LoginScreen';
import { PWAInstallButton } from './PWAInstallButton';
import { WorkspaceView } from './WorkspaceShell';

interface BillingHeaderProps {
  mode: BillingMode;
  onModeChange: (mode: BillingMode) => void;
  allowedModes?: BillingMode[];
  platformRole?: PlatformRole;
  authSource?: AuthSessionSource;
  enabledAddons?: AddonId[];
  planBanner?: ShopPlanBannerInfo;
  onSwitchToConsole?: () => void;
  onSwitchToOwnerView?: () => void;
  onSignOut?: () => void;
  prototypeEmail?: string | null;
  onPrototypeLogin?: (email: string, displayName?: string) => void;
  customer: Customer;
  onOpenCustomerModal: () => void;
  heldCount: number;
  recentCount: number;
  onHoldCurrentBill: () => void;
  onOpenBillsDrawer: (tab: 'held' | 'recent') => void;
  onOpenAdminSettings: () => void;
  onOpenWorkspace: (view: Exclude<WorkspaceView, 'billing'>) => void;
  onOpenVoiceBilling: () => void;
  onOpenShiftHandover?: () => void;
  businesses?: BusinessInvoiceConfig[];
  activeBusinessId?: string;
  onSwitchBusiness?: (businessId: string) => void;
  pendingItemsCount?: number;
  shortcutHints?: Partial<Record<ShortcutActionId, string>>;
  hybridOnline?: boolean;
  hybridStatusLabel?: string;
}

const MODES: { id: BillingMode; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'touch', label: 'Touch Billing', shortLabel: 'Touch', icon: Grid2x2 },
  { id: 'machine', label: 'Machine Billing', shortLabel: 'Machine', icon: Calculator },
  { id: 'normal', label: 'Normal Billing', shortLabel: 'Normal', icon: TableProperties },
  { id: 'scan', label: 'Scan Billing', shortLabel: 'Scan', icon: ScanBarcode },
];

const LONG_PRESS_MS = 450;

export const BillingHeader: React.FC<BillingHeaderProps> = ({
  mode,
  onModeChange,
  allowedModes,
  platformRole = 'admin',
  authSource,
  enabledAddons = ['inventory_stock', 'purchase_ocr', 'customers_directory', 'vendors_directory', 'voice_billing', 'reports_analytics'],
  planBanner,
  onSwitchToConsole,
  onSwitchToOwnerView,
  onSignOut,
  prototypeEmail,
  onPrototypeLogin,
  customer,
  onOpenCustomerModal,
  heldCount,
  recentCount,
  onHoldCurrentBill,
  onOpenBillsDrawer,
  onOpenAdminSettings,
  onOpenWorkspace,
  onOpenVoiceBilling,
  onOpenShiftHandover,
  businesses,
  activeBusinessId,
  onSwitchBusiness,
  pendingItemsCount = 0,
  shortcutHints,
  hybridOnline,
  hybridStatusLabel,
}) => {
  const browserOnline = useOnlineStatus();
  const isOnline = (hybridOnline ?? true) && browserOnline;
  const holdTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef<boolean>(false);
  const [modulesOpen, setModulesOpen] = useState(false);
  const modulesRef = useRef<HTMLDivElement | null>(null);

  const visibleModes = allowedModes && allowedModes.length > 0
    ? MODES.filter((m) => allowedModes.includes(m.id))
    : MODES;
  const visibleNavIds = getVisibleShopNavIds(platformRole, enabledAddons);
  const voiceAllowed = isVoiceBillingAllowed(enabledAddons);
  const isCashier = platformRole === 'cashier';

  const planBadgeClass =
    planBanner?.tone === 'rose'
      ? 'bg-rose-50 text-rose-800 border-rose-200'
      : planBanner?.tone === 'amber'
        ? 'bg-amber-50 text-amber-900 border-amber-200'
        : planBanner?.tone === 'blue'
          ? 'bg-blue-50 text-blue-800 border-blue-200'
          : 'bg-emerald-50 text-emerald-800 border-emerald-200';

  useEffect(() => {
    if (!modulesOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (modulesRef.current && !modulesRef.current.contains(e.target as Node)) {
        setModulesOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModulesOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [modulesOpen]);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handleHoldPointerDown = () => {
    longPressFiredRef.current = false;
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      holdTimerRef.current = null;
      onOpenBillsDrawer('held');
    }, LONG_PRESS_MS);
  };

  const handleHoldPointerEnd = () => {
    clearHoldTimer();
  };

  const handleHoldClick = () => {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    onHoldCurrentBill();
  };

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1600px] mx-auto px-2 sm:px-5 h-11 sm:h-14 flex items-center justify-between gap-1 sm:gap-3">
        {/* KS Logo with compact Online / Offline status dot */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
          <div
            className="relative w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-xs sm:text-sm tracking-tight shrink-0"
            title={
              hybridStatusLabel
                ? `Network: ${isOnline ? 'Online' : 'Offline'} · ${hybridStatusLabel}`
                : isOnline
                  ? 'Online'
                  : 'Offline'
            }
          >
            <span aria-hidden="true">KS</span>
            <span
              data-testid="header-online-dot"
              role="status"
              aria-label={isOnline ? 'Online' : 'Offline'}
              className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border-2 border-white ${
                isOnline ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
          </div>
          <span className="hidden sm:inline font-bold text-sm lg:text-base tracking-tight text-slate-900 whitespace-nowrap">
            KS Billing
          </span>
        </div>

        {/* Desktop Mode Switcher */}
        <nav
          aria-label="Billing modes"
          className="hidden lg:flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/70"
        >
          {visibleModes.map((m) => {
            const Icon = m.icon;
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onModeChange(m.id)}
                title={
                  shortcutHints?.cycleMode
                    ? `${m.label} (Cycle mode: ${shortcutHints.cycleMode})`
                    : m.label
                }
                aria-pressed={active}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                  active
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{m.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Controls: Plan Status, Toggle, Voice Mic, Customer, Hold, Recent, Modules, Settings */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 min-w-0">
          {platformRole === 'super_admin' && onSwitchToConsole && (
            <div
              data-testid="super-admin-mode-toggle"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 shrink-0"
            >
              <button
                type="button"
                data-testid="toggle-console-btn"
                onClick={onSwitchToConsole}
                className="h-7 px-2.5 rounded-md text-slate-600 hover:text-slate-900 text-xs font-semibold cursor-pointer"
              >
                Console
              </button>
              <button
                type="button"
                data-testid="toggle-billing-active"
                className="h-7 px-2.5 rounded-md bg-slate-900 text-white text-xs font-bold cursor-default"
              >
                Billing
              </button>
            </div>
          )}

          {onSwitchToOwnerView && (
            <div
              data-testid="owner-role-switcher"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 shrink-0"
            >
              <button
                type="button"
                data-testid="toggle-owner-view-btn"
                onClick={onSwitchToOwnerView}
                className="h-7 px-2.5 rounded-md text-slate-600 hover:text-slate-900 text-xs font-semibold cursor-pointer"
              >
                Owner view
              </button>
              <button
                type="button"
                data-testid="toggle-shop-view-active"
                className="h-7 px-2.5 rounded-md bg-slate-900 text-white text-xs font-bold cursor-default"
              >
                Shop
              </button>
            </div>
          )}

          {authSource === 'test_email' && (
            <span
              data-testid="test-session-badge"
              className="inline-flex items-center h-6 px-2 rounded-md bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold tracking-wide uppercase whitespace-nowrap shrink-0"
            >
              TEST SESSION
            </span>
          )}

          {planBanner && (
            <span
              data-testid="header-plan-status-badge"
              className={`hidden xl:inline-flex items-center h-8 px-2.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${planBadgeClass}`}
            >
              {planBanner.label}
            </span>
          )}

          {voiceAllowed && (
            <button
              type="button"
              data-testid="header-voice-btn"
              onClick={onOpenVoiceBilling}
              title="Voice Billing (Tamil · English · Tanglish)"
              aria-label="Open Voice Billing microphone"
              className="flex items-center justify-center h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCustomerModal}
            title={
              shortcutHints?.openCustomer
                ? `Customer entry (${shortcutHints.openCustomer})`
                : 'Customer entry'
            }
            aria-label={`Customer entry, currently ${customer.name}`}
            className="flex items-center gap-1 h-8 sm:h-9 px-1.5 sm:px-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] sm:text-xs font-medium transition-colors max-w-[68px] sm:max-w-[130px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <User className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="truncate">{customer.name}</span>
          </button>

          <button
            type="button"
            data-testid="header-hold-btn"
            onPointerDown={handleHoldPointerDown}
            onPointerUp={handleHoldPointerEnd}
            onPointerLeave={handleHoldPointerEnd}
            onPointerCancel={handleHoldPointerEnd}
            onContextMenu={(e) => {
              e.preventDefault();
              clearHoldTimer();
              onOpenBillsDrawer('held');
            }}
            onClick={handleHoldClick}
            title={
              shortcutHints?.holdBill
                ? `Hold current bill (${shortcutHints.holdBill}) · Long press: Held bills`
                : 'Tap: Hold bill · Long press: Held bills'
            }
            aria-label={`Hold bill (long press for ${heldCount} held bills)`}
            className="select-none flex items-center gap-1 h-8 sm:h-9 px-1.5 sm:px-2 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <PauseCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
            <span className="font-mono tabular-nums text-[11px] font-bold text-amber-950">
              {heldCount}
            </span>
          </button>

          <button
            type="button"
            data-testid="header-recent-btn"
            onClick={() => onOpenBillsDrawer('recent')}
            title={
              shortcutHints?.openRecentHeld
                ? `Recent / Held bills (${shortcutHints.openRecentHeld})`
                : 'Recent / Held bills'
            }
            aria-label={`Recent bills (${recentCount})`}
            className="flex items-center gap-1 h-8 sm:h-9 px-1.5 sm:px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-900">
              {recentCount}
            </span>
          </button>

          {onOpenShiftHandover && (
            <button
              type="button"
              data-testid="header-shift-handover-btn"
              onClick={onOpenShiftHandover}
              title="Shift Handover & Cash Drawer Summary"
              aria-label="Shift Handover & Cash Drawer"
              className="flex items-center justify-center h-8 w-8 sm:h-9 sm:w-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <ClipboardList className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
            </button>
          )}

          {/* Cashier with multiple businesses gets business switcher only; Admin gets Modules + Settings */}
          {isCashier ? (
            businesses && businesses.length > 1 && activeBusinessId && onSwitchBusiness ? (
              <select
                aria-label="Active business"
                data-testid="billing-business-select"
                value={activeBusinessId}
                onChange={(e) => onSwitchBusiness(e.target.value)}
                className="h-8 sm:h-9 px-2 rounded-lg border border-blue-200 bg-blue-50/70 text-xs font-bold text-blue-950 focus:outline-none max-w-[140px]"
              >
                {businesses.map((biz) => (
                  <option key={biz.businessId} value={biz.businessId}>
                    {biz.businessName}
                  </option>
                ))}
              </select>
            ) : null
          ) : (
            <>
              {/* Modules Dropdown */}
              <div className="relative" ref={modulesRef}>
                <button
                  type="button"
                  data-testid="header-modules-btn"
                  onClick={() => setModulesOpen((o) => !o)}
                  aria-expanded={modulesOpen}
                  aria-haspopup="menu"
                  title="Manage Products, Customers & Vendors"
                  aria-label="Open management modules menu"
                  className={`flex items-center justify-center gap-1 h-8 px-2 sm:h-9 sm:px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                    modulesOpen
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {visibleNavIds.includes('products') && pendingItemsCount > 0 && (
                    <span
                      data-testid="header-modules-pending-badge"
                      title={`${pendingItemsCount} pending inventory item(s)`}
                      className="min-w-[16px] h-[16px] px-1 rounded bg-amber-500 text-white font-mono text-[10px] font-bold inline-flex items-center justify-center"
                    >
                      {pendingItemsCount}
                    </span>
                  )}
                </button>

                {modulesOpen && (
                  <div
                    role="menu"
                    aria-label="KS Billing modules"
                    className="absolute right-0 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white shadow-xl py-1.5 z-50"
                  >
                    {businesses && businesses.length > 0 && activeBusinessId && onSwitchBusiness && (
                      <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/80">
                        <label
                          htmlFor="billing-menu-business-select"
                          className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                        >
                          Active Business / வணிகம்
                        </label>
                        <select
                          id="billing-menu-business-select"
                          data-testid="billing-business-select"
                          value={activeBusinessId}
                          onChange={(e) => {
                            onSwitchBusiness(e.target.value);
                            setModulesOpen(false);
                          }}
                          className="w-full h-8 px-2 rounded-lg border border-blue-200 bg-white text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          {businesses.map((biz) => (
                            <option key={biz.businessId} value={biz.businessId}>
                              {biz.businessName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="px-3 py-1.5 border-b border-slate-100">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Business Modules
                      </div>
                    </div>
                    {visibleNavIds.includes('products') && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="menu-products"
                        onClick={() => {
                          setModulesOpen(false);
                          onOpenWorkspace('products');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Package className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              Products &amp; Inventory
                            </span>
                            {pendingItemsCount > 0 && (
                              <span
                                data-testid="menu-products-pending-badge"
                                className="min-w-[18px] h-[18px] px-1 rounded bg-amber-500 text-white font-mono text-[10px] font-bold inline-flex items-center justify-center shrink-0"
                              >
                                {pendingItemsCount}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Purchase Bills, Pending Items, OCR, Stock
                          </div>
                        </div>
                      </button>
                    )}
                    {visibleNavIds.includes('quotations') && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="menu-quotations"
                        onClick={() => {
                          setModulesOpen(false);
                          onOpenWorkspace('quotations');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <FileText className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">Quotations</div>
                          <div className="text-[11px] text-slate-500">
                            Estimates, Edit &amp; Convert to Bill Draft
                          </div>
                        </div>
                      </button>
                    )}
                    {visibleNavIds.includes('kot') && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="menu-kot"
                        onClick={() => {
                          setModulesOpen(false);
                          onOpenWorkspace('kot');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <UtensilsCrossed className="w-4 h-4 text-orange-600 shrink-0" aria-hidden="true" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">Kitchen &amp; KOT Scheduler</div>
                          <div className="text-[11px] text-slate-500">
                            Multi-Display KDS, Batch Slots &amp; Plate Expo
                          </div>
                        </div>
                      </button>
                    )}
                    {visibleNavIds.includes('customers') && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="menu-customers"
                        onClick={() => {
                          setModulesOpen(false);
                          onOpenWorkspace('customers');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Users className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">Customer Directory</div>
                          <div className="text-[11px] text-slate-500">Profiles, Sales &amp; Customer Ledger</div>
                        </div>
                      </button>
                    )}
                    {visibleNavIds.includes('vendors') && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="menu-vendors"
                        onClick={() => {
                          setModulesOpen(false);
                          onOpenWorkspace('vendors');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Building2 className="w-4 h-4 text-indigo-700 shrink-0" aria-hidden="true" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">Vendor Directory</div>
                          <div className="text-[11px] text-slate-500">Suppliers, Purchases &amp; Payable</div>
                        </div>
                      </button>
                    )}
                    {visibleNavIds.includes('money_flow') && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="menu-money-flow"
                        onClick={() => {
                          setModulesOpen(false);
                          onOpenWorkspace('money_flow');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Wallet className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">Money Flow</div>
                          <div className="text-[11px] text-slate-500">
                            Cash/Bank Balances, Day Book &amp; Expenses
                          </div>
                        </div>
                      </button>
                    )}
                    {visibleNavIds.includes('partner') && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="menu-partner"
                        onClick={() => {
                          setModulesOpen(false);
                          onOpenWorkspace('partner');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <PieChart className="w-4 h-4 text-indigo-700 shrink-0" aria-hidden="true" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">
                            Partners &amp; Profit Sharing
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Capital, Share %, Partner Ledger &amp; Statements
                          </div>
                        </div>
                      </button>
                    )}
                    {visibleNavIds.includes('exports') && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="menu-exports"
                        onClick={() => {
                          setModulesOpen(false);
                          onOpenWorkspace('exports');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">
                            GST, E-Way, Tally &amp; Backup
                          </div>
                          <div className="text-[11px] text-slate-500">
                            GSTR-1/3B, E-Way/IRN, Tally XML &amp; JSON Backup
                          </div>
                        </div>
                      </button>
                    )}
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="menu-admin"
                      onClick={() => {
                        setModulesOpen(false);
                        onOpenAdminSettings();
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Settings className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900">Shop Settings</div>
                        <div className="text-[11px] text-slate-500">Printers, WhatsApp, PDF &amp; Docs</div>
                      </div>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                data-testid="header-admin-btn"
                onClick={onOpenAdminSettings}
                title="Shop Settings — Printers, WhatsApp, PDF"
                aria-label="Open Shop Settings"
                className="flex items-center justify-center h-8 w-8 sm:h-9 sm:w-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                <Settings className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
              </button>
            </>
          )}

          {onPrototypeLogin && (
            <div className="hidden 2xl:block">
              <PrototypeLoginSwitcher
                currentEmail={prototypeEmail}
                onSelectEmail={onPrototypeLogin}
                compact
              />
            </div>
          )}

          {onSignOut && (
            <button
              type="button"
              data-testid="header-signout-btn"
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="flex items-center justify-center h-8 w-8 sm:h-9 sm:w-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
            </button>
          )}

          <PWAInstallButton />
        </div>
      </div>
    </header>
  );
};

export const MobileModeSwitcher: React.FC<{
  mode: BillingMode;
  onModeChange: (mode: BillingMode) => void;
  allowedModes?: BillingMode[];
}> = ({ mode, onModeChange, allowedModes }) => {
  const visibleModes =
    allowedModes && allowedModes.length > 0
      ? MODES.filter((m) => allowedModes.includes(m.id))
      : MODES;
  return (
    <nav
      aria-label="Mobile billing modes"
      className="lg:hidden shrink-0 bg-white border border-slate-200 rounded-xl p-1 mb-1.5"
    >
      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${visibleModes.length}, minmax(0, 1fr))` }}
      >
        {visibleModes.map((m) => {
        const Icon = m.icon;
        const active = mode === m.id;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onModeChange(m.id)}
            aria-pressed={active}
            className={`flex items-center justify-center gap-1 h-8 px-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              active
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{m.shortLabel}</span>
          </button>
        );
      })}
      </div>
    </nav>
  );
};
