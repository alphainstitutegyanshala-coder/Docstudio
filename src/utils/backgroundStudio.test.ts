import assert from 'node:assert/strict';
import test from 'node:test';
import {
  A4_MM,
  PASSPORT_COUNTS,
  PASSPORT_MM,
  applyBrushToMask,
  applyMaskEdgePostProcess,
  colorDistance,
  computeCoverCropRect,
  computeEdgeBackgroundMask,
  computePassportGrid,
  computePassportSheetLayout,
  refineConfidenceMask,
  sliceImageBuffers,
} from './backgroundStudio.ts';

test('computePassportGrid maps every supported count to exact grid dimensions', () => {
  assert.deepEqual(computePassportGrid(6), { cols: 3, rows: 2 });
  assert.deepEqual(computePassportGrid(8), { cols: 4, rows: 2 });
  assert.deepEqual(computePassportGrid(12), { cols: 4, rows: 3 });
  assert.deepEqual(computePassportGrid(16), { cols: 4, rows: 4 });
  assert.deepEqual(computePassportGrid(24), { cols: 4, rows: 6 });
});

test('computePassportSheetLayout keeps every 35×45mm slot inside A4 bounds without overlap', () => {
  for (const count of PASSPORT_COUNTS) {
    const layout = computePassportSheetLayout(count, 6, 4);
    assert.equal(layout.slots.length, count);

    for (let i = 0; i < layout.slots.length; i += 1) {
      const s = layout.slots[i];
      assert.equal(s.width, PASSPORT_MM.width);
      assert.equal(s.height, PASSPORT_MM.height);
      assert.ok(s.x >= 0, `slot ${i} x out of bounds for count ${count}`);
      assert.ok(s.y >= 0, `slot ${i} y out of bounds for count ${count}`);
      assert.ok(s.x + s.width <= A4_MM.width + 0.001, `slot ${i} right overflow for count ${count}`);
      assert.ok(s.y + s.height <= A4_MM.height + 0.001, `slot ${i} bottom overflow for count ${count}`);

      for (let j = i + 1; j < layout.slots.length; j += 1) {
        const o = layout.slots[j];
        const overlapsX = s.x < o.x + o.width - 0.001 && s.x + s.width > o.x + 0.001;
        const overlapsY = s.y < o.y + o.height - 0.001 && s.y + s.height > o.y + 0.001;
        assert.ok(!(overlapsX && overlapsY), `slots ${i} & ${j} overlap for count ${count}`);
      }
    }
  }
});

test('computeCoverCropRect preserves 35:45 aspect ratio with upper head bias', () => {
  const wide = computeCoverCropRect(1600, 1000, 35 / 45);
  assert.ok(Math.abs(wide.sw / wide.sh - 35 / 45) < 0.001);
  assert.equal(wide.sy, 0);
  assert.ok(wide.sx > 0);

  const tall = computeCoverCropRect(1000, 2000, 35 / 45, 0.25);
  assert.ok(Math.abs(tall.sw / tall.sh - 35 / 45) < 0.001);
  assert.equal(tall.sx, 0);
  // Head bias shifts crop closer to top edge
  assert.ok(tall.sy < (2000 - tall.sh) / 2);
});

test('colorDistance orders similar colors below distant colors', () => {
  assert.equal(colorDistance(100, 120, 140, 100, 120, 140), 0);
  const close = colorDistance(240, 240, 242, 232, 235, 238);
  const far = colorDistance(255, 255, 255, 20, 40, 120);
  assert.ok(close < 15);
  assert.ok(far > 250);
});

test('computeEdgeBackgroundMask removes outer studio backdrop and preserves enclosed subject', () => {
  const w = 12;
  const h = 12;
  const rgba = new Uint8ClampedArray(w * h * 4);

  // Fill white studio backdrop
  for (let i = 0; i < w * h; i += 1) {
    rgba[i * 4] = 248;
    rgba[i * 4 + 1] = 249;
    rgba[i * 4 + 2] = 250;
    rgba[i * 4 + 3] = 255;
  }

  // Draw a dark blue subject block in center (x: 4..7, y: 4..7) with a tiny white highlight inside (x:5, y:5)
  for (let y = 4; y <= 7; y += 1) {
    for (let x = 4; x <= 7; x += 1) {
      const i = (y * w + x) * 4;
      if (x === 5 && y === 5) {
        // Enclosed white shirt/highlight MUST stay opaque!
        rgba[i] = 250;
        rgba[i + 1] = 250;
        rgba[i + 2] = 250;
      } else {
        rgba[i] = 25;
        rgba[i + 1] = 45;
        rgba[i + 2] = 110;
      }
      rgba[i + 3] = 255;
    }
  }

  const mask = computeEdgeBackgroundMask(rgba, w, h, 30, 0);
  // Outer corners removed
  assert.equal(mask[0], 0);
  assert.equal(mask[w - 1], 0);
  assert.equal(mask[(h - 1) * w], 0);
  // Subject border and enclosed white highlight preserved
  assert.equal(mask[4 * w + 4], 255);
  assert.equal(mask[5 * w + 5], 255);
  assert.equal(mask[7 * w + 7], 255);
});

test('applyBrushToMask erases and restores targeted alpha regions cleanly', () => {
  const w = 10;
  const h = 10;
  const mask = new Uint8Array(w * h).fill(255);

  applyBrushToMask(mask, w, h, 5, 5, 2, 'erase');
  assert.equal(mask[5 * w + 5], 0);
  assert.equal(mask[0], 255);

  applyBrushToMask(mask, w, h, 5, 5, 2, 'restore');
  assert.equal(mask[5 * w + 5], 255);
});

test('refineConfidenceMask maps AI probabilities through smooth threshold curve', () => {
  const probs = new Float32Array([0.0, 0.25, 0.5, 0.75, 1.0]);
  const mask = refineConfidenceMask(probs, 5, 1, 0.5, 2);
  assert.equal(mask[0], 0);
  assert.equal(mask[4], 255);
  assert.ok(mask[2] >= 120 && mask[2] <= 135);
  assert.ok(mask[1] < mask[2] && mask[2] < mask[3]);
});

test('sliceImageBuffers crops rgba, mask, and aiProbs identically to exact box', () => {
  const w = 4;
  const h = 4;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const mask = new Uint8Array(w * h);
  const probs = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    rgba[i * 4] = i * 10;
    rgba[i * 4 + 3] = 255;
    mask[i] = i * 10;
    probs[i] = i / 16;
  }

  const sliced = sliceImageBuffers(rgba, mask, probs, w, h, {
    x: 0.25,
    y: 0.25,
    width: 0.5,
    height: 0.5,
  });
  assert.equal(sliced.width, 2);
  assert.equal(sliced.height, 2);
  // Original (x=1, y=1) -> index 5
  assert.equal(sliced.rgba[0], 50);
  assert.equal(sliced.mask[0], 50);
  assert.equal(sliced.aiProbs?.[0], 5 / 16);
});

test('applyMaskEdgePostProcess shrinks on negative trim, expands on positive trim, and blurs on feather', () => {
  const w = 15;
  const h = 15;
  const mask = new Uint8Array(w * h);
  for (let y = 5; y <= 9; y += 1) {
    for (let x = 5; x <= 9; x += 1) {
      mask[y * w + x] = 255;
    }
  }

  // Erode by -1px removes outer border of square
  const trimmed = applyMaskEdgePostProcess(mask, w, h, -1, 0);
  assert.equal(trimmed[5 * w + 5], 0);
  assert.equal(trimmed[7 * w + 7], 255);

  // Dilate by +1px expands square by 1px
  const expanded = applyMaskEdgePostProcess(mask, w, h, 1, 0);
  assert.equal(expanded[4 * w + 7], 255);
  assert.equal(expanded[3 * w + 7], 0);

  // Feather blurs hard boundary into smooth intermediate values
  const feathered = applyMaskEdgePostProcess(mask, w, h, 0, 2);
  assert.ok(feathered[5 * w + 7] > 0 && feathered[5 * w + 7] < 255);
  assert.ok(feathered[4 * w + 7] > 0 && feathered[4 * w + 7] < feathered[5 * w + 7]);

  // Zero trim & zero feather returns untouched mask reference
  assert.equal(applyMaskEdgePostProcess(mask, w, h, 0, 0), mask);
});

test('applyBrushToMask soft profile feathers outer edge more gradually than hard profile', () => {
  const w = 21;
  const h = 21;
  const softMask = new Uint8Array(w * h).fill(255);
  const hardMask = new Uint8Array(w * h).fill(255);

  applyBrushToMask(softMask, w, h, 10, 10, 8, 'erase', 'soft');
  applyBrushToMask(hardMask, w, h, 10, 10, 8, 'erase', 'hard');

  // Center is fully erased in both
  assert.equal(softMask[10 * w + 10], 0);
  assert.equal(hardMask[10 * w + 10], 0);
  // At distance 6px (75% of radius), hard brush stays fully erased while soft brush begins feathering
  assert.ok(softMask[10 * w + 16] > hardMask[10 * w + 16]);
});

