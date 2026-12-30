import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import {
  computePageNumberCoords,
  computeWatermarkTileCenters,
  formatPageNumberText,
  hexToRgb01,
  parseMultiRangeGroups,
  parsePageRanges,
  removeWhiteBackgroundFromPixels,
  shouldSkipPageNumber,
} from './pdfRange.ts';
import { applyWatermarkAndPageNumbers, mergePdfPages, extractPdfPages } from './pdfSuiteEngine.ts';

test('parsePageRanges parses single pages, ranges, and rejects out-of-bounds values', () => {
  assert.deepEqual(parsePageRanges('1-3, 5, 8-10', 10), { pages: [1, 2, 3, 5, 8, 9, 10] });
  assert.deepEqual(parsePageRanges('3-1, 2', 5), { pages: [3, 2, 1] });
  assert.ok(parsePageRanges('1, 9', 5).error);
  assert.ok(parsePageRanges('abc', 5).error);
  assert.ok(parsePageRanges('', 5).error);
});

test('parseMultiRangeGroups builds separate split groups cleanly', () => {
  const res = parseMultiRangeGroups('1-2, 3-5, 6', 6);
  assert.equal(res.error, undefined);
  assert.deepEqual(res.groups, [
    { label: 'pages-1-2', pages: [1, 2] },
    { label: 'pages-3-5', pages: [3, 4, 5] },
    { label: 'pages-6', pages: [6] },
  ]);
});

test('formatPageNumberText and skip cover page helper work accurately', () => {
  assert.equal(formatPageNumberText('plain', 2, 5), '2');
  assert.equal(formatPageNumberText('slash', 2, 5), '2 / 5');
  assert.equal(formatPageNumberText('of', 2, 5), 'Page 2 of 5');
  assert.equal(shouldSkipPageNumber(0, true), true);
  assert.equal(shouldSkipPageNumber(1, true), false);
  assert.equal(shouldSkipPageNumber(0, false), false);
});

test('computePageNumberCoords places all 6 anchors inside page bounds', () => {
  const positions = [
    'top-left',
    'top-center',
    'top-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ] as const;
  for (const pos of positions) {
    const { x, y } = computePageNumberCoords(pos, 595, 842, 24, 60, 12);
    assert.ok(x >= 0 && x <= 595, `x out of bounds for ${pos}`);
    assert.ok(y >= 0 && y <= 842, `y out of bounds for ${pos}`);
  }
});

test('hexToRgb01 converts 3 and 6 digit hex codes cleanly', () => {
  assert.deepEqual(hexToRgb01('#ff0000'), { r: 1, g: 0, b: 0 });
  assert.deepEqual(hexToRgb01('#000'), { r: 0, g: 0, b: 0 });
});

test('removeWhiteBackgroundFromPixels removes white paper while preserving colored ink', () => {
  // Pixel 0: pure white paper -> alpha becomes 0
  // Pixel 1: royal blue ink -> alpha stays 255
  const px = new Uint8ClampedArray([252, 252, 250, 255, 22, 68, 195, 255]);
  removeWhiteBackgroundFromPixels(px, 50);
  assert.equal(px[3], 0);
  assert.equal(px[7], 255);
});

test('computeWatermarkTileCenters generates multiple staggered positions', () => {
  const tiles = computeWatermarkTileCenters(595, 842, 160, 40);
  assert.ok(tiles.length >= 6);
});

test('mergePdfPages, extractPdfPages, and applyWatermarkAndPageNumbers round-trip valid PDFs', async () => {
  const makePdf = async (count: number) => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < count; i += 1) doc.addPage([400, 600]);
    return doc.save();
  };

  const a = await makePdf(2);
  const b = await makePdf(1);
  const map = new Map<string, Uint8Array>([
    ['a', a],
    ['b', b],
  ]);

  const mergedBlob = await mergePdfPages(map, [
    { fileId: 'a', pageIndex0: 0, rotation: 0 },
    { fileId: 'b', pageIndex0: 0, rotation: 90 },
    { fileId: 'a', pageIndex0: 1, rotation: 0 },
  ]);
  const mergedBytes = new Uint8Array(await mergedBlob.arrayBuffer());
  const mergedDoc = await PDFDocument.load(mergedBytes);
  assert.equal(mergedDoc.getPageCount(), 3);
  assert.equal(mergedDoc.getPage(1).getRotation().angle, 90);

  const extractedBlob = await extractPdfPages(mergedBytes, [1, 3]);
  const extractedDoc = await PDFDocument.load(new Uint8Array(await extractedBlob.arrayBuffer()));
  assert.equal(extractedDoc.getPageCount(), 2);

  const wmBlob = await applyWatermarkAndPageNumbers(
    mergedBytes,
    {
      enabled: true,
      text: 'CONFIDENTIAL',
      fontSize: 42,
      opacityPct: 30,
      rotationDeg: -45,
      colorHex: '#ef4444',
      layout: 'tiled',
    },
    {
      enabled: true,
      format: 'of',
      position: 'bottom-center',
      fontSize: 11,
      colorHex: '#334155',
      marginPts: 24,
      skipCoverPage: true,
    }
  );
  assert.ok(wmBlob.size > mergedBytes.length);
  const wmDoc = await PDFDocument.load(new Uint8Array(await wmBlob.arrayBuffer()));
  assert.equal(wmDoc.getPageCount(), 3);
});
