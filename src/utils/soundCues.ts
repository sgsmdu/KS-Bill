/**
 * Lightweight Web Audio API sound cues for KS Billing.
 * Strictly gated by the shop's Sound Cues setting (device.soundFeedback)
 * and wrapped in try/catch so missing or restricted browser audio APIs
 * never break billing operations.
 */

export interface AudioOscillatorLike {
  type: OscillatorType;
  frequency: { setValueAtTime: (value: number, startTime: number) => void };
  connect: (destination: AudioNodeLike) => void;
  start: (when?: number) => void;
  stop: (when?: number) => void;
}

export interface AudioGainLike {
  gain: {
    setValueAtTime: (value: number, startTime: number) => void;
    exponentialRampToValueAtTime: (value: number, endTime: number) => void;
  };
  connect: (destination: AudioNodeLike) => void;
}

export interface AudioNodeLike {
  // Opaque Web Audio destination/node interface
  readonly __brand?: unknown;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly state?: string;
  readonly destination: AudioNodeLike;
  resume?: () => Promise<void> | void;
  createOscillator: () => AudioOscillatorLike;
  createGain: () => AudioGainLike;
  close?: () => Promise<void> | void;
}

export interface SoundPlayDeps {
  createAudioContext?: () => AudioContextLike | null | undefined;
}

let cachedContext: AudioContextLike | null = null;

function defaultCreateAudioContext(): AudioContextLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  if (cachedContext && cachedContext.state !== 'closed') {
    return cachedContext;
  }
  const WinAudio =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!WinAudio) {
    return null;
  }
  cachedContext = new WinAudio() as unknown as AudioContextLike;
  return cachedContext;
}

function getContext(deps?: SoundPlayDeps): AudioContextLike | null {
  const factory = deps?.createAudioContext ?? defaultCreateAudioContext;
  const ctx = factory();
  if (!ctx) return null;
  if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    void Promise.resolve(ctx.resume()).catch(() => {});
  }
  return ctx;
}

function playToneSequence(
  enabled: boolean,
  notes: ReadonlyArray<{
    freq: number;
    durationSec: number;
    delaySec?: number;
    gain?: number;
    type?: OscillatorType;
  }>,
  deps?: SoundPlayDeps
): boolean {
  if (!enabled) {
    return false;
  }
  try {
    const ctx = getContext(deps);
    if (!ctx) {
      return false;
    }
    const baseTime = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
    for (const note of notes) {
      const startAt = baseTime + (note.delaySec ?? 0);
      const stopAt = startAt + note.durationSec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type ?? 'sine';
      osc.frequency.setValueAtTime(note.freq, startAt);
      const peakGain = note.gain ?? 0.04;
      gain.gain.setValueAtTime(peakGain, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, stopAt);
      osc.connect(gain as unknown as AudioNodeLike);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(stopAt);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Crisp tap cue for Touch product tiles and Touch / Numerical keypad buttons.
 */
export function playTapCue(enabled: boolean, deps?: SoundPlayDeps): boolean {
  return playToneSequence(
    enabled,
    [{ freq: 920, durationSec: 0.028, gain: 0.035, type: 'sine' }],
    deps
  );
}

/**
 * Ascending chime (C5 -> E5 -> G5) for payment / bill completion.
 */
export function playPaymentSuccessChime(enabled: boolean, deps?: SoundPlayDeps): boolean {
  return playToneSequence(
    enabled,
    [
      { freq: 523.25, durationSec: 0.075, delaySec: 0, gain: 0.045, type: 'triangle' },
      { freq: 659.25, durationSec: 0.08, delaySec: 0.07, gain: 0.045, type: 'triangle' },
      { freq: 783.99, durationSec: 0.14, delaySec: 0.14, gain: 0.05, type: 'triangle' },
    ],
    deps
  );
}

/**
 * Low warning tone for validation errors, missing SKU, or blocked actions.
 */
export function playWarningTone(enabled: boolean, deps?: SoundPlayDeps): boolean {
  return playToneSequence(
    enabled,
    [
      { freq: 240, durationSec: 0.085, delaySec: 0, gain: 0.05, type: 'triangle' },
      { freq: 185, durationSec: 0.12, delaySec: 0.085, gain: 0.05, type: 'triangle' },
    ],
    deps
  );
}
