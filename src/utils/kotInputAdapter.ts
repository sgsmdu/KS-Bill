/**
 * Keyboard & Hardware Gamepad/Joystick Input Adapter for KS Kitchen Display (KDS).
 * Designed with injectable snapshot interfaces so physical controllers or tests
 * map cleanly onto KDS actions without coupling hardware polling to React views.
 */

export type KotControlAction =
  | 'NAV_PREV'
  | 'NAV_NEXT'
  | 'START_SELECTED'
  | 'DONE_SELECTED'
  | 'TAKE_ORDER_PULL'
  | 'PREV_DISPLAY'
  | 'NEXT_DISPLAY'
  | 'SWAP_DISPLAYS';

export interface KotGamepadButtonMap {
  startButtonIndex: number; // Default A / Cross (0)
  doneButtonIndex: number; // Default X / Square (2)
  takeOrderButtonIndex: number; // Default Y / Triangle (3)
  prevDisplayButtonIndex: number; // Default LB (4)
  nextDisplayButtonIndex: number; // Default RB (5)
  dpadUpIndex: number; // 12
  dpadDownIndex: number; // 13
  dpadLeftIndex: number; // 14
  dpadRightIndex: number; // 15
}

export const DEFAULT_KOT_GAMEPAD_MAP: KotGamepadButtonMap = {
  startButtonIndex: 0,
  doneButtonIndex: 2,
  takeOrderButtonIndex: 3,
  prevDisplayButtonIndex: 4,
  nextDisplayButtonIndex: 5,
  dpadUpIndex: 12,
  dpadDownIndex: 13,
  dpadLeftIndex: 14,
  dpadRightIndex: 15,
};

export interface GamepadButtonLike {
  pressed: boolean;
}

export interface GamepadSnapshotLike {
  index: number;
  id?: string;
  connected?: boolean;
  buttons: readonly GamepadButtonLike[];
  axes?: readonly number[];
}

export interface KotKeyboardEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?:
    | EventTarget
    | {
        tagName?: string;
        isContentEditable?: boolean;
      }
    | null;
}

export function mapKeyboardEventToKotAction(
  e: KotKeyboardEventLike,
): KotControlAction | null {
  const targetEl = e.target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  const tag = targetEl?.tagName?.toUpperCase();
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    targetEl?.isContentEditable
  ) {
    return null;
  }

  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    return 'DONE_SELECTED';
  }
  if (e.ctrlKey || e.metaKey || e.altKey) {
    return null;
  }

  switch (e.key) {
    case 'ArrowUp':
    case 'ArrowLeft':
      return 'NAV_PREV';
    case 'ArrowDown':
    case 'ArrowRight':
      return 'NAV_NEXT';
    case 'Enter':
    case 'F2':
      return 'START_SELECTED';
    case 'd':
    case 'D':
    case 'F4':
      return 'DONE_SELECTED';
    case 't':
    case 'T':
      return 'TAKE_ORDER_PULL';
    case '[':
    case 'PageUp':
      return 'PREV_DISPLAY';
    case ']':
    case 'PageDown':
      return 'NEXT_DISPLAY';
    case 's':
    case 'S':
      return 'SWAP_DISPLAYS';
    default:
      return null;
  }
}

export interface GamepadPollResult {
  actions: KotControlAction[];
  nextButtonsState: boolean[];
  connectedName?: string;
}

/**
 * Edge-triggered gamepad poll: emits an action only on a button rising edge
 * (false -> true) or axis deflection past deadzone, returning updated state.
 */
export function pollGamepadActions(
  gamepad: GamepadSnapshotLike | null | undefined,
  prevButtons: readonly boolean[] = [],
  map: KotGamepadButtonMap = DEFAULT_KOT_GAMEPAD_MAP,
  axisDeadzone: number = 0.5,
): GamepadPollResult {
  if (!gamepad || gamepad.connected === false) {
    return { actions: [], nextButtonsState: [] };
  }

  const axisY = gamepad.axes?.[1] ?? 0;
  const currentButtons: boolean[] = gamepad.buttons.map((b) => Boolean(b?.pressed));
  // Append virtual stick up/down states at indices 100 / 101 for rising-edge hysteresis
  const stickUpIndex = 100;
  const stickDownIndex = 101;
  while (currentButtons.length <= stickDownIndex) {
    currentButtons.push(false);
  }
  currentButtons[stickUpIndex] = axisY <= -axisDeadzone;
  currentButtons[stickDownIndex] = axisY >= axisDeadzone;

  const isRisingEdge = (idx: number) =>
    Boolean(currentButtons[idx]) && !Boolean(prevButtons[idx]);

  const actions: KotControlAction[] = [];
  if (isRisingEdge(map.dpadUpIndex) || isRisingEdge(map.dpadLeftIndex) || isRisingEdge(stickUpIndex)) {
    actions.push('NAV_PREV');
  }
  if (isRisingEdge(map.dpadDownIndex) || isRisingEdge(map.dpadRightIndex) || isRisingEdge(stickDownIndex)) {
    actions.push('NAV_NEXT');
  }
  if (isRisingEdge(map.prevDisplayButtonIndex)) actions.push('PREV_DISPLAY');
  if (isRisingEdge(map.nextDisplayButtonIndex)) actions.push('NEXT_DISPLAY');
  if (isRisingEdge(map.startButtonIndex)) actions.push('START_SELECTED');
  if (isRisingEdge(map.doneButtonIndex)) actions.push('DONE_SELECTED');
  if (isRisingEdge(map.takeOrderButtonIndex)) actions.push('TAKE_ORDER_PULL');

  return {
    actions,
    nextButtonsState: currentButtons,
    connectedName: gamepad.id || `Controller #${gamepad.index + 1}`,
  };
}
