import { jsPDF } from 'jspdf';
import type { LoadedImageItem } from './imageIo';

export type ScanDocMode = 'a4' | 'aadhaar' | 'pan' | 'passbook' | 'passport';
export type ScanEnhancePreset = 'original' | 'light' | 'magic' | 'bw';
export type ScanPageRotation = 0 | 90 | 180 | 270;
export type ScanPageSide = 'front' | 'back';
export type PdfPageSize = 'a4' | 'fit';
export type PdfMargin = 'none' | 'small' | 'normal';

export interface ScanPoint {
  x: number;
  y: number;
}

/** Normalized [0..1] quadrilateral corners ordered [topLeft, topRight, bottomRight, bottomLeft]. */
export type ScanCornerPoints = [ScanPoint, ScanPoint, ScanPoint, ScanPoint];

export interface ScanFilterSettings {
  preset: ScanEnhancePreset;
  /** -50..50 */
  brightness: number;
  /** -50..50 */
  contrast: number;
  /** 0..100 blend strength for active filter preset */
  intensity: number;
}

export interface EnhancedScanResult {
  dataUrl: string;
  width: number;
  height: number;
  estimatedBytes: number;
}

export interface ScanPdfExportOptions {
  docMode?: ScanDocMode;
  pageSize?: PdfPageSize;
  margin?: PdfMargin;
}

export const ID_CARD_MM = {
  width: 85.6,
  height: 53.98,
} as const;

export const ID_CARD_ASPECT = ID_CARD_MM.width / ID_CARD_MM.height;
export const PASSBOOK_ASPECT = 1.85;

export const DEFAULT_SCAN_FILTER_SETTINGS: ScanFilterSettings = {
  preset: 'magic',
  brightness: 0,
  contrast: 0,
  intensity: 100,
};

export const FULL_CORNERS: ScanCornerPoints = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

const MAX_SCAN_EDGE = 2000;

export function cloneCorners(corners: ScanCornerPoints): ScanCornerPoints {
  return [
    { x: corners[0].x, y: corners[0].y },
    { x: corners[1].x, y: corners[1].y },
    { x: corners[2].x, y: corners[2].y },
    { x: corners[3].x, y: corners[3].y },
  ];
}

export function clampCornerPoints(corners: ScanCornerPoints): ScanCornerPoints {
  const c = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  return [
    { x: c(corners[0].x), y: c(corners[0].y) },
    { x: c(corners[1].x), y: c(corners[1].y) },
    { x: c(corners[2].x), y: c(corners[2].y) },
    { x: c(corners[3].x), y: c(corners[3].y) },
  ];
}

export function getPdfMarginMm(margin: PdfMargin): number {
  if (margin === 'none') return 0;
  if (margin === 'normal') return 14;
  return 6;
}

export function normalizeRotation(deg: number): ScanPageRotation {
  const m = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (m === 90 || m === 180 || m === 270) return m;
  return 0;
}

export function isFullCorners(corners: ScanCornerPoints, eps = 0.005): boolean {
  return (
    Math.abs(corners[0].x) <= eps &&
    Math.abs(corners[0].y) <= eps &&
    Math.abs(corners[1].x - 1) <= eps &&
    Math.abs(corners[1].y) <= eps &&
    Math.abs(corners[2].x - 1) <= eps &&
    Math.abs(corners[2].y - 1) <= eps &&
    Math.abs(corners[3].x) <= eps &&
    Math.abs(corners[3].y - 1) <= eps
  );
}

export function isAxisAlignedCorners(corners: ScanCornerPoints, eps = 0.006): boolean {
  return (
    Math.abs(corners[0].y - corners[1].y) <= eps &&
    Math.abs(corners[3].y - corners[2].y) <= eps &&
    Math.abs(corners[0].x - corners[3].x) <= eps &&
    Math.abs(corners[1].x - corners[2].x) <= eps
  );
}

export function computeScanFilterCacheKey(
  settings: ScanFilterSettings,
  corners?: ScanCornerPoints,
  rotation: ScanPageRotation = 0
): string {
  const c = corners ?? FULL_CORNERS;
  const cKey = c.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join('|');
  return `${settings.preset}|b${settings.brightness}|c${settings.contrast}|i${settings.intensity}|r${rotation}|${cKey}`;
}

/**
 * Computes default crop corners matched to the active document mode aspect ratio.
 */
export function getDefaultCropCornersForMode(
  mode: ScanDocMode,
  imgW: number,
  imgH: number
): ScanCornerPoints {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const imgAspect = safeW / safeH;

  let targetAspect: number | null = null;
  let fillFactor = 0.88;

  if (mode === 'aadhaar' || mode === 'pan') {
    targetAspect = ID_CARD_ASPECT;
    fillFactor = 0.86;
  } else if (mode === 'passbook') {
    targetAspect = PASSBOOK_ASPECT;
    fillFactor = 0.9;
  } else if (mode === 'a4') {
    return [
      { x: 0.04, y: 0.04 },
      { x: 0.96, y: 0.04 },
      { x: 0.96, y: 0.96 },
      { x: 0.04, y: 0.96 },
    ];
  }

  if (targetAspect === null) {
    return cloneCorners(FULL_CORNERS);
  }

  let boxW: number;
  let boxH: number;
  if (imgAspect > targetAspect) {
    boxH = safeH * fillFactor;
    boxW = boxH * targetAspect;
  } else {
    boxW = safeW * fillFactor;
    boxH = boxW / targetAspect;
  }

  const x0 = (safeW - boxW) / 2 / safeW;
  const y0 = (safeH - boxH) / 2 / safeH;
  const x1 = x0 + boxW / safeW;
  const y1 = y0 + boxH / safeH;

  return clampCornerPoints([
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ]);
}

/**
 * Solves 3x3 projective homography matrix H mapping 4 source points -> 4 destination points
 * using Gaussian elimination with partial pivoting. Returns [h0..h8] row-major with h8 = 1.
 */
export function computeHomographyMatrix(
  src: ReadonlyArray<ScanPoint>,
  dst: ReadonlyArray<ScanPoint>
): number[] | null {
  if (src.length !== 4 || dst.length !== 4) return null;

  // Build 8x9 augmented matrix for A * h = b
  const m: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;
    m.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy, dx]);
    m.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy, dy]);
  }

  const n = 8;
  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxVal = Math.abs(m[col][col]);
    for (let row = col + 1; row < n; row += 1) {
      const val = Math.abs(m[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-10) return null;

    if (pivotRow !== col) {
      const tmp = m[col];
      m[col] = m[pivotRow];
      m[pivotRow] = tmp;
    }

    const pivot = m[col][col];
    for (let k = col; k <= n; k += 1) {
      m[col][k] /= pivot;
    }

    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = m[row][col];
      for (let k = col; k <= n; k += 1) {
        m[row][k] -= factor * m[col][k];
      }
    }
  }

  return [
    m[0][8],
    m[1][8],
    m[2][8],
    m[3][8],
    m[4][8],
    m[5][8],
    m[6][8],
    m[7][8],
    1,
  ];
}

export function applyHomography(h: ReadonlyArray<number>, pt: ScanPoint): ScanPoint {
  const denom = h[6] * pt.x + h[7] * pt.y + h[8];
  if (Math.abs(denom) < 1e-9) return { x: pt.x, y: pt.y };
  return {
    x: (h[0] * pt.x + h[1] * pt.y + h[2]) / denom,
    y: (h[3] * pt.x + h[4] * pt.y + h[5]) / denom,
  };
}

export function computeOutputDimensionsFromCorners(
  corners: ScanCornerPoints,
  srcW: number,
  srcH: number,
  maxEdge = MAX_SCAN_EDGE
): { width: number; height: number } {
  const px = corners.map((p) => ({ x: p.x * srcW, y: p.y * srcH }));
  const dist = (a: ScanPoint, b: ScanPoint) => Math.hypot(a.x - b.x, a.y - b.y);
  const topW = dist(px[0], px[1]);
  const botW = dist(px[3], px[2]);
  const leftH = dist(px[0], px[3]);
  const rightH = dist(px[1], px[2]);

  const rawW = Math.max(16, (topW + botW) / 2);
  const rawH = Math.max(16, (leftH + rightH) / 2);
  const scale = Math.min(1, maxEdge / Math.max(rawW, rawH, 1));
  return {
    width: Math.max(16, Math.round(rawW * scale)),
    height: Math.max(16, Math.round(rawH * scale)),
  };
}

/**
 * Exact ISO ID-1 real-size layout (85.6 × 53.98 mm) stacked & centered on A4 portrait (210 × 297 mm).
 */
export function computeIdCardPairLayoutMm(cardCount: number): {
  pageWidthMm: 210;
  pageHeightMm: 297;
  cards: Array<{ x: number; y: number; width: number; height: number }>;
} {
  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const clamped = Math.max(1, Math.min(2, cardCount));
  const w = ID_CARD_MM.width;
  const h = ID_CARD_MM.height;
  const gap = 22;
  const totalH = clamped === 1 ? h : h * 2 + gap;
  const startY = (pageHeightMm - totalH) / 2;
  const x = (pageWidthMm - w) / 2;

  const cards: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (let i = 0; i < clamped; i += 1) {
    cards.push({
      x,
      y: startY + i * (h + gap),
      width: w,
      height: h,
    });
  }
  return { pageWidthMm, pageHeightMm, cards };
}

function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return dataUrl.length;
  const b64Len = dataUrl.length - comma - 1;
  return Math.max(0, Math.round((b64Len * 3) / 4));
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode scanned page image.'));
    img.src = src;
  });
}

function quadArea(pts: ReadonlyArray<ScanPoint>): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function isConvexQuad(pts: ScanCornerPoints): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

/**
 * Lightweight on-device document edge detector.
 * Samples luminance & gradient magnitude at ~240px to locate a bright document or high-contrast
 * ID card resting on a background, returning normalized [TL, TR, BR, BL] corners.
 */
export async function detectDocumentEdges(
  imageSrc: string,
  fallbackMode: ScanDocMode = 'a4'
): Promise<ScanCornerPoints> {
  const img = await loadHtmlImage(imageSrc);
  const natW = img.naturalWidth || 1000;
  const natH = img.naturalHeight || 1000;
  const scale = Math.min(1, 240 / Math.max(natW, natH, 1));
  const w = Math.max(24, Math.round(natW * scale));
  const h = Math.max(24, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return getDefaultCropCornersForMode(fallbackMode, natW, natH);

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const luma = new Float32Array(w * h);

  for (let i = 0; i < w * h; i += 1) {
    const p = i * 4;
    luma[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  // Estimate border background color (mean RGB along outer ring)
  let bR = 0;
  let bG = 0;
  let bB = 0;
  let bCount = 0;
  const ring = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (x < ring || x >= w - ring || y < ring || y >= h - ring) {
        const p = (y * w + x) * 4;
        bR += data[p];
        bG += data[p + 1];
        bB += data[p + 2];
        bCount += 1;
      }
    }
  }
  if (bCount > 0) {
    bR /= bCount;
    bG /= bCount;
    bB /= bCount;
  }

  // Build strong candidate mask: pixels significantly distinct from border background OR strong Sobel edge
  const mask = new Uint8Array(w * h);
  const borderLuma = 0.299 * bR + 0.587 * bG + 0.114 * bB;
  let fgCount = 0;

  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      const colorDist = Math.hypot(data[p] - bR, data[p + 1] - bG, data[p + 2] - bB);
      const lumaDiff = Math.abs(luma[idx] - borderLuma);

      const gx =
        -luma[idx - w - 1] +
        luma[idx - w + 1] -
        2 * luma[idx - 1] +
        2 * luma[idx + 1] -
        luma[idx + w - 1] +
        luma[idx + w + 1];
      const gy =
        -luma[idx - w - 1] -
        2 * luma[idx - w] -
        luma[idx - w + 1] +
        luma[idx + w - 1] +
        2 * luma[idx + w] +
        luma[idx + w + 1];
      const edge = Math.hypot(gx, gy);

      if (colorDist > 42 || lumaDiff > 34 || edge > 115) {
        mask[idx] = 1;
        fgCount += 1;
      }
    }
  }

  const total = w * h;
  if (fgCount < total * 0.08 || fgCount > total * 0.94) {
    return getDefaultCropCornersForMode(fallbackMode, natW, natH);
  }

  // Find extreme quadrilateral corners using standard sum/diff projections
  // Skip tiny isolated noise pixels by requiring at least 3 active neighbors in 3x3 window
  let minSum = Infinity;
  let maxSum = -Infinity;
  let minDiff = Infinity;
  let maxDiff = -Infinity;

  let tl: ScanPoint = { x: 0.05, y: 0.05 };
  let tr: ScanPoint = { x: 0.95, y: 0.05 };
  let br: ScanPoint = { x: 0.95, y: 0.95 };
  let bl: ScanPoint = { x: 0.05, y: 0.95 };
  let found = 0;

  for (let y = 2; y < h - 2; y += 1) {
    for (let x = 2; x < w - 2; x += 1) {
      const idx = y * w + x;
      if (!mask[idx]) continue;

      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (mask[(y + dy) * w + (x + dx)]) neighbors += 1;
        }
      }
      if (neighbors < 5) continue;

      found += 1;
      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) {
        minSum = sum;
        tl = { x: x / (w - 1), y: y / (h - 1) };
      }
      if (sum > maxSum) {
        maxSum = sum;
        br = { x: x / (w - 1), y: y / (h - 1) };
      }
      if (diff > maxDiff) {
        maxDiff = diff;
        tr = { x: x / (w - 1), y: y / (h - 1) };
      }
      if (diff < minDiff) {
        minDiff = diff;
        bl = { x: x / (w - 1), y: y / (h - 1) };
      }
    }
  }

  const candidate = clampCornerPoints([tl, tr, br, bl]);
  const area = quadArea(candidate);

  if (found < 60 || !isConvexQuad(candidate) || area < 0.14 || area > 0.96) {
    return getDefaultCropCornersForMode(fallbackMode, natW, natH);
  }

  return candidate;
}

function renderRotatedCanvas(source: HTMLCanvasElement, rotation: ScanPageRotation): HTMLCanvasElement {
  if (rotation === 0) return source;

  const swap = rotation === 90 || rotation === 270;
  const out = document.createElement('canvas');
  out.width = swap ? source.height : source.width;
  out.height = swap ? source.width : source.height;
  const ctx = out.getContext('2d');
  if (!ctx) return source;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}

/**
 * Perspective-warps a quadrilateral crop from `imageSrc` onto a crisp rectangular canvas
 * using inverse homography with bilinear interpolation, then applies quarter-turn rotation.
 */
export async function warpAndRotateImageToCanvas(
  imageSrc: string,
  corners: ScanCornerPoints = FULL_CORNERS,
  rotation: ScanPageRotation = 0,
  maxEdge = MAX_SCAN_EDGE
): Promise<HTMLCanvasElement> {
  const img = await loadHtmlImage(imageSrc);
  const natW = img.naturalWidth || 1;
  const natH = img.naturalHeight || 1;
  const safeCorners = clampCornerPoints(corners);

  if (isFullCorners(safeCorners)) {
    const scale = Math.min(1, maxEdge / Math.max(natW, natH, 1));
    const outW = Math.max(1, Math.round(natW * scale));
    const outH = Math.max(1, Math.round(natH * scale));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas is unavailable in this browser.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);
    return renderRotatedCanvas(c, rotation);
  }

  // Fast path for axis-aligned rectangle crop
  if (isAxisAlignedCorners(safeCorners)) {
    const sx = Math.max(0, Math.round(Math.min(safeCorners[0].x, safeCorners[3].x) * natW));
    const sy = Math.max(0, Math.round(Math.min(safeCorners[0].y, safeCorners[1].y) * natH));
    const ex = Math.min(natW, Math.round(Math.max(safeCorners[1].x, safeCorners[2].x) * natW));
    const ey = Math.min(natH, Math.round(Math.max(safeCorners[2].y, safeCorners[3].y) * natH));
    const sw = Math.max(16, ex - sx);
    const sh = Math.max(16, ey - sy);
    const scale = Math.min(1, maxEdge / Math.max(sw, sh, 1));
    const outW = Math.max(16, Math.round(sw * scale));
    const outH = Math.max(16, Math.round(sh * scale));

    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas is unavailable in this browser.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
    return renderRotatedCanvas(c, rotation);
  }

  // Full 4-corner perspective flatten warp
  const { width: outW, height: outH } = computeOutputDimensionsFromCorners(
    safeCorners,
    natW,
    natH,
    maxEdge
  );

  // Decode source image pixels capped for fast mobile warping without losing crispness
  const srcScale = Math.min(1, 2200 / Math.max(natW, natH, 1));
  const sW = Math.max(1, Math.round(natW * srcScale));
  const sH = Math.max(1, Math.round(natH * srcScale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = sW;
  srcCanvas.height = sH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) throw new Error('Canvas is unavailable in this browser.');
  srcCtx.drawImage(img, 0, 0, sW, sH);
  const srcData = srcCtx.getImageData(0, 0, sW, sH).data;

  const dstQuad: ScanPoint[] = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];
  const srcQuad: ScanPoint[] = safeCorners.map((p) => ({
    x: p.x * (sW - 1),
    y: p.y * (sH - 1),
  }));

  const invH = computeHomographyMatrix(dstQuad, srcQuad);
  if (!invH) {
    return warpAndRotateImageToCanvas(imageSrc, FULL_CORNERS, rotation, maxEdge);
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) throw new Error('Canvas is unavailable in this browser.');
  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;

  const h0 = invH[0];
  const h1 = invH[1];
  const h2 = invH[2];
  const h3 = invH[3];
  const h4 = invH[4];
  const h5 = invH[5];
  const h6 = invH[6];
  const h7 = invH[7];
  const h8 = invH[8];

  for (let y = 0; y < outH; y += 1) {
    const rowXNum = h1 * y + h2;
    const rowYNum = h4 * y + h5;
    const rowDen = h7 * y + h8;
    for (let x = 0; x < outW; x += 1) {
      const den = h6 * x + rowDen;
      const sx = (h0 * x + rowXNum) / den;
      const sy = (h3 * x + rowYNum) / den;
      const outIdx = (y * outW + x) * 4;

      if (sx < 0 || sy < 0 || sx > sW - 1 || sy > sH - 1) {
        dst[outIdx] = 255;
        dst[outIdx + 1] = 255;
        dst[outIdx + 2] = 255;
        dst[outIdx + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(sW - 1, x0 + 1);
      const y1 = Math.min(sH - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * sW + x0) * 4;
      const i10 = (y0 * sW + x1) * 4;
      const i01 = (y1 * sW + x0) * 4;
      const i11 = (y1 * sW + x1) * 4;

      dst[outIdx] = Math.round(
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11
      );
      dst[outIdx + 1] = Math.round(
        srcData[i00 + 1] * w00 +
          srcData[i10 + 1] * w10 +
          srcData[i01 + 1] * w01 +
          srcData[i11 + 1] * w11
      );
      dst[outIdx + 2] = Math.round(
        srcData[i00 + 2] * w00 +
          srcData[i10 + 2] * w10 +
          srcData[i01 + 2] * w01 +
          srcData[i11 + 2] * w11
      );
      dst[outIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return renderRotatedCanvas(outCanvas, rotation);
}

/**
 * Enhances a photo of a document/ID/note using perspective warp, rotation,
 * adjustable illumination cleanup presets, and non-destructive brightness/contrast/intensity sliders.
 */
export async function enhanceScanImage(
  source: LoadedImageItem,
  settingsOrPreset: ScanFilterSettings | ScanEnhancePreset,
  corners: ScanCornerPoints = FULL_CORNERS,
  rotation: ScanPageRotation = 0
): Promise<EnhancedScanResult> {
  const settings: ScanFilterSettings =
    typeof settingsOrPreset === 'string'
      ? { preset: settingsOrPreset, brightness: 0, contrast: 0, intensity: 100 }
      : settingsOrPreset;

  const canvas = await warpAndRotateImageToCanvas(
    source.previewUrl,
    corners,
    rotation,
    MAX_SCAN_EDGE
  );
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas is unavailable in this browser.');
  }

  const intensity = Math.min(1, Math.max(0, settings.intensity / 100));
  const needsPreset = settings.preset !== 'original' && intensity > 0.001;
  const needsTone = settings.brightness !== 0 || settings.contrast !== 0;

  if (needsPreset || needsTone) {
    const fgData = ctx.getImageData(0, 0, width, height);
    const px = fgData.data;

    let bg: Uint8ClampedArray | null = null;
    if (needsPreset) {
      const bgW = Math.max(16, Math.round(width / 28));
      const bgH = Math.max(16, Math.round(height / 28));
      const smallCanvas = document.createElement('canvas');
      smallCanvas.width = bgW;
      smallCanvas.height = bgH;
      const smallCtx = smallCanvas.getContext('2d', { willReadFrequently: true });

      const bgCanvas = document.createElement('canvas');
      bgCanvas.width = width;
      bgCanvas.height = height;
      const bgCtx = bgCanvas.getContext('2d', { willReadFrequently: true });

      if (smallCtx && bgCtx) {
        smallCtx.drawImage(canvas, 0, 0, bgW, bgH);
        const smallImg = smallCtx.getImageData(0, 0, bgW, bgH);
        const sd = smallImg.data;
        const copy = new Uint8ClampedArray(sd);
        for (let y = 0; y < bgH; y += 1) {
          for (let x = 0; x < bgW; x += 1) {
            let maxR = 0;
            let maxG = 0;
            let maxB = 0;
            let sumR = 0;
            let sumG = 0;
            let sumB = 0;
            let count = 0;
            for (let dy = -1; dy <= 1; dy += 1) {
              const yy = Math.min(bgH - 1, Math.max(0, y + dy));
              for (let dx = -1; dx <= 1; dx += 1) {
                const xx = Math.min(bgW - 1, Math.max(0, x + dx));
                const idx = (yy * bgW + xx) * 4;
                const r = copy[idx];
                const g = copy[idx + 1];
                const b = copy[idx + 2];
                sumR += r;
                sumG += g;
                sumB += b;
                if (r > maxR) maxR = r;
                if (g > maxG) maxG = g;
                if (b > maxB) maxB = b;
                count += 1;
              }
            }
            const outIdx = (y * bgW + x) * 4;
            sd[outIdx] = Math.round(maxR * 0.65 + (sumR / count) * 0.35);
            sd[outIdx + 1] = Math.round(maxG * 0.65 + (sumG / count) * 0.35);
            sd[outIdx + 2] = Math.round(maxB * 0.65 + (sumB / count) * 0.35);
          }
        }
        smallCtx.putImageData(smallImg, 0, 0);
        bgCtx.imageSmoothingEnabled = true;
        bgCtx.imageSmoothingQuality = 'high';
        bgCtx.drawImage(smallCanvas, 0, 0, width, height);
        bg = bgCtx.getImageData(0, 0, width, height).data;
      }
    }

    const brightOffset = settings.brightness * 1.4; // -70..+70
    const contrastVal = settings.contrast * 1.6; // -80..+80
    const contrastFactor = (259 * (contrastVal + 255)) / (255 * (259 - contrastVal));

    for (let i = 0; i < px.length; i += 4) {
      const or = px[i];
      const og = px[i + 1];
      const ob = px[i + 2];

      let r = or;
      let g = og;
      let b = ob;

      if (needsPreset && bg) {
        let tr = or;
        let tg = og;
        let tb = ob;

        if (settings.preset === 'light') {
          const br = Math.max(70, bg[i]);
          const bgG = Math.max(70, bg[i + 1]);
          const bb = Math.max(70, bg[i + 2]);
          const nr = Math.min(255, (or / br) * 246);
          const ng = Math.min(255, (og / bgG) * 246);
          const nb = Math.min(255, (ob / bb) * 246);
          tr = or * 0.35 + nr * 0.65;
          tg = og * 0.35 + ng * 0.65;
          tb = ob * 0.35 + nb * 0.65;
        } else if (settings.preset === 'magic') {
          const br = Math.max(48, bg[i]);
          const bgG = Math.max(48, bg[i + 1]);
          const bb = Math.max(48, bg[i + 2]);
          let nr = (or / br) * 252;
          let ng = (og / bgG) * 252;
          let nb = (ob / bb) * 252;
          nr = ((nr - 24) / 212) * 255;
          ng = ((ng - 24) / 212) * 255;
          nb = ((nb - 24) / 212) * 255;
          const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb;
          const chroma = Math.max(nr, ng, nb) - Math.min(nr, ng, nb);
          if (luma > 224 && chroma < 24) {
            tr = 255;
            tg = 255;
            tb = 255;
          } else {
            const sat = 1.18;
            tr = luma + (nr - luma) * sat;
            tg = luma + (ng - luma) * sat;
            tb = luma + (nb - luma) * sat;
          }
        } else if (settings.preset === 'bw') {
          const lum = 0.299 * or + 0.587 * og + 0.114 * ob;
          const bgLum = Math.max(48, 0.299 * bg[i] + 0.587 * bg[i + 1] + 0.114 * bg[i + 2]);
          let norm = (lum / bgLum) * 255;
          if (norm > 212) norm = 255;
          else if (norm < 120) norm = Math.max(0, norm * 0.55);
          else norm = ((norm - 120) / (212 - 120)) * 255;
          tr = norm;
          tg = norm;
          tb = norm;
        }

        r = or + (tr - or) * intensity;
        g = og + (tg - og) * intensity;
        b = ob + (tb - ob) * intensity;
      }

      if (needsTone) {
        r = contrastFactor * (r - 128) + 128 + brightOffset;
        g = contrastFactor * (g - 128) + 128 + brightOffset;
        b = contrastFactor * (b - 128) + 128 + brightOffset;
      }

      px[i] = Math.min(255, Math.max(0, Math.round(r)));
      px[i + 1] = Math.min(255, Math.max(0, Math.round(g)));
      px[i + 2] = Math.min(255, Math.max(0, Math.round(b)));
      px[i + 3] = 255;
    }

    ctx.putImageData(fgData, 0, 0);
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  return {
    dataUrl,
    width,
    height,
    estimatedBytes: estimateDataUrlBytes(dataUrl),
  };
}

/**
 * Exports all enhanced scan pages into one compact, razor-sharp JPEG-embedded PDF.
 * - For Aadhaar / PAN modes: places Front & Back stacked/centered on ONE A4 page at real 85.6 × 53.98 mm ID proportions.
 * - For A4 / Passbook modes: supports A4 or Fit-to-Image page size + None / Small / Normal margins.
 */
export async function exportScanPagesToPdfBlob(
  pages: ReadonlyArray<{
    dataUrl: string;
    width: number;
    height: number;
    side?: ScanPageSide;
  }>,
  options: ScanPdfExportOptions = {}
): Promise<{ blob: Blob; pages: number }> {
  if (pages.length === 0) {
    throw new Error('Add at least one scanned page before exporting a PDF.');
  }

  const docMode = options.docMode ?? 'a4';
  const pageSize = options.pageSize ?? 'a4';
  const marginMm = getPdfMarginMm(options.margin ?? 'small');

  // ID Card mode (Aadhaar / PAN): stack up to 2 cards per A4 page at exact real ID proportions
  if (docMode === 'aadhaar' || docMode === 'pan') {
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const totalPdfPages = Math.ceil(pages.length / 2);
    for (let sheetIdx = 0; sheetIdx < totalPdfPages; sheetIdx += 1) {
      if (sheetIdx > 0) pdf.addPage('a4', 'portrait');
      const chunk = pages.slice(sheetIdx * 2, sheetIdx * 2 + 2);
      const layout = computeIdCardPairLayoutMm(chunk.length);

      chunk.forEach((card, i) => {
        const slot = layout.cards[i];
        const aspect = card.width / Math.max(card.height, 1);

        let drawW = slot.width;
        let drawH = drawW / aspect;
        if (drawH > slot.height) {
          drawH = slot.height;
          drawW = drawH * aspect;
        }
        const x = slot.x + (slot.width - drawW) / 2;
        const y = slot.y + (slot.height - drawH) / 2;

        // Subtle print cut-guide border matching exact ISO ID-1 real card size
        pdf.setDrawColor(203, 213, 225);
        pdf.setLineWidth(0.25);
        pdf.rect(slot.x, slot.y, slot.width, slot.height);

        pdf.addImage(card.dataUrl, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');

        const label =
          card.side === 'back'
            ? 'Back Side'
            : card.side === 'front'
              ? 'Front Side'
              : i === 0
                ? 'Front Side'
                : 'Back Side';
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(100, 116, 139);
        pdf.text(label, slot.x + slot.width / 2, slot.y + slot.height + 5, {
          align: 'center',
        });
      });
    }

    return {
      blob: pdf.output('blob'),
      pages: totalPdfPages,
    };
  }

  // Standard A4 or Fit-to-Image export
  const buildFitDimsMm = (wPx: number, hPx: number): [number, number] => {
    const aspect = wPx / Math.max(hPx, 1);
    if (wPx >= hPx) {
      const wMm = 210 + marginMm * 2;
      const hMm = 210 / aspect + marginMm * 2;
      return [wMm, hMm];
    }
    const wMm = 210 + marginMm * 2;
    const hMm = 210 / aspect + marginMm * 2;
    return [wMm, hMm];
  };

  const first = pages[0];
  const firstLandscape = docMode === 'passbook' ? true : first.width > first.height * 1.12;

  const pdf =
    pageSize === 'fit'
      ? new jsPDF({
          orientation: first.width >= first.height ? 'landscape' : 'portrait',
          unit: 'mm',
          format: buildFitDimsMm(first.width, first.height),
          compress: true,
        })
      : new jsPDF({
          orientation: firstLandscape ? 'landscape' : 'portrait',
          unit: 'mm',
          format: 'a4',
          compress: true,
        });

  pages.forEach((page, idx) => {
    if (idx > 0) {
      if (pageSize === 'fit') {
        const dims = buildFitDimsMm(page.width, page.height);
        pdf.addPage(dims, page.width >= page.height ? 'landscape' : 'portrait');
      } else {
        const isLandscape = docMode === 'passbook' ? true : page.width > page.height * 1.12;
        pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
      }
    }

    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const maxW = Math.max(10, pageW - marginMm * 2);
    const maxH = Math.max(10, pageH - marginMm * 2);

    const aspect = page.width / Math.max(page.height, 1);
    let drawW = maxW;
    let drawH = drawW / aspect;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH * aspect;
    }

    const x = (pageW - drawW) / 2;
    const y = (pageH - drawH) / 2;

    pdf.addImage(page.dataUrl, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
  });

  return {
    blob: pdf.output('blob'),
    pages: pages.length,
  };
}
