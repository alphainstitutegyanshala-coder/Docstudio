import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustmentsMatchPreset,
  applyColorAdjustmentsToPixels,
  applySharpnessToPixels,
  DEFAULT_ADJUSTMENTS,
  formatSignedValue,
  isDefaultAdjustments,
  PHOTO_PRESETS,
} from './photoGrading';

test('default adjustments are recognized and match Original preset', () => {
  assert.equal(isDefaultAdjustments(DEFAULT_ADJUSTMENTS), true);
  assert.equal(adjustmentsMatchPreset(DEFAULT_ADJUSTMENTS, PHOTO_PRESETS[0]), true);
  assert.equal(PHOTO_PRESETS.length, 6);
  const modified = { ...DEFAULT_ADJUSTMENTS, brightness: 10 };
  assert.equal(isDefaultAdjustments(modified), false);
});

test('applyColorAdjustmentsToPixels produces neutral output when default', () => {
  const px = new Uint8ClampedArray([100, 150, 200, 255]);
  applyColorAdjustmentsToPixels(px, DEFAULT_ADJUSTMENTS);
  assert.deepEqual(Array.from(px), [100, 150, 200, 255]);
});

test('warmth shifts red up and blue down while preserving alpha', () => {
  const px = new Uint8ClampedArray([120, 120, 120, 210]);
  applyColorAdjustmentsToPixels(px, { ...DEFAULT_ADJUSTMENTS, warmth: 50 });
  assert.ok(px[0] > 120);
  assert.ok(px[2] < 120);
  assert.equal(px[3], 210);
});

test('Crisp Scan preset outputs pure grayscale (R === G === B)', () => {
  const scanPreset = PHOTO_PRESETS.find((p) => p.id === 'doc_scan')!;
  const px = new Uint8ClampedArray([220, 80, 40, 255]);
  applyColorAdjustmentsToPixels(px, scanPreset.adjustments);
  assert.equal(px[0], px[1]);
  assert.equal(px[1], px[2]);
});

test('applySharpnessToPixels enhances center contrast relative to neighbors', () => {
  // 3x3 image where center pixel is brighter than neighbors
  const px = new Uint8ClampedArray(9 * 4);
  for (let i = 0; i < 9; i += 1) {
    px[i * 4] = 100;
    px[i * 4 + 1] = 100;
    px[i * 4 + 2] = 100;
    px[i * 4 + 3] = 255;
  }
  const centerIdx = 4 * 4;
  px[centerIdx] = 140;
  px[centerIdx + 1] = 140;
  px[centerIdx + 2] = 140;

  applySharpnessToPixels(px, 3, 3, 50);
  assert.ok(px[centerIdx] > 140);
});

test('formatSignedValue formats positive, negative, and zero cleanly', () => {
  assert.equal(formatSignedValue(24), '+24');
  assert.equal(formatSignedValue(-12), '-12');
  assert.equal(formatSignedValue(0), '0');
});
