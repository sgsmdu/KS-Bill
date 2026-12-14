export type ShortcutActionId =
  | 'focusSearch'
  | 'openCustomer'
  | 'holdBill'
  | 'openPayment'
  | 'openRecentHeld'
  | 'cycleMode';

export interface ShortcutBinding {
  code: string; // Physical KeyboardEvent.code (layout-independent, works with Tamil IME)
  alt: boolean;
  ctrl: boolean;
  shift: boolean;
  meta: boolean;
}

export type DesktopShortcutsMap = Record<ShortcutActionId, ShortcutBinding>;

export interface ShortcutActionMeta {
  id: ShortcutActionId;
  label: string;
  tamilLabel: string;
  description: string;
  defaultBinding: ShortcutBinding;
}

export const DESKTOP_SHORTCUTS_STORAGE_KEY = 'ks_billing_desktop_shortcuts_v1';

export const SHORTCUT_ACTIONS: ShortcutActionMeta[] = [
  {
    id: 'focusSearch',
    label: 'Focus Search (Select All)',
    tamilLabel: 'தேடல் பெட்டி',
    description: 'Jump to Normal Billing item search and select all text (also "/" when no input is focused).',
    defaultBinding: { code: 'KeyS', alt: true, ctrl: false, shift: false, meta: false },
  },
  {
    id: 'openCustomer',
    label: 'Customer Entry',
    tamilLabel: 'வாடிக்கையாளர்',
    description: 'Open the Customer selection and quick-add dialog.',
    defaultBinding: { code: 'KeyC', alt: true, ctrl: false, shift: false, meta: false },
  },
  {
    id: 'holdBill',
    label: 'Hold Current Bill',
    tamilLabel: 'பில் ஹோல்ட்',
    description: 'Park the active cart into Held Bills and start a fresh bill.',
    defaultBinding: { code: 'KeyH', alt: true, ctrl: false, shift: false, meta: false },
  },
  {
    id: 'openPayment',
    label: 'Open Payment / Checkout',
    tamilLabel: 'பேமெண்ட்',
    description: 'Open Payment & Checkout for the current cart.',
    defaultBinding: { code: 'KeyP', alt: true, ctrl: false, shift: false, meta: false },
  },
  {
    id: 'openRecentHeld',
    label: 'Recent / Held Bills',
    tamilLabel: 'சமீபத்திய / ஹோல்ட் பில்கள்',
    description: 'Open the Recent and Held Bills drawer.',
    defaultBinding: { code: 'KeyR', alt: true, ctrl: false, shift: false, meta: false },
  },
  {
    id: 'cycleMode',
    label: 'Cycle Billing Mode',
    tamilLabel: 'பில்லிங் முறை மாற்று',
    description: 'Cycle between Touch, Machine, Normal, and Scan billing modes.',
    defaultBinding: { code: 'KeyM', alt: true, ctrl: false, shift: false, meta: false },
  },
];

export function getDefaultDesktopShortcuts(): DesktopShortcutsMap {
  return {
    focusSearch: { ...SHORTCUT_ACTIONS[0].defaultBinding },
    openCustomer: { ...SHORTCUT_ACTIONS[1].defaultBinding },
    holdBill: { ...SHORTCUT_ACTIONS[2].defaultBinding },
    openPayment: { ...SHORTCUT_ACTIONS[3].defaultBinding },
    openRecentHeld: { ...SHORTCUT_ACTIONS[4].defaultBinding },
    cycleMode: { ...SHORTCUT_ACTIONS[5].defaultBinding },
  };
}

export function isSameShortcutBinding(a: ShortcutBinding, b: ShortcutBinding): boolean {
  return (
    a.code === b.code &&
    a.alt === b.alt &&
    a.ctrl === b.ctrl &&
    a.shift === b.shift &&
    a.meta === b.meta
  );
}

const MODIFIER_ONLY_CODES = new Set([
  'AltLeft',
  'AltRight',
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
]);

export function isModifierOnlyCode(code: string): boolean {
  return MODIFIER_ONLY_CODES.has(code);
}

export function isFunctionKeyCode(code: string): boolean {
  return /^F([1-9]|1[0-2])$/.test(code);
}

/**
 * Formats a physical KeyboardEvent.code into a clean human-readable key cap.
 */
export function formatCodeLabel(code: string): string {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code === 'Slash') return '/';
  if (code === 'Backslash') return '\\';
  if (code === 'Minus') return '-';
  if (code === 'Equal') return '=';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';
  if (code === 'ArrowLeft') return 'Left';
  if (code === 'ArrowRight') return 'Right';
  if (code === 'ArrowUp') return 'Up';
  if (code === 'ArrowDown') return 'Down';
  return code;
}

export function formatShortcutCombo(binding: ShortcutBinding, isMac = false): string {
  const parts: string[] = [];
  if (binding.ctrl) parts.push('Ctrl');
  if (binding.alt) parts.push(isMac ? 'Option' : 'Alt');
  if (binding.shift) parts.push('Shift');
  if (binding.meta) parts.push(isMac ? 'Cmd' : 'Meta');
  parts.push(formatCodeLabel(binding.code));
  return parts.join('+');
}

interface BrowserReservedRule {
  match: (b: ShortcutBinding) => boolean;
  reason: string;
}

const RESERVED_BROWSER_RULES: BrowserReservedRule[] = [
  {
    match: (b) => (b.ctrl || b.meta) && !b.alt && b.code === 'KeyT',
    reason: 'Ctrl/Cmd+T is reserved by browsers to open a new tab.',
  },
  {
    match: (b) => (b.ctrl || b.meta) && !b.alt && b.code === 'KeyW',
    reason: 'Ctrl/Cmd+W is reserved by browsers to close the current tab.',
  },
  {
    match: (b) => (b.ctrl || b.meta) && !b.alt && b.code === 'KeyN',
    reason: 'Ctrl/Cmd+N is reserved by browsers to open a new window.',
  },
  {
    match: (b) => (b.ctrl || b.meta) && !b.alt && b.code === 'KeyR',
    reason: 'Ctrl/Cmd+R is reserved by browsers to reload the page.',
  },
  {
    match: (b) => (b.ctrl || b.meta) && !b.alt && b.code === 'KeyL',
    reason: 'Ctrl/Cmd+L is reserved by browsers to focus the address bar.',
  },
  {
    match: (b) => (b.ctrl || b.meta) && !b.alt && b.code === 'KeyQ',
    reason: 'Ctrl/Cmd+Q is reserved by the OS/browser to quit.',
  },
  {
    match: (b) => b.alt && !b.ctrl && !b.meta && !b.shift && b.code === 'KeyD',
    reason: 'Alt+D is reserved by browsers to focus the address bar.',
  },
  {
    match: (b) => b.alt && !b.ctrl && !b.meta && !b.shift && (b.code === 'ArrowLeft' || b.code === 'ArrowRight'),
    reason: 'Alt+Left / Alt+Right is reserved by browsers for Back / Forward navigation.',
  },
  {
    match: (b) => b.alt && b.code === 'F4',
    reason: 'Alt+F4 is reserved by the OS to close the window.',
  },
];

export interface ShortcutValidationResult {
  valid: boolean;
  conflictType?: 'invalid' | 'browser_reserved' | 'duplicate';
  conflictingActionId?: ShortcutActionId;
  message?: string;
}

/**
 * Validates a candidate recorded shortcut against:
 * 1. Modifier requirements (must use Alt/Ctrl/Meta or a Function key F1-F12)
 * 2. Browser-reserved shortcuts (Ctrl+T/W/N/R/L/Q, Alt+D, Alt+Left/Right, Alt+F4)
 * 3. Duplicates with any other KS Billing action
 */
export function validateShortcutCandidate(params: {
  actionId: ShortcutActionId;
  candidate: ShortcutBinding;
  currentMap: DesktopShortcutsMap;
}): ShortcutValidationResult {
  const { actionId, candidate, currentMap } = params;

  if (!candidate.code || isModifierOnlyCode(candidate.code)) {
    return {
      valid: false,
      conflictType: 'invalid',
      message: 'Press a key together with Alt/Ctrl (or a Function key F1–F12).',
    };
  }

  const hasPrimaryModifier = candidate.alt || candidate.ctrl || candidate.meta;
  if (!hasPrimaryModifier && !isFunctionKeyCode(candidate.code)) {
    return {
      valid: false,
      conflictType: 'invalid',
      message: 'Shortcuts must include Alt, Ctrl, or be a Function key (F1–F12) so normal typing is never interrupted.',
    };
  }

  for (const rule of RESERVED_BROWSER_RULES) {
    if (rule.match(candidate)) {
      return {
        valid: false,
        conflictType: 'browser_reserved',
        message: rule.reason,
      };
    }
  }

  for (const meta of SHORTCUT_ACTIONS) {
    if (meta.id === actionId) continue;
    if (isSameShortcutBinding(currentMap[meta.id], candidate)) {
      return {
        valid: false,
        conflictType: 'duplicate',
        conflictingActionId: meta.id,
        message: `Already assigned to "${meta.label}". Pick a different key combination.`,
      };
    }
  }

  return { valid: true };
}

export interface KeyboardEventLike {
  code: string;
  key?: string;
  altKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export function extractBindingFromKeyboardEvent(e: KeyboardEventLike): ShortcutBinding {
  return {
    code: e.code,
    alt: Boolean(e.altKey), // macOS Option sets altKey=true natively
    ctrl: Boolean(e.ctrlKey),
    shift: Boolean(e.shiftKey),
    meta: Boolean(e.metaKey),
  };
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

/**
 * Resolves a global keydown event to a KS Billing shortcut action, respecting:
 * - IME composition (isComposing / keyCode === 229) -> ignored
 * - Open modals/drawers -> ignored
 * - "/" -> focuses search ONLY when no editable input is focused
 * - Physical `event.code` matching (works on Tamil & other non-Latin layouts)
 * - macOS Option maps to Alt via altKey
 */
export function matchDesktopShortcutEvent(params: {
  event: KeyboardEventLike;
  shortcuts: DesktopShortcutsMap;
  modalOpen: boolean;
  isEditableTarget: boolean;
}): ShortcutActionId | null {
  const { event, shortcuts, modalOpen, isEditableTarget } = params;

  if (modalOpen) return null;
  if (event.isComposing || event.keyCode === 229) return null;

  // "/" focuses search ONLY when no input/textarea/select is focused
  if (
    !isEditableTarget &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    (event.code === 'Slash' || event.key === '/')
  ) {
    return 'focusSearch';
  }

  const candidate = extractBindingFromKeyboardEvent(event);
  if (isModifierOnlyCode(candidate.code)) return null;

  for (const meta of SHORTCUT_ACTIONS) {
    if (isSameShortcutBinding(shortcuts[meta.id], candidate)) {
      return meta.id;
    }
  }

  return null;
}

export function loadDesktopShortcuts(): DesktopShortcutsMap {
  const defaults = getDefaultDesktopShortcuts();
  if (typeof window === 'undefined' || !window.localStorage) return defaults;
  try {
    const raw = window.localStorage.getItem(DESKTOP_SHORTCUTS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DesktopShortcutsMap>;
    const merged: DesktopShortcutsMap = { ...defaults };
    for (const meta of SHORTCUT_ACTIONS) {
      const saved = parsed[meta.id];
      if (
        saved &&
        typeof saved.code === 'string' &&
        typeof saved.alt === 'boolean' &&
        typeof saved.ctrl === 'boolean' &&
        typeof saved.shift === 'boolean' &&
        typeof saved.meta === 'boolean'
      ) {
        merged[meta.id] = saved;
      }
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveDesktopShortcuts(map: DesktopShortcutsMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DESKTOP_SHORTCUTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Non-critical device preference
  }
}

export function isDesktopKeyboardDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const wideEnough = window.innerWidth >= 1024;
  const hasFinePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: fine)').matches || window.matchMedia('(hover: hover)').matches
      : true;
  return wideEnough && hasFinePointer;
}
