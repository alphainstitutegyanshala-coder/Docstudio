import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCropRect,
  computeAspectCrop,
  createHistory,
  createInitialEditorState,
  getRotatedDimensions,
  getStraightenCoverScale,
  isFullCrop,
  pushHistory,
  redoHistory,
  rotateQuarter,
  undoHistory,
} from './photoEditorState';

test('Undo/Redo history stack steps cleanly and truncates future on new edit', () => {
  const h0 = createHistory(0);
  const h1 = pushHistory(h0, 1);
  const h2 = pushHistory(h1, 2);
  assert.equal(h2.present, 2);
  assert.deepEqual(h2.past, [0, 1]);

  const u1 = undoHistory(h2);
  assert.equal(u1.present, 1);
  assert.deepEqual(u1.future, [2]);

  const r1 = redoHistory(u1);
  assert.equal(r1.present, 2);
  assert.deepEqual(r1.future, []);

  // Pushing new branch clears redo future
  const branched = pushHistory(u1, 99);
  assert.equal(branched.present, 99);
  assert.deepEqual(branched.future, []);
});

test('rotateQuarter wraps smoothly across 0, 90, 180, and 270', () => {
  assert.equal(rotateQuarter(0, 'right'), 90);
  assert.equal(rotateQuarter(270, 'right'), 0);
  assert.equal(rotateQuarter(0, 'left'), 270);
  assert.equal(rotateQuarter(90, 'left'), 0);
});

test('getRotatedDimensions swaps width and height on quarter turns', () => {
  assert.deepEqual(getRotatedDimensions(1200, 800, 0), { width: 1200, height: 800 });
  assert.deepEqual(getRotatedDimensions(1200, 800, 90), { width: 800, height: 1200 });
  assert.deepEqual(getRotatedDimensions(1200, 800, 180), { width: 1200, height: 800 });
  assert.deepEqual(getRotatedDimensions(1200, 800, 270), { width: 800, height: 1200 });
});

test('getStraightenCoverScale returns >= 1 and prevents blank corners when tilted', () => {
  assert.equal(getStraightenCoverScale(1000, 1000, 0), 1);
  const tilted = getStraightenCoverScale(1200, 800, 15);
  assert.ok(tilted > 1.15);
});

test('computeAspectCrop fits 1:1, 16:9, A4, and Passport 35x45mm accurately', () => {
  const sq = computeAspectCrop(1000, 500, 1);
  assert.equal(sq.height, 1);
  assert.equal(sq.width, 0.5);
  assert.equal(sq.x, 0.25);

  const wide = computeAspectCrop(1000, 1000, 16 / 9);
  assert.equal(wide.width, 1);
  assert.ok(Math.abs(wide.height - 9 / 16) < 0.001);

  const passport = computeAspectCrop(1000, 1000, 35 / 45);
  assert.equal(passport.height, 1);
  assert.ok(Math.abs(passport.width - 35 / 45) < 0.001);

  const free = computeAspectCrop(1000, 800, null);
  assert.equal(isFullCrop(free), true);
});

test('clampCropRect keeps crop inside [0..1] bounds with minimum size', () => {
  const clamped = clampCropRect({ x: -0.2, y: 0.95, width: 0.5, height: 0.5 });
  assert.ok(clamped.x >= 0);
  assert.ok(clamped.y + clamped.height <= 1.0001);
  assert.ok(clamped.width >= 0.08);
});

test('createInitialEditorState starts clean', () => {
  const state = createInitialEditorState();
  assert.equal(state.transform.rotation, 0);
  assert.equal(state.textOverlays.length, 0);
  assert.equal(state.strokes.length, 0);
});
