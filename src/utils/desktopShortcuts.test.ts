import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatShortcutCombo,
  getDefaultDesktopShortcuts,
  matchDesktopShortcutEvent,
  validateShortcutCandidate,
} from './desktopShortcuts';

test('Matches default Alt+S/C/H/P/R/M via physical event.code (works with Tamil keyboard layout & macOS Option)', () => {
  const shortcuts = getDefaultDesktopShortcuts();

  // Simulates Tamil keyboard layout where Alt+KeyS produces Tamil/Option glyph in event.key,
  // while physical event.code is still 'KeyS' and altKey is true (macOS Option = Alt)
  const hitSearch = matchDesktopShortcutEvent({
    event: { code: 'KeyS', key: 'ß', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: false,
    isEditableTarget: true,
  });
  assert.equal(hitSearch, 'focusSearch');

  const hitCustomer = matchDesktopShortcutEvent({
    event: { code: 'KeyC', key: 'ச', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: false,
    isEditableTarget: false,
  });
  assert.equal(hitCustomer, 'openCustomer');

  const hitHold = matchDesktopShortcutEvent({
    event: { code: 'KeyH', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: false,
    isEditableTarget: false,
  });
  assert.equal(hitHold, 'holdBill');

  const hitPay = matchDesktopShortcutEvent({
    event: { code: 'KeyP', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: false,
    isEditableTarget: false,
  });
  assert.equal(hitPay, 'openPayment');

  const hitRecent = matchDesktopShortcutEvent({
    event: { code: 'KeyR', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: false,
    isEditableTarget: false,
  });
  assert.equal(hitRecent, 'openRecentHeld');

  const hitCycle = matchDesktopShortcutEvent({
    event: { code: 'KeyM', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: false,
    isEditableTarget: false,
  });
  assert.equal(hitCycle, 'cycleMode');
});

test('Slash "/" focuses search ONLY when no input is focused; ignores during IME composition and open modals', () => {
  const shortcuts = getDefaultDesktopShortcuts();

  // Unfocused -> "/" focuses search
  const slashUnfocused = matchDesktopShortcutEvent({
    event: { code: 'Slash', key: '/', altKey: false, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: false,
    isEditableTarget: false,
  });
  assert.equal(slashUnfocused, 'focusSearch');

  // Inside input -> "/" must NOT hijack typing
  const slashInInput = matchDesktopShortcutEvent({
    event: { code: 'Slash', key: '/', altKey: false, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: false,
    isEditableTarget: true,
  });
  assert.equal(slashInInput, null);

  // During Tamil/CJK IME composition -> ignored
  const imeEvent = matchDesktopShortcutEvent({
    event: {
      code: 'KeyS',
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      metaKey: false,
      isComposing: true,
    },
    shortcuts,
    modalOpen: false,
    isEditableTarget: false,
  });
  assert.equal(imeEvent, null);

  // While any modal is open -> ignored
  const whileModalOpen = matchDesktopShortcutEvent({
    event: { code: 'KeyP', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
    shortcuts,
    modalOpen: true,
    isEditableTarget: false,
  });
  assert.equal(whileModalOpen, null);
});

test('Conflict detection blocks duplicate shortcuts and browser-reserved shortcuts (Ctrl+T/W/N, Alt+D, Alt+Left)', () => {
  const shortcuts = getDefaultDesktopShortcuts();

  // Browser reserved: Ctrl+T, Ctrl+W, Ctrl+N, Alt+D, Alt+Left
  for (const reserved of [
    { code: 'KeyT', alt: false, ctrl: true, shift: false, meta: false },
    { code: 'KeyW', alt: false, ctrl: true, shift: false, meta: false },
    { code: 'KeyN', alt: false, ctrl: true, shift: false, meta: false },
    { code: 'KeyD', alt: true, ctrl: false, shift: false, meta: false },
    { code: 'ArrowLeft', alt: true, ctrl: false, shift: false, meta: false },
  ]) {
    const res = validateShortcutCandidate({
      actionId: 'holdBill',
      candidate: reserved,
      currentMap: shortcuts,
    });
    assert.equal(res.valid, false, `Expected ${formatShortcutCombo(reserved)} to be blocked`);
    assert.equal(res.conflictType, 'browser_reserved');
  }

  // Duplicate against Focus Search (Alt+S)
  const dup = validateShortcutCandidate({
    actionId: 'holdBill',
    candidate: { code: 'KeyS', alt: true, ctrl: false, shift: false, meta: false },
    currentMap: shortcuts,
  });
  assert.equal(dup.valid, false);
  assert.equal(dup.conflictType, 'duplicate');
  assert.equal(dup.conflictingActionId, 'focusSearch');

  // Valid custom rebinding (Alt+K or F6)
  const okAltK = validateShortcutCandidate({
    actionId: 'holdBill',
    candidate: { code: 'KeyK', alt: true, ctrl: false, shift: false, meta: false },
    currentMap: shortcuts,
  });
  assert.equal(okAltK.valid, true);

  const okF6 = validateShortcutCandidate({
    actionId: 'holdBill',
    candidate: { code: 'F6', alt: false, ctrl: false, shift: false, meta: false },
    currentMap: shortcuts,
  });
  assert.equal(okF6.valid, true);
  assert.equal(formatShortcutCombo(shortcuts.focusSearch, false), 'Alt+S');
  assert.equal(formatShortcutCombo(shortcuts.focusSearch, true), 'Option+S');
});
