import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BarcodeScanLoopController,
  classifyCameraError,
} from './barcodeScannerEngine';

test('BarcodeScanLoopController throttles frames, suppresses duplicate codes within 1.5s, and stops cleanly', async () => {
  let now = 1000;
  const detected: string[] = [];
  const ctrl = new BarcodeScanLoopController({
    throttleMs: 100,
    dedupMs: 1500,
    now: () => now,
  });

  // First tick succeeds
  const first = await ctrl.tick(
    async () => ({ rawValue: '8901001', format: 'ean_13' }),
    (code) => detected.push(code),
  );
  assert.equal(first, '8901001');
  assert.deepEqual(detected, ['8901001']);

  // Immediate tick within 100ms throttle -> returns null without calling detector
  let calledWhileThrottled = false;
  const throttled = await ctrl.tick(async () => {
    calledWhileThrottled = true;
    return { rawValue: '8901002' };
  });
  assert.equal(throttled, null);
  assert.equal(calledWhileThrottled, false);

  // Same barcode at +500ms -> passes throttle, suppressed by 1.5s dedup
  now += 500;
  const dup = await ctrl.tick(
    async () => ({ rawValue: '8901001' }),
    (code) => detected.push(code),
  );
  assert.equal(dup, null);
  assert.deepEqual(detected, ['8901001']);

  // Different barcode at +150ms -> accepted immediately
  now += 150;
  const diff = await ctrl.tick(
    async () => ({ rawValue: '8901002' }),
    (code) => detected.push(code),
  );
  assert.equal(diff, '8901002');
  assert.deepEqual(detected, ['8901001', '8901002']);

  // Same barcode after +1600ms -> accepted again
  now += 1600;
  const afterWindow = await ctrl.tick(
    async () => ({ rawValue: '8901002' }),
    (code) => detected.push(code),
  );
  assert.equal(afterWindow, '8901002');
  assert.deepEqual(detected, ['8901001', '8901002', '8901002']);

  // Stop prevents further ticks
  ctrl.stop();
  assert.equal(ctrl.isStopped(), true);
  now += 2000;
  const afterStop = await ctrl.tick(
    async () => ({ rawValue: '8901003' }),
    (code) => detected.push(code),
  );
  assert.equal(afterStop, null);
  assert.deepEqual(detected, ['8901001', '8901002', '8901002']);
});

test('classifyCameraError maps permission denied, no camera, insecure context, and busy camera cleanly', () => {
  const denied = classifyCameraError({ name: 'NotAllowedError', message: 'Permission denied' }, true, true);
  assert.equal(denied.code, 'PERMISSION_DENIED');
  assert.match(denied.message, /permission/i);

  const missing = classifyCameraError({ name: 'NotFoundError', message: 'No camera' }, true, true);
  assert.equal(missing.code, 'NO_CAMERA');
  assert.match(missing.message, /no camera/i);

  const insecure = classifyCameraError({ name: 'SecurityError', message: 'Insecure' }, false, true);
  assert.equal(insecure.code, 'INSECURE_CONTEXT');
  assert.match(insecure.message, /HTTPS/i);

  const busy = classifyCameraError({ name: 'NotReadableError', message: 'Device in use' }, true, true);
  assert.equal(busy.code, 'CAMERA_IN_USE');
  assert.match(busy.message, /another app/i);
});
