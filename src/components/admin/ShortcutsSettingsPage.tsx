import React, { useEffect, useState } from 'react';
import { AlertTriangle, Info, Keyboard, RotateCcw } from 'lucide-react';
import {
  DesktopShortcutsMap,
  SHORTCUT_ACTIONS,
  ShortcutActionId,
  extractBindingFromKeyboardEvent,
  formatShortcutCombo,
  getDefaultDesktopShortcuts,
  isModifierOnlyCode,
  validateShortcutCandidate,
} from '../../utils/desktopShortcuts';

interface ShortcutsSettingsPageProps {
  shortcuts: DesktopShortcutsMap;
  onChangeShortcuts: (next: DesktopShortcutsMap) => void;
}

export const ShortcutsSettingsPage: React.FC<ShortcutsSettingsPageProps> = ({
  shortcuts,
  onChangeShortcuts,
}) => {
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);

  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '');

  useEffect(() => {
    if (!recordingId) return;

    const handleCapture = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        setRecordingId(null);
        setConflictMsg(null);
        return;
      }

      if (isModifierOnlyCode(e.code)) {
        return;
      }

      const candidate = extractBindingFromKeyboardEvent(e);
      const check = validateShortcutCandidate({
        actionId: recordingId,
        candidate,
        currentMap: shortcuts,
      });

      if (!check.valid) {
        setConflictMsg(check.message || 'Shortcut conflict detected.');
        return;
      }

      const updated: DesktopShortcutsMap = {
        ...shortcuts,
        [recordingId]: candidate,
      };
      onChangeShortcuts(updated);
      setRecordingId(null);
      setConflictMsg(null);
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [recordingId, shortcuts, onChangeShortcuts]);

  const handleResetOne = (actionId: ShortcutActionId) => {
    const defaults = getDefaultDesktopShortcuts();
    const check = validateShortcutCandidate({
      actionId,
      candidate: defaults[actionId],
      currentMap: shortcuts,
    });
    if (!check.valid && check.conflictType === 'duplicate') {
      setConflictMsg(
        `Cannot reset "${actionId}" to default because ${formatShortcutCombo(defaults[actionId], isMac)} is currently assigned to another action. Use "Reset All to Defaults" or rebind the other action first.`,
      );
      return;
    }
    onChangeShortcuts({
      ...shortcuts,
      [actionId]: defaults[actionId],
    });
    setConflictMsg(null);
  };

  const handleResetAll = () => {
    onChangeShortcuts(getDefaultDesktopShortcuts());
    setRecordingId(null);
    setConflictMsg(null);
  };

  return (
    <div data-testid="admin-shortcuts-page" className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-blue-700" aria-hidden="true" />
              <span>Desktop Keyboard Shortcuts / விசைப்பலகை குறுக்குவழிகள்</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Stored per device for desktop &amp; POS keyboards (hidden on mobile/touch screens).
              Shortcuts use physical key positions (<code className="font-mono">event.code</code>)
              so they work even when typing in Tamil or other keyboard layouts.
            </p>
          </div>
          <button
            type="button"
            data-testid="shortcuts-reset-all-btn"
            onClick={handleResetAll}
            className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset All to Defaults</span>
          </button>
        </div>

        {/* Browser reservation note (Firefox Alt+letter, macOS Option=Alt, "/" quick focus) */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-950 flex items-start gap-2">
          <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p>
              <strong>Note:</strong> Some browsers (for example <strong>Firefox</strong> on Windows/Linux)
              may reserve certain <code className="font-mono">Alt+letter</code> combinations for browser
              menus. If a combo opens a browser menu, click <strong>Record</strong> below to assign a
              different combo (such as <code className="font-mono">Alt+Shift+letter</code> or{' '}
              <code className="font-mono">F2–F10</code>).
            </p>
            <p className="text-[11px] text-blue-900/90">
              On macOS, <code className="font-mono">Option</code> acts as{' '}
              <code className="font-mono">Alt</code>. Pressing{' '}
              <code className="font-mono">/</code> anytime no text box is focused jumps straight to
              Search.
            </p>
          </div>
        </div>

        {conflictMsg && (
          <div
            role="alert"
            data-testid="shortcut-conflict-banner"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{conflictMsg}</span>
          </div>
        )}

        {/* Shortcut Action Rows */}
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {SHORTCUT_ACTIONS.map((action) => {
            const binding = shortcuts[action.id];
            const isRecording = recordingId === action.id;
            const comboLabel = formatShortcutCombo(binding, isMac);

            return (
              <div
                key={action.id}
                data-testid={`shortcut-row-${action.id}`}
                className={`px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 ${
                  isRecording ? 'bg-blue-50/80' : 'bg-white'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900">
                    {action.label}{' '}
                    <span className="font-normal text-slate-500">· {action.tamilLabel}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{action.description}</div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <kbd
                    data-testid={`shortcut-badge-${action.id}`}
                    className={`min-w-[82px] text-center px-2.5 py-1 rounded-lg border font-mono text-xs font-bold ${
                      isRecording
                        ? 'border-blue-600 bg-blue-700 text-white animate-pulse'
                        : 'border-slate-300 bg-slate-50 text-slate-900'
                    }`}
                  >
                    {isRecording ? 'Press keys…' : comboLabel}
                  </kbd>

                  <button
                    type="button"
                    data-testid={`shortcut-record-${action.id}`}
                    onClick={() => {
                      setConflictMsg(null);
                      setRecordingId(isRecording ? null : action.id);
                    }}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      isRecording
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-300 bg-white hover:bg-slate-100 text-slate-800'
                    }`}
                  >
                    {isRecording ? 'Cancel (Esc)' : 'Record'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleResetOne(action.id)}
                    title={`Reset ${action.label} to default`}
                    className="h-8 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
