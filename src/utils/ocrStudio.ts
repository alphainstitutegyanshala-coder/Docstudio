import { jsPDF } from 'jspdf';
import { canvasToBlob } from './imageIo';

export type OcrFontId = 'sans' | 'serif' | 'mono' | 'cursive' | 'devanagari';
export type OcrAlign = 'left' | 'center' | 'justify';
export type OcrLanguage = 'auto' | 'hindi' | 'english' | 'hinglish';
export type OcrExportFormat = 'pdf' | 'txt' | 'png' | 'jpg';

export interface OcrFontOption {
  id: OcrFontId;
  label: string;
  shortLabel: string;
  cssFamily: string;
  sample: string;
}

export const OCR_FONT_OPTIONS: readonly OcrFontOption[] = [
  {
    id: 'sans',
    label: 'Modern Sans',
    shortLabel: 'Sans',
    cssFamily: '"Inter", system-ui, -apple-system, sans-serif',
    sample: 'Aa',
  },
  {
    id: 'serif',
    label: 'Classic Serif',
    shortLabel: 'Serif',
    cssFamily: '"Merriweather", Georgia, "Times New Roman", serif',
    sample: 'Aa',
  },
  {
    id: 'mono',
    label: 'Typewriter Mono',
    shortLabel: 'Mono',
    cssFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace',
    sample: 'Aa',
  },
  {
    id: 'cursive',
    label: 'Cursive / Stylish',
    shortLabel: 'Cursive',
    cssFamily: '"Kalam", cursive',
    sample: 'Aa',
  },
  {
    id: 'devanagari',
    label: 'Hindi / Devanagari',
    shortLabel: 'हिंदी / En',
    cssFamily: '"Noto Sans Devanagari", "Inter", system-ui, sans-serif',
    sample: 'अआ',
  },
];

export const OCR_TEXT_COLORS: readonly { id: string; label: string; hex: string }[] = [
  { id: 'ink', label: 'Ink Black', hex: '#0f172a' },
  { id: 'royal', label: 'Royal Blue', hex: '#1d4ed8' },
  { id: 'indigo', label: 'Deep Indigo', hex: '#3730a3' },
  { id: 'plum', label: 'Purple', hex: '#7e22ce' },
  { id: 'rose', label: 'Rose Ink', hex: '#be123c' },
  { id: 'forest', label: 'Forest Green', hex: '#047857' },
];

export const OCR_LANGUAGE_OPTIONS: readonly { id: OcrLanguage; label: string }[] = [
  { id: 'auto', label: 'Auto Detect' },
  { id: 'hindi', label: 'Hindi (हिंदी)' },
  { id: 'english', label: 'English' },
  { id: 'hinglish', label: 'Hinglish' },
];

export interface OcrStyleSettings {
  fontFamily: OcrFontId;
  fontSizePt: number;
  lineSpacing: number;
  textColor: string;
  align: OcrAlign;
}

export type OcrFigureAlign = 'left' | 'center' | 'right';
export type OcrFigureFilter = 'clean-ink' | 'original';

export interface OcrFigure {
  id: string;
  label: string;
  sourcePageId?: string;
  box_2d?: [number, number, number, number];
  origDataUrl: string;
  cleanDataUrl: string;
  width: number;
  height: number;
  sizePct: number; // 25..100
  align: OcrFigureAlign;
  filter: OcrFigureFilter;
}

export type OcrDocumentSegment =
  | { type: 'text'; text: string }
  | { type: 'figure'; markerId: string; figure?: OcrFigure };

export interface TextStats {
  words: number;
  chars: number;
  lines: number;
}

export function getOcrFontCss(fontId: OcrFontId): string {
  return OCR_FONT_OPTIONS.find((f) => f.id === fontId)?.cssFamily ?? OCR_FONT_OPTIONS[0].cssFamily;
}

export function countTextStats(text: string): TextStats {
  const trimmed = text.trim();
  if (!trimmed) {
    return { words: 0, chars: 0, lines: 0 };
  }
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const lines = text.split('\n').length;
  return { words, chars: text.length, lines };
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  'n': 'ⁿ',
  'i': 'ⁱ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  'a': 'ₐ',
  'e': 'ₑ',
  'h': 'ₕ',
  'i': 'ᵢ',
  'j': 'ⱼ',
  'k': 'ₖ',
  'l': 'ₗ',
  'm': 'ₘ',
  'n': 'ₙ',
  'o': 'ₒ',
  'p': 'ₚ',
  'r': 'ᵣ',
  's': 'ₛ',
  't': 'ₜ',
  'u': 'ᵤ',
  'v': 'ᵥ',
  'x': 'ₓ',
};

const LATEX_SYMBOL_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [/\\varepsilon(?![a-zA-Z])/g, 'ε'],
  [/\\epsilon(?![a-zA-Z])/g, 'ε'],
  [/\\sigma(?![a-zA-Z])/g, 'σ'],
  [/\\Sigma(?![a-zA-Z])/g, 'Σ'],
  [/\\alpha(?![a-zA-Z])/g, 'α'],
  [/\\beta(?![a-zA-Z])/g, 'β'],
  [/\\gamma(?![a-zA-Z])/g, 'γ'],
  [/\\Gamma(?![a-zA-Z])/g, 'Γ'],
  [/\\delta(?![a-zA-Z])/g, 'δ'],
  [/\\Delta(?![a-zA-Z])/g, 'Δ'],
  [/\\theta(?![a-zA-Z])/g, 'θ'],
  [/\\Theta(?![a-zA-Z])/g, 'Θ'],
  [/\\lambda(?![a-zA-Z])/g, 'λ'],
  [/\\Lambda(?![a-zA-Z])/g, 'Λ'],
  [/\\mu(?![a-zA-Z])/g, 'μ'],
  [/\\nu(?![a-zA-Z])/g, 'ν'],
  [/\\xi(?![a-zA-Z])/g, 'ξ'],
  [/\\pi(?![a-zA-Z])/g, 'π'],
  [/\\Pi(?![a-zA-Z])/g, 'Π'],
  [/\\rho(?![a-zA-Z])/g, 'ρ'],
  [/\\tau(?![a-zA-Z])/g, 'τ'],
  [/\\varphi(?![a-zA-Z])/g, 'φ'],
  [/\\phi(?![a-zA-Z])/g, 'φ'],
  [/\\Phi(?![a-zA-Z])/g, 'Φ'],
  [/\\psi(?![a-zA-Z])/g, 'ψ'],
  [/\\omega(?![a-zA-Z])/g, 'ω'],
  [/\\Omega(?![a-zA-Z])/g, 'Ω'],
  [/\\infty(?![a-zA-Z])/g, '∞'],
  [/\\pm(?![a-zA-Z])/g, '±'],
  [/\\mp(?![a-zA-Z])/g, '∓'],
  [/\\times(?![a-zA-Z])/g, '×'],
  [/\\cdot(?![a-zA-Z])/g, '·'],
  [/\\div(?![a-zA-Z])/g, '÷'],
  [/\\leq?(?![a-zA-Z])/g, '≤'],
  [/\\geq?(?![a-zA-Z])/g, '≥'],
  [/\\neq?(?![a-zA-Z])/g, '≠'],
  [/\\approx(?![a-zA-Z])/g, '≈'],
  [/\\equiv(?![a-zA-Z])/g, '≡'],
  [/\\propto(?![a-zA-Z])/g, '∝'],
  [/\\rightarrow(?![a-zA-Z])|\\to(?![a-zA-Z])/g, '→'],
  [/\\leftarrow(?![a-zA-Z])/g, '←'],
  [/\\Rightarrow(?![a-zA-Z])|\\implies(?![a-zA-Z])/g, '⇒'],
  [/\\Leftrightarrow(?![a-zA-Z])|\\iff(?![a-zA-Z])/g, '⇔'],
  [/\\sum(?![a-zA-Z])/g, '∑'],
  [/\\prod(?![a-zA-Z])/g, '∏'],
  [/\\int(?![a-zA-Z])/g, '∫'],
  [/\\partial(?![a-zA-Z])/g, '∂'],
  [/\\nabla(?![a-zA-Z])/g, '∇'],
  [/\\forall(?![a-zA-Z])/g, '∀'],
  [/\\exists(?![a-zA-Z])/g, '∃'],
  [/\\in(?![a-zA-Z])/g, '∈'],
  [/\\notin(?![a-zA-Z])/g, '∉'],
  [/\\subset(?![a-zA-Z])/g, '⊂'],
  [/\\cup(?![a-zA-Z])/g, '∪'],
  [/\\cap(?![a-zA-Z])/g, '∩'],
  [/\\perp(?![a-zA-Z])/g, '⊥'],
  [/\\parallel(?![a-zA-Z])/g, '∥'],
  [/\\angle(?![a-zA-Z])/g, '∠'],
  [/\\degree(?![a-zA-Z])|\^\\circ(?![a-zA-Z])|\\circ(?![a-zA-Z])/g, '°'],
  [/\\quad|\\qquad|\\,|\\;|\\!|\\:/g, ' '],
];

function toUnicodeMap(input: string, table: Record<string, string>): string | null {
  let out = '';
  for (const ch of input) {
    if (ch === ' ') continue;
    const mapped = table[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

function formatFraction(num: string, den: string): string {
  const n = num.trim();
  const d = den.trim();
  const needsNumParens = /[+\-]|(?:\s+[+\-]\s+)/.test(n);
  const needsDenParens = /[+\-\s×·/]/.test(d);
  return `${needsNumParens ? `(${n})` : n} / ${needsDenParens ? `(${d})` : d}`;
}

/**
 * Converts accidental LaTeX math snippets returned by OCR into clean, readable Unicode math.
 * Preserves regular currency amounts (e.g. $50), line breaks, and Devanagari/English text.
 */
export function sanitizeMathToUnicode(raw: string): string {
  if (!raw) return '';

  // Protect [[FIG_X]] markers so subscript/superscript converters never mutate them
  const protectedMarkers: string[] = [];
  let s = raw.replace(/\[\[\s*FIG_[A-Za-z0-9_]+\s*\]\]/gi, (match) => {
    const token = `\uE000FIGTOK${protectedMarkers.length}\uE001`;
    protectedMarkers.push(match.replace(/\s+/g, '').toUpperCase());
    return token;
  });

  // Strip display math delimiters: $$...$$, \[...\], \(...\)
  s = s.replace(/\$\$([\s\S]*?)\$\$/g, '$1');
  s = s.replace(/\\\[([\s\S]*?)\\\]/g, '$1');
  s = s.replace(/\\\(([\s\S]*?)\\\)/g, '$1');

  // Strip paired inline $...$ only when it looks like math (contains letter, backslash, or math operator)
  s = s.replace(/\$([^$\n]+?)\$/g, (full, inner: string) => {
    const trimmed = inner.trim();
    if (!trimmed) return full;
    if (/^[0-9.,\s]+$/.test(trimmed)) return full;
    if (/[\\=<>^_+\-*/a-zA-Z]/.test(trimmed)) return inner;
    return full;
  });

  // Remove sizing directives & text wrappers
  s = s.replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, '');
  s = s.replace(/\\(?:text|mathrm|mathbf|mathit|vec|hat|bar|overline|underline)\{([^{}]+)\}/g, '$1');

  // Convert nested \frac{a}{b} / \dfrac{a}{b} / \tfrac{a}{b}
  for (let pass = 0; pass < 3; pass += 1) {
    const next = s.replace(/\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_m, a: string, b: string) =>
      formatFraction(a, b)
    );
    if (next === s) break;
    s = next;
  }

  // Convert \sqrt{...}
  s = s.replace(/\\sqrt\{([^{}]+)\}/g, (_m, inner: string) => {
    const trimmed = inner.trim();
    return trimmed.length <= 2 ? `√${trimmed}` : `√(${trimmed})`;
  });

  // Replace Greek letters & math operators
  for (const [pattern, replacement] of LATEX_SYMBOL_REPLACEMENTS) {
    s = s.replace(pattern, replacement);
  }

  // Convert superscripts ^{...} and ^x
  s = s.replace(/\^\{([^{}]+)\}/g, (full, inner: string) => {
    return toUnicodeMap(inner, SUPERSCRIPT_MAP) ?? full;
  });
  s = s.replace(/\^([0-9ni+-])/g, (full, ch: string) => SUPERSCRIPT_MAP[ch] ?? full);

  // Convert subscripts _{...} and _x
  s = s.replace(/_\{([^{}]+)\}/g, (full, inner: string) => {
    return toUnicodeMap(inner, SUBSCRIPT_MAP) ?? full;
  });
  s = s.replace(/_([0-9aehijklmnoprstuvx])/g, (full, ch: string) => SUBSCRIPT_MAP[ch] ?? full);

  // Remove stray backslashes before standalone spaces or braces
  s = s.replace(/\\([{}])/g, '$1');
  s = s.replace(/[ \t]{2,}/g, ' ');

  // Restore protected [[FIG_X]] markers cleanly
  s = s.replace(/\uE000FIGTOK(\d+)\uE001/g, (_m, idxStr: string) => {
    return protectedMarkers[Number(idxStr)] ?? '';
  });

  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, '').replace(/^[ \t]+(?=[A-Za-z0-9\u0900-\u097FσθαβγδλμπρΔ∑∫√\[])/g, ''))
    .join('\n')
    .trim();
}

/**
 * Computes a clamped pixel crop rectangle from normalized 0-1000 [ymin, xmin, ymax, xmax]
 * coordinates with safety padding (default 3.5%) on all sides so outer labels/arrows aren't clipped.
 */
export function computePaddedCropRect(
  box2d: [number, number, number, number],
  imgW: number,
  imgH: number,
  padRatio = 0.035
): { sx: number; sy: number; sw: number; sh: number } {
  const [rawY1, rawX1, rawY2, rawX2] = box2d;
  const y1 = Math.max(0, Math.min(1000, Math.min(rawY1, rawY2)));
  const y2 = Math.max(0, Math.min(1000, Math.max(rawY1, rawY2)));
  const x1 = Math.max(0, Math.min(1000, Math.min(rawX1, rawX2)));
  const x2 = Math.max(0, Math.min(1000, Math.max(rawX1, rawX2)));

  const boxW = Math.max(10, x2 - x1);
  const boxH = Math.max(10, y2 - y1);
  const padX = Math.max(boxW * padRatio, 12);
  const padY = Math.max(boxH * padRatio, 12);

  const px1 = Math.max(0, x1 - padX);
  const py1 = Math.max(0, y1 - padY);
  const px2 = Math.min(1000, x2 + padX);
  const py2 = Math.min(1000, y2 + padY);

  const sx = Math.max(0, Math.floor((px1 / 1000) * imgW));
  const sy = Math.max(0, Math.floor((py1 / 1000) * imgH));
  const ex = Math.min(imgW, Math.ceil((px2 / 1000) * imgW));
  const ey = Math.min(imgH, Math.ceil((py2 / 1000) * imgH));

  return {
    sx,
    sy,
    sw: Math.max(1, ex - sx),
    sh: Math.max(1, ey - sy),
  };
}

/**
 * Splits transcribed OCR text into ordered text and figure segments around [[FIG_X]] markers.
 */
export function parseTextWithFigureMarkers(
  text: string,
  figures: ReadonlyArray<OcrFigure>
): OcrDocumentSegment[] {
  const figureMap = new Map<string, OcrFigure>();
  for (const fig of figures) {
    figureMap.set(fig.id.toUpperCase(), fig);
  }

  const segments: OcrDocumentSegment[] = [];
  const markerRe = /\[\[\s*(FIG_[A-Za-z0-9_]+)\s*\]\]/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = markerRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const chunk = text.slice(lastIndex, match.index);
      if (chunk.length > 0) {
        segments.push({ type: 'text', text: chunk });
      }
    }
    const markerId = match[1].toUpperCase();
    segments.push({
      type: 'figure',
      markerId,
      figure: figureMap.get(markerId),
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return segments;
}

/**
 * Cleanly replaces [[FIG_X]] markers with readable [Figure] labels for plain TXT exports.
 */
export function stripFigureMarkersForTxt(
  text: string,
  figures: ReadonlyArray<OcrFigure> = []
): string {
  const byId = new Map(figures.map((f) => [f.id.toUpperCase(), f.label]));
  return text.replace(/\[\[\s*(FIG_[A-Za-z0-9_]+)\s*\]\]/gi, (_m, idRaw: string) => {
    const label = byId.get(idRaw.toUpperCase());
    return label ? `[Figure: ${label}]` : '[Figure]';
  });
}

function loadImgElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image for figure crop.'));
    img.src = src;
  });
}

/**
 * Applies a fast "Clean Ink (White BG)" paper-whitening filter to a cropped diagram canvas
 * so light grey/blue notebook paper turns pure white while pen ink stays crisp and dark.
 */
function applyCleanInkFilter(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return sourceCanvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(sourceCanvas, 0, 0);

  // Sample coarse paper background on a small canvas (bright-biased to avoid darkening ink strokes)
  const bgW = Math.max(8, Math.round(w / 24));
  const bgH = Math.max(8, Math.round(h / 24));
  const small = document.createElement('canvas');
  small.width = bgW;
  small.height = bgH;
  const sCtx = small.getContext('2d', { willReadFrequently: true });

  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = w;
  bgCanvas.height = h;
  const bgCtx = bgCanvas.getContext('2d', { willReadFrequently: true });

  if (!sCtx || !bgCtx) return out;

  sCtx.drawImage(out, 0, 0, bgW, bgH);
  const sData = sCtx.getImageData(0, 0, bgW, bgH);
  const sd = sData.data;
  const copy = new Uint8ClampedArray(sd);
  for (let y = 0; y < bgH; y += 1) {
    for (let x = 0; x < bgW; x += 1) {
      let maxR = 0;
      let maxG = 0;
      let maxB = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = Math.min(bgH - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = Math.min(bgW - 1, Math.max(0, x + dx));
          const i = (yy * bgW + xx) * 4;
          if (copy[i] > maxR) maxR = copy[i];
          if (copy[i + 1] > maxG) maxG = copy[i + 1];
          if (copy[i + 2] > maxB) maxB = copy[i + 2];
        }
      }
      const o = (y * bgW + x) * 4;
      sd[o] = maxR;
      sd[o + 1] = maxG;
      sd[o + 2] = maxB;
    }
  }
  sCtx.putImageData(sData, 0, 0);

  bgCtx.imageSmoothingEnabled = true;
  bgCtx.imageSmoothingQuality = 'high';
  bgCtx.drawImage(small, 0, 0, w, h);

  const fgImg = ctx.getImageData(0, 0, w, h);
  const bgImg = bgCtx.getImageData(0, 0, w, h);
  const px = fgImg.data;
  const bg = bgImg.data;

  for (let i = 0; i < px.length; i += 4) {
    const br = Math.max(55, bg[i]);
    const bgG = Math.max(55, bg[i + 1]);
    const bb = Math.max(55, bg[i + 2]);

    // Normalize out grey/blue notebook paper tint cleanly to white
    let r = (px[i] / br) * 255;
    let g = (px[i + 1] / bgG) * 255;
    let b = (px[i + 2] / bb) * 255;

    // Stretch contrast cleanly so faint pencil/pen pops
    r = ((r - 36) / 192) * 255;
    g = ((g - 36) / 192) * 255;
    b = ((b - 36) / 192) * 255;

    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);

    if (luma > 218 && chroma < 32) {
      px[i] = 255;
      px[i + 1] = 255;
      px[i + 2] = 255;
    } else {
      // Slightly enrich colored diagram lines (blue/red ink) and deepen dark strokes
      const sat = 1.25;
      const darkPull = luma < 150 ? 0.86 : 1;
      px[i] = Math.min(255, Math.max(0, Math.round((luma + (r - luma) * sat) * darkPull)));
      px[i + 1] = Math.min(255, Math.max(0, Math.round((luma + (g - luma) * sat) * darkPull)));
      px[i + 2] = Math.min(255, Math.max(0, Math.round((luma + (b - luma) * sat) * darkPull)));
    }
    px[i + 3] = 255;
  }

  ctx.putImageData(fgImg, 0, 0);
  return out;
}

/**
 * Crops a figure from the original high-resolution page image with safety padding
 * and pre-computes both Original and Clean Ink (White BG) JPEG data URLs.
 */
export async function cropFigureFromImageSource(
  imageSrc: string,
  box2d: [number, number, number, number],
  options: {
    id: string;
    label: string;
    sourcePageId?: string;
    padRatio?: number;
  }
): Promise<OcrFigure> {
  const img = await loadImgElement(imageSrc);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const { sx, sy, sw, sh } = computePaddedCropRect(
    box2d,
    srcW,
    srcH,
    options.padRatio ?? 0.035
  );

  // Cap very large crops to 1400px long edge so A4 PDFs stay crisp and compact
  const scale = Math.min(1, 1400 / Math.max(sw, sh, 1));
  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = outW;
  cropCanvas.height = outH;
  const ctx = cropCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable for cropping figure.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  const origDataUrl = cropCanvas.toDataURL('image/jpeg', 0.92);
  const cleanCanvas = applyCleanInkFilter(cropCanvas);
  const cleanDataUrl = cleanCanvas.toDataURL('image/jpeg', 0.92);

  return {
    id: options.id,
    label: options.label,
    sourcePageId: options.sourcePageId,
    box_2d: box2d,
    origDataUrl,
    cleanDataUrl,
    width: outW,
    height: outH,
    sizePct: 68,
    align: 'center',
    filter: 'clean-ink',
  };
}

const A4_W = 1654; // 200 DPI A4
const A4_H = 2339;
const PT_TO_PX = 200 / 72;

function wrapLinesForCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const result: string[] = [];
  for (const rawLine of text.split('\n')) {
    if (rawLine.trim() === '') {
      result.push('');
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) result.push(current);
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) result.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) result.push(current);
  }
  return result;
}

function drawStyledLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  x: number,
  y: number,
  maxWidth: number,
  align: OcrAlign,
  isLastLine: boolean
) {
  if (!line) return;
  if (align === 'center') {
    ctx.textAlign = 'center';
    ctx.fillText(line, x + maxWidth / 2, y);
  } else if (align === 'justify' && !isLastLine) {
    const words = line.trim().split(/\s+/);
    if (words.length <= 1) {
      ctx.textAlign = 'left';
      ctx.fillText(line, x, y);
      return;
    }
    const wordsW = words.reduce((sum, w) => sum + ctx.measureText(w).width, 0);
    const gap = Math.max(0, (maxWidth - wordsW) / (words.length - 1));
    ctx.textAlign = 'left';
    let cx = x;
    for (const w of words) {
      ctx.fillText(w, cx, y);
      cx += ctx.measureText(w).width + gap;
    }
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(line, x, y);
  }
}

export async function renderOcrPagesToCanvases(
  text: string,
  style: OcrStyleSettings,
  figures: ReadonlyArray<OcrFigure> = []
): Promise<HTMLCanvasElement[]> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font ready failures
    }
  }

  const fontCss = getOcrFontCss(style.fontFamily);
  const fontSizePx = Math.round(style.fontSizePt * PT_TO_PX);
  const lineHeight = Math.round(fontSizePx * style.lineSpacing);
  const marginX = 132;
  const marginY = 148;
  const maxWidth = A4_W - marginX * 2;
  const maxBottomY = A4_H - marginY;

  const makePage = () => {
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas rendering is unavailable in this browser.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, A4_W, A4_H);
    ctx.font = `400 ${fontSizePx}px ${fontCss}`;
    ctx.fillStyle = style.textColor;
    ctx.textBaseline = 'top';
    return { canvas, ctx };
  };

  const first = makePage();
  const pages: Array<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> = [first];
  let curr = first;
  let y = marginY;

  const segments = parseTextWithFigureMarkers(text, figures);

  // Preload figure images referenced in text
  const loadedFigures = new Map<string, HTMLImageElement>();
  for (const seg of segments) {
    if (seg.type === 'figure' && seg.figure && !loadedFigures.has(seg.markerId)) {
      const src =
        seg.figure.filter === 'clean-ink' ? seg.figure.cleanDataUrl : seg.figure.origDataUrl;
      try {
        loadedFigures.set(seg.markerId, await loadImgElement(src));
      } catch {
        // Skip unreadable figure
      }
    }
  }

  for (const seg of segments) {
    if (seg.type === 'text') {
      const chunk = seg.text.replace(/^\n+/, '').replace(/\n+$/, '');
      if (!chunk && seg.text.includes('\n')) {
        y += Math.round(lineHeight * 0.45);
        continue;
      }
      if (!chunk) continue;

      curr.ctx.font = `400 ${fontSizePx}px ${fontCss}`;
      const probeLines = wrapLinesForCanvas(curr.ctx, chunk, maxWidth);

      for (let i = 0; i < probeLines.length; i += 1) {
        const line = probeLines[i];
        if (y + lineHeight > maxBottomY && y > marginY) {
          curr = makePage();
          pages.push(curr);
          y = marginY;
        }
        curr.ctx.font = `400 ${fontSizePx}px ${fontCss}`;
        curr.ctx.fillStyle = style.textColor;
        curr.ctx.textBaseline = 'top';
        drawStyledLine(
          curr.ctx,
          line,
          marginX,
          y,
          maxWidth,
          style.align,
          i === probeLines.length - 1 || probeLines[i + 1] === ''
        );
        y += line === '' ? Math.round(lineHeight * 0.6) : lineHeight;
      }
      y += Math.round(lineHeight * 0.35);
    } else if (seg.figure) {
      const img = loadedFigures.get(seg.markerId);
      if (!img) continue;

      const sizeFraction = Math.max(0.25, Math.min(1, seg.figure.sizePct / 100));
      let drawW = Math.round(maxWidth * sizeFraction);
      const aspect = (img.naturalWidth || seg.figure.width || 1) / Math.max(1, img.naturalHeight || seg.figure.height || 1);
      let drawH = Math.round(drawW / aspect);
      const maxFigH = Math.round((maxBottomY - marginY) * 0.72);
      if (drawH > maxFigH) {
        drawH = maxFigH;
        drawW = Math.round(drawH * aspect);
      }

      const gapTop = Math.round(lineHeight * 0.4);
      const captionH = seg.figure.label ? Math.round(fontSizePx * 0.95) : 0;
      const totalBlockH = gapTop + drawH + captionH + Math.round(lineHeight * 0.45);

      if (y + totalBlockH > maxBottomY && y > marginY) {
        curr = makePage();
        pages.push(curr);
        y = marginY;
      } else {
        y += gapTop;
      }

      let drawX = marginX;
      if (seg.figure.align === 'center') {
        drawX = marginX + Math.round((maxWidth - drawW) / 2);
      } else if (seg.figure.align === 'right') {
        drawX = marginX + (maxWidth - drawW);
      }

      curr.ctx.drawImage(img, drawX, y, drawW, drawH);
      curr.ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      curr.ctx.lineWidth = 1.5;
      curr.ctx.strokeRect(drawX, y, drawW, drawH);
      y += drawH;

      if (seg.figure.label) {
        curr.ctx.font = `italic 400 ${Math.round(fontSizePx * 0.72)}px ${fontCss}`;
        curr.ctx.fillStyle = '#475569';
        curr.ctx.textAlign =
          seg.figure.align === 'center'
            ? 'center'
            : seg.figure.align === 'right'
              ? 'right'
              : 'left';
        const capX =
          seg.figure.align === 'center'
            ? drawX + drawW / 2
            : seg.figure.align === 'right'
              ? drawX + drawW
              : drawX;
        curr.ctx.fillText(seg.figure.label, capX, y + 8);
        curr.ctx.textAlign = 'left';
        y += captionH;
      }

      y += Math.round(lineHeight * 0.45);
    }
  }

  return pages.map((p) => p.canvas);
}

/**
 * Exports styled OCR text (with inline cropped figures) cleanly as compact crisp A4 PDF,
 * High-Res PNG, JPG, or TXT.
 */
export async function exportOcrDocument(
  text: string,
  style: OcrStyleSettings,
  format: OcrExportFormat,
  figures: ReadonlyArray<OcrFigure> = []
): Promise<{ blob: Blob; ext: string; pages: number }> {
  const cleanText = sanitizeMathToUnicode(text);
  if (format === 'txt') {
    return {
      blob: new Blob([stripFigureMarkersForTxt(cleanText, figures)], {
        type: 'text/plain;charset=utf-8',
      }),
      ext: 'txt',
      pages: 1,
    };
  }

  const canvases = await renderOcrPagesToCanvases(cleanText, style, figures);

  if (format === 'png') {
    return {
      blob: await canvasToBlob(canvases[0], 'png'),
      ext: 'png',
      pages: canvases.length,
    };
  }

  if (format === 'jpg') {
    return {
      blob: await canvasToBlob(canvases[0], 'jpeg', 0.92),
      ext: 'jpg',
      pages: canvases.length,
    };
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  canvases.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage('a4', 'portrait');
    const dataUrl = canvas.toDataURL('image/jpeg', 0.91);
    pdf.addImage(dataUrl, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  });

  return {
    blob: pdf.output('blob'),
    ext: 'pdf',
    pages: canvases.length,
  };
}
