import React from 'react';
import {
  ArrowLeft,
  Building2,
  FileSpreadsheet,
  FileText,
  LogOut,
  Package,
  PieChart,
  Settings,
  ShieldCheck,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { BusinessInvoiceConfig } from '../types/adminSettings';
import { AddonId, AuthSessionSource, PlatformRole } from '../types/platform';
import {
  ShopPlanBannerInfo,
  ShopWorkspaceView,
  getVisibleShopNavIds,
} from '../utils/shopGating';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export type WorkspaceView = ShopWorkspaceView;

interface WorkspaceShellProps {
  activeView: Exclude<WorkspaceView, 'billing' | 'admin'>;
  platformRole: PlatformRole;
  authSource?: AuthSessionSource;
  actorEmail?: string;
  enabledAddons: AddonId[];
  planBanner?: ShopPlanBannerInfo;
  onNavigate: (view: WorkspaceView) => void;
  onSwitchToConsole?: () => void;
  onSwitchToOwnerView?: () => void;
  onSignOut?: () => void;
  businesses?: BusinessInvoiceConfig[];
  activeBusinessId?: string;
  onSwitchBusiness?: (businessId: string) => void;
  pendingItemsCount?: number;
  children: React.ReactNode;
}

const ALL_NAV_ITEMS: {
  id: Exclude<WorkspaceView, 'billing'>;
  label: string;
  shortLabel: string;
  testId: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'products',
    label: 'Products & Inventory',
    shortLabel: 'Products',
    testId: 'nav-products',
    icon: Package,
  },
  {
    id: 'quotations',
    label: 'Quotations',
    shortLabel: 'Quotes',
    testId: 'nav-quotations',
    icon: FileText,
  },
  {
    id: 'kot',
    label: 'Kitchen & KOT',
    shortLabel: 'KOT',
    testId: 'nav-kot',
    icon: UtensilsCrossed,
  },
  {
    id: 'customers',
    label: 'Customer Directory',
    shortLabel: 'Customers',
    testId: 'nav-customers',
    icon: Users,
  },
  {
    id: 'vendors',
    label: 'Vendor Directory',
    shortLabel: 'Vendors',
    testId: 'nav-vendors',
    icon: Building2,
  },
  {
    id: 'money_flow',
    label: 'Money Flow',
    shortLabel: 'Money Flow',
    testId: 'nav-money-flow',
    icon: Wallet,
  },
  {
    id: 'partner',
    label: 'Partners & Profit',
    shortLabel: 'Partners',
    testId: 'nav-partner',
    icon: PieChart,
  },
  {
    id: 'exports',
    label: 'Exports & Backup',
    shortLabel: 'Exports',
    testId: 'nav-exports',
    icon: FileSpreadsheet,
  },
  {
    id: 'admin',
    label: 'Shop Settings',
    shortLabel: 'Settings',
    testId: 'nav-admin',
    icon: Settings,
  },
];

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeView,
  platformRole,
  authSource,
  enabledAddons,
  planBanner,
  onNavigate,
  onSwitchToConsole,
  onSwitchToOwnerView,
  onSignOut,
  businesses,
  activeBusinessId,
  onSwitchBusiness,
  pendingItemsCount = 0,
  children,
}) => {
  const isOnline = useOnlineStatus();
  const visibleIds = getVisibleShopNavIds(platformRole, enabledAddons);
  const navItems = ALL_NAV_ITEMS.filter((item) => visibleIds.includes(item.id));

  const badgeToneClass =
    planBanner?.tone === 'rose'
      ? 'bg-rose-50 text-rose-800 border-rose-200'
      : planBanner?.tone === 'amber'
        ? 'bg-amber-50 text-amber-900 border-amber-200'
        : planBanner?.tone === 'blue'
          ? 'bg-blue-50 text-blue-800 border-blue-200'
          : 'bg-emerald-50 text-emerald-800 border-emerald-200';
  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900 overflow-x-clip">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1600px] mx-auto px-2.5 sm:px-5 min-h-12 sm:min-h-14 py-1 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3">
          {/* Left: Back to Billing + Brand */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
            <button
              type="button"
              data-testid="workspace-back-to-billing"
              onClick={() => onNavigate('billing')}
              className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Billing</span>
            </button>

            <div className="hidden sm:flex items-center gap-2 shrink-0">
              <div
                className="relative w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-xs tracking-tight shrink-0"
                title={isOnline ? 'Online' : 'Offline'}
              >
                <span aria-hidden="true">KS</span>
                <span
                  data-testid="workspace-online-dot"
                  aria-label={isOnline ? 'Online' : 'Offline'}
                  className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border-2 border-white ${
                    isOnline ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                />
              </div>
              <span className="font-bold text-sm sm:text-base tracking-tight text-slate-900 whitespace-nowrap">
                KS Billing
              </span>
            </div>
          </div>

          {/* Center: Desktop Module Navigation */}
          <nav
            aria-label="Management modules"
            className="hidden lg:flex items-center gap-0.5 xl:gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/70"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={item.testId}
                  onClick={() => onNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-2 xl:px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="xl:hidden">{item.shortLabel}</span>
                  <span className="hidden xl:inline">{item.label}</span>
                  {item.id === 'products' && pendingItemsCount > 0 && (
                    <span
                      data-testid="nav-products-pending-badge"
                      title={`${pendingItemsCount} pending setup item(s)`}
                      className="min-w-[18px] h-[18px] px-1 rounded-md bg-amber-500 text-white font-mono text-[10px] font-bold inline-flex items-center justify-center"
                    >
                      {pendingItemsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right: Super Admin Toggle + Plan Status + Business Switcher + Role + Sign out */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0 flex-wrap justify-end">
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
                data-testid="workspace-plan-badge"
                className={`hidden md:inline-flex items-center h-8 px-2.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${badgeToneClass}`}
              >
                {planBanner.label}
              </span>
            )}

            {businesses && businesses.length > 0 && activeBusinessId && onSwitchBusiness && (
              <div className="flex items-center gap-1 h-8 sm:h-9 px-2 rounded-lg border border-blue-200 bg-blue-50/70 min-w-0">
                <Building2 className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                <select
                  aria-label="Active business"
                  data-testid="workspace-business-select"
                  value={activeBusinessId}
                  onChange={(e) => onSwitchBusiness(e.target.value)}
                  className="bg-transparent text-[11px] sm:text-xs font-bold text-blue-950 focus:outline-none cursor-pointer max-w-[115px] sm:max-w-[175px] truncate"
                >
                  {businesses.map((biz) => (
                    <option key={biz.businessId} value={biz.businessId}>
                      {biz.businessName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="hidden sm:flex items-center gap-1.5 h-8 sm:h-9 px-2 sm:px-2.5 rounded-lg border border-slate-200 bg-slate-50">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
              <span className="text-xs font-semibold text-slate-800 capitalize">
                {platformRole.replace('_', ' ')}
              </span>
            </div>

            {onSignOut && (
              <button
                type="button"
                data-testid="workspace-signout-btn"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="shrink-0 h-8 sm:h-9 px-2 sm:px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">Sign out</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile / Tablet Module Bar */}
        <div className="lg:hidden border-t border-slate-100 bg-white px-2 py-1.5">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`${item.testId}-mobile`}
                  onClick={() => onNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center justify-center gap-1.5 h-8 px-2.5 sm:px-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.shortLabel}</span>
                  {item.id === 'products' && pendingItemsCount > 0 && (
                    <span
                      data-testid="nav-products-pending-badge-mobile"
                      className="min-w-[16px] h-[16px] px-1 rounded bg-amber-500 text-white font-mono text-[10px] font-bold inline-flex items-center justify-center shrink-0"
                    >
                      {pendingItemsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-5 py-4 sm:py-5">
        {children}
      </main>
    </div>
  );
};
