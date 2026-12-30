import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateA4Placement,
  calculateSizeDelta,
  clampTargetKb,
  formatDisplayLabel,
  formatFileSize,
  formatLabelFromMime,
  formatSavedSummary,
  formatToExtension,
  formatToMime,
  getA4PageMetrics,
  getJpegExifOrientation,
  getOppositeImageFormat,
  isSupportedCompressorFile,
  isSupportedImageFile,
  isSupportedPdfFile,
  rasterFormatFromMime,
  reorderItem,
  sanitizeFileName,
} from './docMath';

test('getA4PageMetrics computes portrait and landscape areas with margins', () => {
  const portraitNone = getA4PageMetrics('portrait', 'none');
  assert.equal(portraitNone.pageWidth, 210);
  assert.equal(portraitNone.pageHeight, 297);
  assert.equal(portraitNone.contentWidth, 210);
  assert.equal(portraitNone.contentHeight, 297);

  const landscapeMed = getA4PageMetrics('landscape', 'medium');
  assert.equal(landscapeMed.pageWidth, 297);
  assert.equal(landscapeMed.pageHeight, 210);
  assert.equal(landscapeMed.margin, 20);
  assert.equal(landscapeMed.contentWidth, 257);
  assert.equal(landscapeMed.contentHeight, 170);
});

test('calculateA4Placement preserves aspect ratio and centers wide and tall images', () => {
  const wide = calculateA4Placement(4000, 2000, 'portrait', 'small');
  assert.equal(wide.margin, 10);
  assert.equal(wide.width, 190);
  assert.equal(wide.height, 95);
  assert.equal(wide.x, 10);
  assert.equal(wide.y, (297 - 95) / 2);

  const tall = calculateA4Placement(1000, 4000, 'landscape', 'none');
  assert.equal(tall.height, 210);
  assert.equal(tall.width, 52.5);
  assert.equal(tall.y, 0);
  assert.equal(tall.x, (297 - 52.5) / 2);
});

test('reorderItem swaps adjacent elements immutably and clamps edges', () => {
  const list = ['a', 'b', 'c'];
  assert.deepEqual(reorderItem(list, 0, 'up'), ['a', 'b', 'c']);
  assert.deepEqual(reorderItem(list, 2, 'down'), ['a', 'b', 'c']);
  assert.deepEqual(reorderItem(list, 0, 'down'), ['b', 'a', 'c']);
  assert.deepEqual(reorderItem(list, 2, 'up'), ['a', 'c', 'b']);
  assert.deepEqual(list, ['a', 'b', 'c']);
});

test('formatFileSize formats bytes, KB, and MB cleanly', () => {
  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(formatFileSize(256 * 1024), '256 KB');
  assert.equal(formatFileSize(2.5 * 1024 * 1024), '2.50 MB');
});

test('calculateSizeDelta and formatSavedSummary report exact reductions and increases', () => {
  assert.equal(calculateSizeDelta(1000, 400).label, '60% smaller');
  assert.equal(calculateSizeDelta(1000, 1250).label, '25% larger');
  assert.equal(calculateSizeDelta(1000, 1000).label, 'Same size');

  assert.deepEqual(formatSavedSummary(1000, 250), {
    savedPercentText: '75% saved',
    direction: 'smaller',
  });
  assert.deepEqual(formatSavedSummary(1000, 1200), {
    savedPercentText: '+20%',
    direction: 'larger',
  });
});

test('file support checks accept JPG, PNG, WEBP, and PDF accurately', () => {
  assert.equal(isSupportedImageFile({ type: 'image/jpeg', name: 'a.jpg' }), true);
  assert.equal(isSupportedImageFile({ type: 'image/png', name: 'b.png' }), true);
  assert.equal(isSupportedImageFile({ type: 'image/webp', name: 'c.webp' }), true);
  assert.equal(isSupportedImageFile({ type: 'application/pdf', name: 'd.pdf' }), false);

  assert.equal(isSupportedPdfFile({ type: 'application/pdf', name: 'd.pdf' }), true);
  assert.equal(isSupportedPdfFile({ type: '', name: 'report.PDF' }), true);
  assert.equal(isSupportedPdfFile({ type: 'image/png', name: 'b.png' }), false);

  assert.equal(isSupportedCompressorFile({ type: 'image/webp', name: 'c.webp' }), true);
  assert.equal(isSupportedCompressorFile({ type: 'application/pdf', name: 'd.pdf' }), true);
  assert.equal(isSupportedCompressorFile({ type: 'text/plain', name: 'notes.txt' }), false);
});

test('getJpegExifOrientation reads EXIF orientation tag and defaults to 1', () => {
  // Non-JPEG returns 1
  assert.equal(getJpegExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 1);

  // Synthetic minimal JPEG with APP1 EXIF Orientation = 6 (Rotate 90 CW) in big-endian
  const buf = new Uint8Array(40);
  const view = new DataView(buf.buffer);
  view.setUint16(0, 0xffd8, false); // SOI
  view.setUint16(2, 0xffe1, false); // APP1
  view.setUint16(4, 34, false); // length
  // "Exif\0\0"
  buf.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6);
  // TIFF header (big endian "MM", 0x002A, IFD offset 8)
  buf.set([0x4d, 0x4d, 0x00, 0x2a], 12);
  view.setUint32(16, 8, false);
  // IFD with 1 entry at offset 12 + 8 = 20
  view.setUint16(20, 1, false);
  view.setUint16(22, 0x0112, false); // Orientation tag
  view.setUint16(24, 3, false); // SHORT
  view.setUint32(26, 1, false); // count
  view.setUint16(30, 6, false); // Orientation = 6
  assert.equal(getJpegExifOrientation(buf), 6);
});

test('format and clamp helpers support WEBP and PDF cleanly', () => {
  assert.equal(clampTargetKb(5), 10);
  assert.equal(clampTargetKb(200), 200);
  assert.equal(clampTargetKb(NaN), 100);
  assert.equal(formatToMime('webp'), 'image/webp');
  assert.equal(formatToMime('pdf'), 'application/pdf');
  assert.equal(formatToExtension('webp'), 'webp');
  assert.equal(formatToExtension('pdf'), 'pdf');
  assert.equal(formatDisplayLabel('webp'), 'WEBP');
  assert.equal(formatDisplayLabel('pdf'), 'PDF');
  assert.equal(formatLabelFromMime('application/pdf'), 'PDF');
  assert.equal(formatLabelFromMime('image/webp'), 'WEBP');
  assert.equal(rasterFormatFromMime('image/webp'), 'webp');
  assert.equal(getOppositeImageFormat('image/webp'), 'jpeg');
  assert.equal(sanitizeFileName('Photo 2026.png', 'out', 'webp'), 'Photo-2026.webp');
});
