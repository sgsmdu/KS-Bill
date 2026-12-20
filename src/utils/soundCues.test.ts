import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AudioContextLike,
  AudioGainLike,
  AudioNodeLike,
  AudioOscillatorLike,
  playPaymentSuccessChime,
  playTapCue,
  playWarningTone,
} from './soundCues';

interface RecordedNote {
  type: OscillatorType;
  freq: number;
  startTime: number;
  startedAt?: number;
  stoppedAt?: number;
}

function createMockAudioContext() {
  const recorded: RecordedNote[] = [];
  let createdCount = 0;

  const ctx: AudioContextLike = {
    currentTime: 10,
    state: 'running',
    destination: {} as AudioNodeLike,
    createOscillator(): AudioOscillatorLike {
      createdCount += 1;
      const entry: RecordedNote = { type: 'sine', freq: 0, startTime: 0 };
      recorded.push(entry);
      return {
        get type() {
          return entry.type;
        },
        set type(next: OscillatorType) {
          entry.type = next;
        },
        frequency: {
          setValueAtTime(value: number, startTime: number) {
            entry.freq = value;
            entry.startTime = startTime;
          },
        },
        connect() {},
        start(when?: number) {
          entry.startedAt = when;
        },
        stop(when?: number) {
          entry.stoppedAt = when;
        },
      };
    },
    createGain(): AudioGainLike {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    },
  };

  return {
    ctx,
    recorded,
    getCreatedCount: () => createdCount,
  };
}

test('sound cues are silent and never touch AudioContext when Shop Sound Cues setting is OFF', () => {
  let factoryCalls = 0;
  const mock = createMockAudioContext();
  const deps = {
    createAudioContext: () => {
      factoryCalls += 1;
      return mock.ctx;
    },
  };

  assert.equal(playTapCue(false, deps), false);
  assert.equal(playPaymentSuccessChime(false, deps), false);
  assert.equal(playWarningTone(false, deps), false);
  assert.equal(factoryCalls, 0);
  assert.equal(mock.recorded.length, 0);
});

test('playTapCue, playPaymentSuccessChime, and playWarningTone schedule distinct waveforms when ON', () => {
  const tapMock = createMockAudioContext();
  assert.equal(playTapCue(true, { createAudioContext: () => tapMock.ctx }), true);
  assert.equal(tapMock.recorded.length, 1);
  assert.equal(tapMock.recorded[0].freq, 920);

  const chimeMock = createMockAudioContext();
  assert.equal(
    playPaymentSuccessChime(true, { createAudioContext: () => chimeMock.ctx }),
    true
  );
  assert.equal(chimeMock.recorded.length, 3);
  assert.ok(
    chimeMock.recorded[0].freq < chimeMock.recorded[1].freq &&
      chimeMock.recorded[1].freq < chimeMock.recorded[2].freq,
    'payment completion chime must ascend in pitch'
  );

  const warnMock = createMockAudioContext();
  assert.equal(playWarningTone(true, { createAudioContext: () => warnMock.ctx }), true);
  assert.equal(warnMock.recorded.length, 2);
  assert.ok(
    warnMock.recorded[0].freq < 300 && warnMock.recorded[1].freq < warnMock.recorded[0].freq,
    'warning tone must use low descending frequencies'
  );
});

test('sound cues catch Web Audio errors safely without breaking billing flows', () => {
  const throwingFactory = () => {
    throw new Error('AudioContext blocked by browser autoplay policy');
  };
  assert.equal(playTapCue(true, { createAudioContext: throwingFactory }), false);
  assert.equal(playPaymentSuccessChime(true, { createAudioContext: throwingFactory }), false);
  assert.equal(playWarningTone(true, { createAudioContext: throwingFactory }), false);

  const nullFactory = () => null;
  assert.equal(playTapCue(true, { createAudioContext: nullFactory }), false);
});
