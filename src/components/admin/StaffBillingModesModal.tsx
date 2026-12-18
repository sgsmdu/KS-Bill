import React, { useState } from 'react';
import { Check, SlidersHorizontal, Users, X } from 'lucide-react';
import { BillingMode } from '../../types/billing';
import { StoreRecord, StoreUser } from '../../types/platform';
import { ALL_BILLING_MODES, getAllowedBillingModesForUser } from '../../utils/shopGating';

interface StaffBillingModesModalProps {
  isOpen: boolean;
  store: StoreRecord;
  onClose: () => void;
  onSaveUsers: (nextUsers: StoreUser[]) => void;
}

const MODE_LABELS: Record<BillingMode, string> = {
  normal: 'Normal',
  scan: 'Scan',
  touch: 'Touch',
  machine: 'Numeric / Machine',
};

export const StaffBillingModesModal: React.FC<StaffBillingModesModalProps> = ({
  isOpen,
  store,
  onClose,
  onSaveUsers,
}) => {
  const [draftUsers, setDraftUsers] = useState<StoreUser[]>(() =>
    JSON.parse(JSON.stringify(store.users)),
  );

  if (!isOpen) return null;

  const toggleUserMode = (userId: string, mode: BillingMode) => {
    setDraftUsers((prev) =>
      prev.map((u) => {
        if (u.id !== userId) return u;
        const curr = getAllowedBillingModesForUser(u);
        const has = curr.includes(mode);
        if (has && curr.length <= 1) return u;
        const nextModes = has ? curr.filter((m) => m !== mode) : [...curr, mode];
        const nextDefault =
          u.defaultBillingMode && nextModes.includes(u.defaultBillingMode)
            ? u.defaultBillingMode
            : nextModes[0];
        return {
          ...u,
          allowedBillingModes: nextModes,
          defaultBillingMode: nextDefault,
        };
      }),
    );
  };

  const setDefaultMode = (userId: string, mode: BillingMode) => {
    setDraftUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, defaultBillingMode: mode } : u)),
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="staff-billing-modes-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl text-xs">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Staff Billing Mode Preferences — {store.companyName}
              </h2>
              <p className="text-[11px] text-slate-500">
                All 4 modes (Normal, Scan, Touch, Numeric/Machine) are freely available on every
                plan. Restrict a user&apos;s modes here only to keep their counter screen simple.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-3">
          {draftUsers.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-slate-600">
              No store staff users configured yet.
            </div>
          ) : (
            draftUsers.map((u) => {
              const userModes = getAllowedBillingModesForUser(u);
              return (
                <div
                  key={u.id}
                  data-testid={`staff-mode-row-${u.id}`}
                  className="border border-slate-200 rounded-xl p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900">{u.name}</span>
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] uppercase font-mono">
                        {u.role}
                      </span>
                      <div className="text-[11px] font-mono text-slate-500">{u.email}</div>
                    </div>

                    <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                      <span>Default:</span>
                      <select
                        value={
                          u.defaultBillingMode && userModes.includes(u.defaultBillingMode)
                            ? u.defaultBillingMode
                            : userModes[0]
                        }
                        onChange={(e) => setDefaultMode(u.id, e.target.value as BillingMode)}
                        className="h-8 px-2 rounded-lg border border-slate-300 bg-white font-semibold"
                      >
                        {userModes.map((m) => (
                          <option key={m} value={m}>
                            {MODE_LABELS[m]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ALL_BILLING_MODES.map((m) => {
                      const checked = userModes.includes(m);
                      return (
                        <label
                          key={m}
                          className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer ${
                            checked
                              ? 'border-blue-300 bg-blue-50/70 text-blue-950 font-semibold'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleUserMode(u.id, m)}
                          />
                          <span>{MODE_LABELS[m]}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-lg border border-slate-300 bg-white font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="staff-modes-save-btn"
            onClick={() => {
              onSaveUsers(draftUsers);
              onClose();
            }}
            className="h-8 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Save Staff Modes</span>
          </button>
        </div>
      </div>
    </div>
  );
};
