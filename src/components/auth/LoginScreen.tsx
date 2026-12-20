import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  ShieldCheck,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import {
  PROTOTYPE_LOGIN_ACCOUNTS,
  isEmailTestLoginEnabled,
  shouldShowPrototypeLogins,
} from '../../auth/authzProvider';
import { normalizeEmail } from '../../utils/licenceLogic';
import { AuthSession, LoginResolution } from '../../types/platform';

interface PrototypeLoginSwitcherProps {
  currentEmail?: string | null;
  onSelectEmail: (email: string, displayName?: string) => void;
  compact?: boolean;
}

export const PrototypeLoginSwitcher: React.FC<PrototypeLoginSwitcherProps> = ({
  currentEmail,
  onSelectEmail,
  compact = false,
}) => {
  const enabled = shouldShowPrototypeLogins({
    DEV: import.meta.env?.DEV,
    VITE_ENABLE_PROTOTYPE_LOGINS: import.meta.env?.VITE_ENABLE_PROTOTYPE_LOGINS,
  });
  if (!enabled) return null;

  if (compact) {
    return (
      <div
        data-testid="prototype-login-switcher"
        className="flex items-center gap-1.5 h-8 px-2 rounded-lg border border-amber-300 bg-amber-50/90"
      >
        <KeyRound className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
        <label htmlFor="prototype-login-select" className="sr-only">
          Prototype login switcher
        </label>
        <select
          id="prototype-login-select"
          data-testid="prototype-login-select"
          value={currentEmail ?? ''}
          onChange={(e) => {
            if (e.target.value) {
              const found = PROTOTYPE_LOGIN_ACCOUNTS.find((a) => a.email === e.target.value);
              onSelectEmail(e.target.value, found?.label);
            }
          }}
          className="bg-transparent text-[11px] font-semibold text-amber-950 focus:outline-none cursor-pointer max-w-[165px] truncate"
        >
          {PROTOTYPE_LOGIN_ACCOUNTS.map((acc) => (
            <option key={acc.email} value={acc.email}>
              {acc.label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <div
      data-testid="prototype-login-switcher"
      className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
          <KeyRound className="w-4 h-4 text-amber-700" aria-hidden="true" />
          <span>Prototype Quick Logins (DEV / Testing Only)</span>
        </div>
        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-amber-200/70 text-amber-950">
          Prototype
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {PROTOTYPE_LOGIN_ACCOUNTS.map((acc) => (
          <button
            key={acc.email}
            type="button"
            data-testid={`proto-login-${acc.roleLabel.replace(/[^a-z0-9]/gi, '_')}`}
            onClick={() => onSelectEmail(acc.email, acc.label)}
            className="text-left p-2.5 rounded-lg border border-amber-200/80 bg-white hover:border-blue-400 hover:bg-blue-50/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900">{acc.label}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                {acc.roleLabel}
              </span>
            </div>
            <div className="text-[11px] font-mono text-blue-700 mt-0.5 truncate">{acc.email}</div>
            <div className="text-[10.5px] text-slate-500 mt-0.5">{acc.description}</div>
          </button>
        ))}
      </div>
    </div>
  );
};

interface LoginScreenProps {
  deniedResolution: Extract<LoginResolution, { authorized: false }> | null;
  authBusy: boolean;
  authError: string | null;
  onGoogleLogin: () => void;
  onEmailTestLogin: (email: string) => void;
  onPrototypeLogin: (email: string, displayName?: string) => void;
  onKotStaffLogin?: (
    identifier: string,
    pinOrPassword: string,
    shopEmail?: string,
  ) => { ok: boolean; error?: string };
  onSignOut: () => void;
  /** Optional override for deterministic UI testing outside Vite */
  emailTestLoginEnabledOverride?: boolean;
  prototypeLoginsEnabledOverride?: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  deniedResolution,
  authBusy,
  authError,
  onGoogleLogin,
  onEmailTestLogin,
  onPrototypeLogin,
  onKotStaffLogin,
  onSignOut,
  emailTestLoginEnabledOverride,
  prototypeLoginsEnabledOverride,
}) => {
  const [testEmail, setTestEmail] = useState('');
  const [staffShopEmailInput, setStaffShopEmailInput] = useState('');
  const [staffIdInput, setStaffIdInput] = useState('');
  const [staffPinInput, setStaffPinInput] = useState('');
  const [staffLoginError, setStaffLoginError] = useState<string | null>(null);
  const showEmailTestLogin = useMemo(
    () =>
      emailTestLoginEnabledOverride !== undefined
        ? emailTestLoginEnabledOverride
        : isEmailTestLoginEnabled({
            DEV: import.meta.env?.DEV,
            VITE_ENABLE_EMAIL_TEST_LOGIN: import.meta.env?.VITE_ENABLE_EMAIL_TEST_LOGIN,
            VITE_PRODUCTION_HOSTS: import.meta.env?.VITE_PRODUCTION_HOSTS,
          }),
    [emailTestLoginEnabledOverride],
  );
  const showPrototype =
    prototypeLoginsEnabledOverride !== undefined
      ? prototypeLoginsEnabledOverride
      : shouldShowPrototypeLogins({
          DEV: import.meta.env?.DEV,
          VITE_ENABLE_PROTOTYPE_LOGINS: import.meta.env?.VITE_ENABLE_PROTOTYPE_LOGINS,
        });

  if (deniedResolution) {
    return (
      <div
        data-testid="no-active-licence-screen"
        className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md bg-white border border-rose-200 rounded-2xl shadow-lg p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                No active licence found. Contact KS Billing
              </h1>
              <p className="text-xs text-slate-600 mt-1">
                Signed-in Google account{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {deniedResolution.email || '(no email)'}
                </span>{' '}
                is not linked to any active store licence or KS Billing role.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
            Ask the KS Billing team to add your Gmail ID under your store&apos;s users or create a
            store licence in the Company Console.
          </div>

          <button
            type="button"
            data-testid="no-licence-signout-btn"
            onClick={onSignOut}
            className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="login-screen"
      className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
        <div className="p-6 sm:p-8 border-b border-slate-100 bg-slate-900 text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-extrabold text-sm">
              KS
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight">KS Billing Platform</h1>
              <p className="text-xs text-slate-300">
                Company Console · Multi-Store Owner Reports · Shop Billing POS
              </p>
            </div>
          </div>
          <Store className="w-7 h-7 text-slate-400 hidden sm:block" aria-hidden="true" />
        </div>

        <div className="p-6 sm:p-8 space-y-5">
          {authError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
            >
              {authError}
            </div>
          )}

          <div
            className={`grid grid-cols-1 gap-4 items-stretch ${
              showEmailTestLogin ? 'md:grid-cols-2' : ''
            }`}
          >
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 flex flex-col justify-between space-y-3">
              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-900">Google Account Sign-In</div>
                <p className="text-[11px] text-slate-500">
                  Sign in with your verified Google account linked to your store licence.
                </p>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  data-testid="google-signin-btn"
                  disabled={authBusy}
                  onClick={onGoogleLogin}
                  className="w-full h-11 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  <span>{authBusy ? 'Signing in with Google...' : 'Sign in with Google'}</span>
                </button>
                <p className="text-[11px] text-slate-500 text-center flex items-center justify-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>
                    Strict role verification: unassigned Gmail IDs receive no store access.
                  </span>
                </p>
              </div>
            </div>

            {showEmailTestLogin && (
              <div
                data-testid="email-test-login-box"
                className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2">
                  <div
                    role="alert"
                    data-testid="email-test-login-banner"
                    className="rounded-lg bg-amber-200/80 border border-amber-300 px-2.5 py-1.5 text-[11px] font-bold text-amber-950 flex items-center gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
                    <span>TEST MODE - no password. Remove before real customers.</span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
                    <span>Email test login</span>
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const normalized = normalizeEmail(testEmail);
                    if (normalized) onEmailTestLogin(normalized);
                  }}
                  className="space-y-2"
                >
                  <label htmlFor="email-test-login-input" className="sr-only">
                    Test email address
                  </label>
                  <input
                    id="email-test-login-input"
                    type="email"
                    data-testid="email-test-login-input"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="Enter email (e.g. anitha.admin@gmail.com)"
                    className="w-full h-10 px-3 rounded-lg border border-amber-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="email-test-login-submit"
                    className="w-full h-10 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Login
                  </button>
                </form>
              </div>
            )}
          </div>

          {showPrototype && (
            <PrototypeLoginSwitcher onSelectEmail={onPrototypeLogin} />
          )}

          {onKotStaffLogin && (
            <div
              data-testid="kot-local-staff-login-box"
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <UtensilsCrossed className="w-3.5 h-3.5 text-orange-600" aria-hidden="true" />
                  <span>Table Servant &amp; Kitchen Master Login</span>
                </div>
                <span className="text-[10px] font-mono text-slate-500">Local Sub-Account PIN</span>
              </div>
              {staffLoginError && (
                <div
                  role="alert"
                  data-testid="kot-staff-login-error"
                  className="text-xs text-rose-700 font-semibold"
                >
                  {staffLoginError}
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = onKotStaffLogin(
                    staffIdInput,
                    staffPinInput,
                    staffShopEmailInput.trim() || undefined,
                  );
                  if (!res.ok) {
                    setStaffLoginError(res.error || 'Invalid Staff Name or PIN.');
                  } else {
                    setStaffLoginError(null);
                    setStaffIdInput('');
                    setStaffPinInput('');
                  }
                }}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2"
              >
                <input
                  type="email"
                  data-testid="kot-staff-shop-email-input"
                  value={staffShopEmailInput}
                  onChange={(e) => setStaffShopEmailInput(e.target.value)}
                  placeholder="Shop Email (optional scope)"
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <input
                  type="text"
                  data-testid="kot-staff-id-input"
                  value={staffIdInput}
                  onChange={(e) => setStaffIdInput(e.target.value)}
                  placeholder="Name / Username (e.g. servant1)"
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <input
                  type="password"
                  data-testid="kot-staff-pin-input"
                  value={staffPinInput}
                  onChange={(e) => setStaffPinInput(e.target.value)}
                  placeholder="Password / PIN"
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
                <button
                  type="submit"
                  data-testid="kot-staff-login-btn"
                  className="h-9 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Staff Sign In
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export interface SignedInBadgeProps {
  session: AuthSession;
  onSignOut: () => void;
}
