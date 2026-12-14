import React from 'react';
import {
  ArrowLeft,
  Building2,
  Network,
  Package,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { BusinessInvoiceConfig } from '../types/adminSettings';
import { UserRole } from '../types/directory';
import { ROLE_PERMISSIONS } from '../utils/directoryLogic';

export type WorkspaceView = 'billing' | 'products' | 'customers' | 'vendors' | 'hybrid' | 'admin';

interface WorkspaceShellProps {
  activeView: Exclude<WorkspaceView, 'billing' | 'admin'>;
  userRole: UserRole;
  onUserRoleChange: (role: UserRole) => void;
  onNavigate: (view: WorkspaceView) => void;
  businesses?: BusinessInvoiceConfig[];
  activeBusinessId?: string;
  onSwitchBusiness?: (businessId: string) => void;
  pendingItemsCount?: number;
  children: React.ReactNode;
}

const NAV_ITEMS: {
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
    id: 'hybrid',
    label: 'Hybrid & Sync',
    shortLabel: 'Sync',
    testId: 'nav-hybrid',
    icon: Network,
  },
  {
    id: 'admin',
    label: 'Invoice & Device Settings',
    shortLabel: 'Settings',
    testId: 'nav-admin',
    icon: Settings,
  },
];

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeView,
  userRole,
  onUserRoleChange,
  onNavigate,
  businesses,
  activeBusinessId,
  onSwitchBusiness,
  pendingItemsCount = 0,
  children,
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900 overflow-x-clip">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-5 h-12 sm:h-14 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Back to Billing + Brand */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              data-testid="workspace-back-to-billing"
              onClick={() => onNavigate('billing')}
              className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Billing</span>
            </button>

            <div className="hidden sm:flex items-center gap-2 shrink-0">
              <div
                className="w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-xs tracking-tight shrink-0"
                aria-hidden="true"
              >
                KS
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
            {NAV_ITEMS.map((item) => {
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

          {/* Right: Business Switcher + Active Role Selector */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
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
              <label htmlFor="workspace-role-select" className="sr-only">
                Active staff role
              </label>
              <select
                id="workspace-role-select"
                data-testid="role-selector"
                value={userRole}
                onChange={(e) => onUserRoleChange(e.target.value as UserRole)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer pr-1"
              >
                {(Object.keys(ROLE_PERMISSIONS) as UserRole[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_PERMISSIONS[r].label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Mobile / Tablet Module Bar */}
        <div className="lg:hidden border-t border-slate-100 bg-white px-2 py-1.5">
          <div className="flex sm:grid sm:grid-cols-5 items-center gap-1.5 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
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
