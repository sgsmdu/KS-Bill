import { QuantityInputMode } from '../types/billing';

export interface TouchKeyboardInput {
  key: string;
  code: string;
  location: number;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  activeElementId?: string | null;
  activeElementTag?: string | null;
  modalOpen?: boolean;
}

export type TouchKeyboardCommand =
  | { action: 'none' }
  | { action: 'numpad_digit'; digit: string }
  | { action: 'numpad_mode'; mode: QuantityInputMode }
  | { action: 'numpad_confirm' }
  | { action: 'navigate_suggestion'; delta: -1 | 1 }
  | { action: 'search_char'; char: string }
  | { action: 'search_backspace' }
  | { action: 'main_enter' }
  | { action: 'escape' };

const NUMPAD_CODE_DIGIT: Record<string, string> = {
  Numpad0: '0',
  Numpad1: '1',
  Numpad2: '2',
  Numpad3: '3',
  Numpad4: '4',
  Numpad5: '5',
  Numpad6: '6',
  Numpad7: '7',
  Numpad8: '8',
  Numpad9: '9',
};

/**
 * Pure keyboard classifier for Touch Billing mode:
 * - Main keyboard letters and top-row numbers (`Digit0`-`Digit9`, `location === 0`) route to Item Search.
 * - `ArrowUp` / `ArrowDown` navigate highlighted product suggestions without needing Enter.
 * - Side numeric keypad keys (`Numpad0`-`Numpad9`, `location === 3`) route to the Quantity keypad.
 * - `Enter` / `NumpadEnter` confirm/add & advance cleanly with zero React hooks side effects.
 */
export function classifyTouchKeyboardEvent(input: TouchKeyboardInput): TouchKeyboardCommand {
  if (input.modalOpen) return { action: 'none' };
  if (input.ctrlKey || input.altKey || input.metaKey) return { action: 'none' };

  const code = input.code || '';
  const key = input.key || '';
  const loc = Number.isFinite(input.location) ? input.location : 0;
  const activeId = input.activeElementId || '';
  const activeTag = (input.activeElementTag || '').toUpperCase();

  const isNumpad = loc === 3 || code.startsWith('Numpad');

  if (isNumpad) {
    if (NUMPAD_CODE_DIGIT[code] !== undefined) {
      return { action: 'numpad_digit', digit: NUMPAD_CODE_DIGIT[code] };
    }
    if (/^[0-9]$/.test(key) && loc === 3) {
      return { action: 'numpad_digit', digit: key };
    }
    if (code === 'NumpadAdd' || key === '+') {
      return { action: 'numpad_mode', mode: 'PLUS' };
    }
    if (code === 'NumpadSubtract' || key === '-') {
      return { action: 'numpad_mode', mode: 'MINUS' };
    }
    if (code === 'NumpadEnter' || key === 'Enter') {
      return { action: 'numpad_confirm' };
    }
    return { action: 'none' };
  }

  if (activeId === 'touch-category-search') {
    if (key === 'Escape') return { action: 'escape' };
    return { action: 'none' };
  }

  if (key === 'ArrowDown' || code === 'ArrowDown') {
    return { action: 'navigate_suggestion', delta: 1 };
  }
  if (key === 'ArrowUp' || code === 'ArrowUp') {
    return { action: 'navigate_suggestion', delta: -1 };
  }

  if (key === 'Escape') {
    return { action: 'escape' };
  }

  if (key === 'Enter' || code === 'Enter') {
    return { action: 'main_enter' };
  }

  if (key === 'Backspace') {
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
      return { action: 'none' };
    }
    return { action: 'search_backspace' };
  }

  const isTopRowDigit = /^Digit[0-9]$/.test(code) && loc === 0;
  const isPrintableMainChar =
    loc === 0 &&
    key.length === 1 &&
    key !== '+' &&
    key !== '-' &&
    !/[\r\n\t]/.test(key);

  if (isTopRowDigit || isPrintableMainChar) {
    if (activeId === 'touch-product-search') {
      return { action: 'none' };
    }
    return { action: 'search_char', char: key };
  }

  return { action: 'none' };
}
