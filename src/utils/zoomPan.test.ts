import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampPan,
  clampZoom,
  computePinchZoom,
  formatZoomPercent,
  MAX_ZOOM,
  MIN_ZOOM,
  pointerDistance,
  stepZoom,
} from './zoomPan.ts';

test('clampZoom bounds values between 100% and 400%', () => {
  assert.equal(clampZoom(0.2), MIN_ZOOM);
  assert.equal(clampZoom(1), 1);
  assert.equal(clampZoom(2.5), 2.5);
  assert.equal(clampZoom(6), MAX_ZOOM);
  assert.equal(clampZoom(Number.NaN), MIN_ZOOM);
});

test('stepZoom increments and decrements cleanly and clamps at bounds', () => {
  assert.equal(stepZoom(1, 'out'), 1);
  assert.equal(stepZoom(1, 'in'), 1.5);
  assert.equal(stepZoom(3.5, 'in'), 4);
  assert.equal(stepZoom(4, 'in'), 4);
  assert.equal(stepZoom(2, 'out'), 1.5);
});

test('computePinchZoom scales smoothly relative to initial pinch distance', () => {
  assert.equal(computePinchZoom(1, 100, 200), 2);
  assert.equal(computePinchZoom(2, 100, 250), 4);
  assert.equal(computePinchZoom(2, 200, 50), 1);
  assert.equal(computePinchZoom(1.5, 0, 100), 1.5);
});

test('clampPan resets to zero at 1x and bounds oversized panning when zoomed', () => {
  assert.deepEqual(clampPan({ x: 80, y: -40 }, 1, 300, 200, 280, 160), { x: 0, y: 0 });

  const bounded = clampPan({ x: 999, y: -999 }, 2, 300, 200, 280, 160);
  // maxX = (560 - 300)/2 + 24 = 154, maxY = (320 - 200)/2 + 24 = 84
  assert.deepEqual(bounded, { x: 154, y: -84 });
});

test('formatZoomPercent and pointerDistance format cleanly', () => {
  assert.equal(formatZoomPercent(1), '100%');
  assert.equal(formatZoomPercent(1.5), '150%');
  assert.equal(formatZoomPercent(4), '400%');
  assert.equal(pointerDistance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
});
