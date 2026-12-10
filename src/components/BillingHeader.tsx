import React, { useRef } from 'react';
import {
  Calculator,
  Clock,
  Grid2x2,
  PauseCircle,
  ScanBarcode,
  Settings,
  TableProperties,
  User,
  ChevronDown,
} from 'lucide-react';
import { BillingMode, Customer } from '../types/billing';
import { PWAInstallButton } from './PWAInstallButton';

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
}) => {
  const holdTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef<boolean>(false);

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
      <div className="max-w-[1600px] mx-auto px-2.5 sm:px-5 h-11 sm:h-14 flex items-center justify-between gap-1.5 sm:gap-4">
        {/* KS Logo */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-xs sm:text-sm tracking-tight"
            aria-hidden="true"
          >
            KS
          </div>
          <span className="font-bold text-sm sm:text-lg tracking-tight text-slate-900 whitespace-nowrap">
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

        {/* Right Controls: Customer, Hold (Tap = Hold, Long Press = List), Recent Bills */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 min-w-0">
          <button
            type="button"
            onClick={onOpenCustomerModal}
            aria-label={`Customer entry, currently ${customer.name}`}
            className="flex items-center gap-1 h-8 sm:h-9 px-2 sm:px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] sm:text-xs font-medium transition-colors max-w-[92px] sm:max-w-[180px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <User className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="truncate">{customer.name}</span>
            <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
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
            title="Tap: Hold current bill · Long press: Open held bills"
            aria-label={`Hold bill (long press for ${heldCount} held bills)`}
            className="select-none flex items-center gap-1 h-8 sm:h-9 px-2 sm:px-2.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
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
            aria-label={`Recent bills (${recentCount})`}
            className="flex items-center gap-1 h-8 sm:h-9 px-2 sm:px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline lg:hidden xl:inline">Recent Bills</span>
            <span className="hidden lg:inline xl:hidden">Recent</span>
            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-900">
              {recentCount}
            </span>
          </button>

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
