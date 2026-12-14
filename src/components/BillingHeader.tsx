import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Calculator,
  Clock,
  Grid2x2,
  LayoutGrid,
  Mic,
  Network,
  Package,
  PauseCircle,
  ScanBarcode,
  Settings,
  TableProperties,
  User,
  Users,
  ChevronDown,
} from 'lucide-react';
import { BusinessInvoiceConfig } from '../types/adminSettings';
import { BillingMode, Customer } from '../types/billing';
import { PWAInstallButton } from './PWAInstallButton';
import { WorkspaceView } from './WorkspaceShell';

import { ShortcutActionId } from '../utils/desktopShortcuts';

interface BillingHeaderProps {
  mode: BillingMode;
  onModeChange: (mode: BillingMode) => void;
  customer: Customer;
  onOpenCustomerModal: () => void;
  heldCount: number;
  recentCount: number;
  onHoldCurrentBill: () => void;
  onOpenBillsDrawer: (tab: 'held' | 'recent') => void;
  onOpenAdminSettings: () => void;
  onOpenWorkspace: (view: Exclude<WorkspaceView, 'billing'>) => void;
  onOpenVoiceBilling: () => void;
  businesses?: BusinessInvoiceConfig[];
  activeBusinessId?: string;
  onSwitchBusiness?: (businessId: string) => void;
  pendingItemsCount?: number;
  shortcutHints?: Partial<Record<ShortcutActionId, string>>;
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
  customer,
  onOpenCustomerModal,
  heldCount,
  recentCount,
  onHoldCurrentBill,
  onOpenBillsDrawer,
  onOpenAdminSettings,
  onOpenWorkspace,
  onOpenVoiceBilling,
  businesses,
  activeBusinessId,
  onSwitchBusiness,
  pendingItemsCount = 0,
  shortcutHints,
}) => {
  const holdTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef<boolean>(false);
  const [modulesOpen, setModulesOpen] = useState(false);
  const modulesRef = useRef<HTMLDivElement | null>(null);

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
        {/* KS Logo */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-xs sm:text-sm tracking-tight"
            aria-hidden="true"
          >
            KS
          </div>
          <span className="font-bold text-xs sm:text-lg tracking-tight text-slate-900 whitespace-nowrap">
            KS Billing
          </span>
        </div>

        {/* Desktop Mode Switcher */}
        <nav
          aria-label="Billing modes"
          className="hidden lg:flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/70"
        >
          {MODES.map((m) => {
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
                className={`flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                  active
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Controls: Voice Mic, Customer, Hold, Recent, Modules, Admin */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 min-w-0">
          <button
            type="button"
            data-testid="header-voice-btn"
            onClick={onOpenVoiceBilling}
            title="Voice Billing (Tamil · English · Tanglish)"
            aria-label="Open Voice Billing microphone"
            className="flex items-center justify-center gap-1 h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Voice</span>
          </button>

          <button
            type="button"
            onClick={onOpenCustomerModal}
            title={
              shortcutHints?.openCustomer
                ? `Customer entry (${shortcutHints.openCustomer})`
                : 'Customer entry'
            }
            aria-label={`Customer entry, currently ${customer.name}`}
            className="flex items-center gap-1 h-8 sm:h-9 px-1.5 sm:px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] sm:text-xs font-medium transition-colors max-w-[66px] sm:max-w-[165px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <User className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="truncate">{customer.name}</span>
            <ChevronDown className="hidden sm:inline w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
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
                ? `Hold current bill (${shortcutHints.holdBill}) · Long press: Open held bills`
                : 'Tap: Hold current bill · Long press: Open held bills'
            }
            aria-label={`Hold bill (long press for ${heldCount} held bills)`}
            className="select-none flex items-center gap-1 h-8 sm:h-9 px-1.5 sm:px-2.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <PauseCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Hold</span>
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
            className="flex items-center gap-1 h-8 sm:h-9 px-1.5 sm:px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="hidden xl:inline">Recent Bills</span>
            <span className="hidden sm:inline xl:hidden">Recent</span>
            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-900">
              {recentCount}
            </span>
          </button>

          {/* Modules Dropdown */}
          <div className="relative" ref={modulesRef}>
            <button
              type="button"
              data-testid="header-modules-btn"
              onClick={() => setModulesOpen((o) => !o)}
              aria-expanded={modulesOpen}
              aria-haspopup="menu"
              title="Manage Products, Customers, Vendors & Hybrid Sync"
              aria-label="Open management modules menu"
              className={`flex items-center justify-center gap-1 h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                modulesOpen
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">Modules</span>
              {pendingItemsCount > 0 && (
                <span
                  data-testid="header-modules-pending-badge"
                  title={`${pendingItemsCount} pending inventory item(s)`}
                  className="min-w-[16px] h-[16px] px-1 rounded bg-amber-500 text-white font-mono text-[10px] font-bold inline-flex items-center justify-center"
                >
                  {pendingItemsCount}
                </span>
              )}
              <ChevronDown className="hidden sm:inline w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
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
                <button
                  type="button"
                  role="menuitem"
                  data-testid="menu-hybrid"
                  onClick={() => {
                    setModulesOpen(false);
                    onOpenWorkspace('hybrid');
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                >
                  <Network className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Hybrid &amp; Device Sync</div>
                    <div className="text-[11px] text-slate-500">LAN Server, Offline Queue &amp; Conflicts</div>
                  </div>
                </button>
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
                    <div className="text-xs font-semibold text-slate-900">Invoice &amp; Device Settings</div>
                    <div className="text-[11px] text-slate-500">Templates, Printers, WhatsApp, PDF</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="header-admin-btn"
            onClick={onOpenAdminSettings}
            title="Admin Panel — Invoice & Device Settings"
            aria-label="Open Admin Panel — Invoice and Device Settings"
            className="flex items-center justify-center gap-1 h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <Settings className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
            <span className="hidden xl:inline">Admin</span>
          </button>

          <PWAInstallButton />
        </div>
      </div>
    </header>
  );
};

export const MobileModeSwitcher: React.FC<{
  mode: BillingMode;
  onModeChange: (mode: BillingMode) => void;
}> = ({ mode, onModeChange }) => (
  <nav
    aria-label="Mobile billing modes"
    className="lg:hidden bg-white border border-slate-200 rounded-xl p-1 mb-2"
  >
    <div className="grid grid-cols-4 gap-1">
      {MODES.map((m) => {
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
