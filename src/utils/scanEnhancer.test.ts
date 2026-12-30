import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ID_CARD_ASPECT,
  ID_CARD_MM,
  PASSBOOK_ASPECT,
  applyHomography,
  computeHomographyMatrix,
  computeIdCardPairLayoutMm,
  computeOutputDimensionsFromCorners,
  getDefaultCropCornersForMode,
  getPdfMarginMm,
  isAxisAlignedCorners,
  isFullCorners,
  normalizeRotation,
} from './scanEnhancer.ts';

test('getPdfMarginMm returns expected margins for none, small, and normal', () => {
  assert.equal(getPdfMarginMm('none'), 0);
  assert.equal(getPdfMarginMm('small'), 6);
  assert.equal(getPdfMarginMm('normal'), 14);
});

test('normalizeRotation wraps negative and large angles to quarter turns', () => {
  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(90), 90);
  assert.equal(normalizeRotation(360), 0);
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(450), 90);
});

test('computeHomographyMatrix maps a tilted quadrilateral back to a rectangle accurately', () => {
  const src = [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 250 },
    { x: 0, y: 250 },
  ];
  const dst = [
    { x: 55, y: 40 },
    { x: 370, y: 65 },
    { x: 390, y: 240 },
    { x: 25, y: 220 },
  ];
  const h = computeHomographyMatrix(src, dst);
  assert.ok(h, 'homography matrix should solve cleanly');

  for (let i = 0; i < 4; i += 1) {
    const mapped = applyHomography(h, src[i]);
    assert.ok(Math.abs(mapped.x - dst[i].x) < 1e-4, `corner ${i} x mismatch`);
    assert.ok(Math.abs(mapped.y - dst[i].y) < 1e-4, `corner ${i} y mismatch`);
  }
});

test('computeHomographyMatrix returns null for degenerate collinear corners', () => {
  const bad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ];
  const dst = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  assert.equal(computeHomographyMatrix(bad, dst), null);
});

test('getDefaultCropCornersForMode uses real ID ratio for Aadhaar/PAN and wide ratio for Passbook', () => {
  const imgW = 1000;
  const imgH = 1000;

  const aadhaar = getDefaultCropCornersForMode('aadhaar', imgW, imgH);
  const wA = (aadhaar[1].x - aadhaar[0].x) * imgW;
  const hA = (aadhaar[3].y - aadhaar[0].y) * imgH;
  assert.ok(Math.abs(wA / hA - ID_CARD_ASPECT) < 0.02, 'aadhaar preset should match ID-1 aspect');
  assert.equal(isAxisAlignedCorners(aadhaar), true);

  const pan = getDefaultCropCornersForMode('pan', imgW, imgH);
  assert.deepEqual(pan, aadhaar);

  const passbook = getDefaultCropCornersForMode('passbook', imgW, imgH);
  const wP = (passbook[1].x - passbook[0].x) * imgW;
  const hP = (passbook[3].y - passbook[0].y) * imgH;
  assert.ok(Math.abs(wP / hP - PASSBOOK_ASPECT) < 0.02, 'passbook preset should be wide landscape');
});

test('computeIdCardPairLayoutMm stacks real 85.6 x 53.98 mm ID cards centered on A4', () => {
  const pair = computeIdCardPairLayoutMm(2);
  assert.equal(pair.pageWidthMm, 210);
  assert.equal(pair.pageHeightMm, 297);
  assert.equal(pair.cards.length, 2);

  for (const card of pair.cards) {
    assert.equal(card.width, ID_CARD_MM.width);
    assert.equal(card.height, ID_CARD_MM.height);
    assert.ok(card.x > 0 && card.x + card.width < 210);
    assert.ok(card.y > 0 && card.y + card.height < 297);
    // Horizontally centered
    assert.ok(Math.abs(card.x - (210 - card.width - card.x)) < 1e-6);
  }

  assert.ok(pair.cards[1].y > pair.cards[0].y + pair.cards[0].height, 'back card sits below front');
});

test('computeOutputDimensionsFromCorners respects maxEdge and tilted geometry', () => {
  const full = getDefaultCropCornersForMode('passport', 4000, 3000);
  assert.equal(isFullCorners(full), true);

  const dims = computeOutputDimensionsFromCorners(
    [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.6 },
      { x: 0.1, y: 0.6 },
    ],
    2000,
    2000,
    1200
  );
  assert.equal(dims.width, 1200);
  assert.equal(dims.height, 750);
});
