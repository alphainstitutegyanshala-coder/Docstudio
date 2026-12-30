import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OCR_FONT_OPTIONS,
  computePaddedCropRect,
  countTextStats,
  getOcrFontCss,
  parseTextWithFigureMarkers,
  sanitizeMathToUnicode,
  stripFigureMarkersForTxt,
  type OcrFigure,
} from './ocrStudio.ts';

test('countTextStats returns accurate word, character, and line counts including Devanagari', () => {
  assert.deepEqual(countTextStats(''), { words: 0, chars: 0, lines: 0 });
  assert.deepEqual(countTextStats('   \n  '), { words: 0, chars: 0, lines: 0 });

  const mixed = 'नमस्ते दुनिया\nHello world 2026';
  const stats = countTextStats(mixed);
  assert.equal(stats.words, 5);
  assert.equal(stats.lines, 2);
  assert.equal(stats.chars, mixed.length);
});

test('getOcrFontCss returns valid CSS family for every supported font option', () => {
  for (const font of OCR_FONT_OPTIONS) {
    const css = getOcrFontCss(font.id);
    assert.ok(css.length > 5);
  }
  assert.match(getOcrFontCss('cursive'), /Kalam/);
  assert.match(getOcrFontCss('devanagari'), /Noto Sans Devanagari/);
});

test('sanitizeMathToUnicode converts LaTeX formulas to clean Unicode without raw delimiters or mutating FIG markers', () => {
  const input = [
    'Gauss Law (गॉस का नियम)',
    '$$E = \\frac{\\sigma}{\\varepsilon_0}$$',
    '[[FIG_1]]',
    'For $r < R$: $E = \\left(\\frac{\\sigma r}{2 \\varepsilon_0}\\right)$',
    'Area = $\\pi r^2$, Price is $50',
    '\\Delta \\theta \\geq 0 \\text{ and } a \\neq b',
  ].join('\n');

  const out = sanitizeMathToUnicode(input);
  assert.ok(!out.includes('$$'), `Unexpected $$ in: ${out}`);
  assert.ok(!out.includes('\\frac'), `Unexpected \\frac in: ${out}`);
  assert.ok(!out.includes('\\left'), `Unexpected \\left in: ${out}`);
  assert.ok(!out.includes('\\right'), `Unexpected \\right in: ${out}`);
  assert.ok(!out.includes('\\sigma'), `Unexpected \\sigma in: ${out}`);
  assert.ok(out.includes('[[FIG_1]]'), `Expected [[FIG_1]] preserved in: ${out}`);
  assert.ok(out.includes('E = σ / ε₀'), `Expected clean E = σ / ε₀ in: ${out}`);
  assert.ok(out.includes('r < R'), `Expected r < R in: ${out}`);
  assert.ok(out.includes('π r²'), `Expected π r² in: ${out}`);
  assert.ok(out.includes('गॉस का नियम'), `Expected Devanagari preserved in: ${out}`);
  assert.ok(out.includes('$50'), `Expected currency $50 preserved in: ${out}`);
  assert.ok(out.includes('Δ θ ≥ 0 and a ≠ b'), `Expected Unicode operators in: ${out}`);
});

test('computePaddedCropRect adds safety padding and clamps to image bounds', () => {
  const rect = computePaddedCropRect([200, 100, 600, 500], 1000, 2000, 0.04);
  assert.ok(rect.sx < 100 && rect.sx >= 0);
  assert.ok(rect.sy < 400 && rect.sy >= 0);
  assert.ok(rect.sx + rect.sw > 500 && rect.sx + rect.sw <= 1000);
  assert.ok(rect.sy + rect.sh > 1200 && rect.sy + rect.sh <= 2000);

  const edge = computePaddedCropRect([0, 0, 1000, 1000], 800, 600, 0.05);
  assert.deepEqual(edge, { sx: 0, sy: 0, sw: 800, sh: 600 });
});

test('parseTextWithFigureMarkers splits inline figures and stripFigureMarkersForTxt cleans markers', () => {
  const figs: OcrFigure[] = [
    {
      id: 'FIG_1',
      label: 'Gaussian sphere',
      origDataUrl: 'data:image/jpeg;base64,a',
      cleanDataUrl: 'data:image/jpeg;base64,b',
      width: 200,
      height: 150,
      sizePct: 68,
      align: 'center',
      filter: 'clean-ink',
    },
  ];
  const sample = 'Heading\n[[FIG_1]]\nCaption below';
  const segs = parseTextWithFigureMarkers(sample, figs);
  assert.equal(segs.length, 3);
  assert.equal(segs[0].type, 'text');
  assert.equal(segs[1].type, 'figure');
  if (segs[1].type === 'figure') {
    assert.equal(segs[1].markerId, 'FIG_1');
    assert.equal(segs[1].figure?.label, 'Gaussian sphere');
  }
  assert.equal(segs[2].type, 'text');

  const txt = stripFigureMarkersForTxt(sample, figs);
  assert.ok(txt.includes('[Figure: Gaussian sphere]'));
  assert.ok(!txt.includes('[[FIG_1]]'));
  assert.ok(stripFigureMarkersForTxt('See [[FIG_9]]').includes('[Figure]'));
});
