export type BackgroundPresetId =
  | 'transparent'
  | 'white'
  | 'passport-blue'
  | 'light-grey'
  | 'red'
  | 'custom';

export interface BackgroundPreset {
  id: Exclude<BackgroundPresetId, 'custom'>;
  label: string;
  color: string | null;
}

export const BACKGROUND_PRESETS: readonly BackgroundPreset[] = [
  { id: 'transparent', label: 'Transparent', color: null },
  { id: 'white', label: 'Pure White', color: '#FFFFFF' },
  { id: 'passport-blue', label: 'Passport Blue', color: '#1D74C8' },
  { id: 'light-grey', label: 'Light Grey', color: '#E5E7EB' },
  { id: 'red', label: 'Red', color: '#DC2626' },
];

export const PASSPORT_COUNTS = [6, 8, 12, 16, 24] as const;
export type PassportCount = (typeof PASSPORT_COUNTS)[number];

export const A4_MM = { width: 210, height: 297 } as const;
export const PASSPORT_MM = { width: 35, height: 45 } as const;
export const PASSPORT_ASPECT = PASSPORT_MM.width / PASSPORT_MM.height;

export interface PassportGrid {
  cols: number;
  rows: number;
}

export interface SheetSlotMm {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PassportSheetLayout {
  cols: number;
  rows: number;
  spacingMm: number;
  slots: SheetSlotMm[];
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export function computePassportGrid(count: PassportCount): PassportGrid {
  switch (count) {
    case 6:
      return { cols: 3, rows: 2 };
    case 8:
      return { cols: 4, rows: 2 };
    case 12:
      return { cols: 4, rows: 3 };
    case 16:
      return { cols: 4, rows: 4 };
    case 24:
      return { cols: 4, rows: 6 };
  }
}

/**
 * Computes exact centered 35×45 mm photo slots on a standard 210×297 mm A4 sheet.
 * Automatically clamps spacing so slots never overflow safe page margins.
 */
export function computePassportSheetLayout(
  count: PassportCount,
  requestedSpacingMm = 4,
  minMarginMm = 4
): PassportSheetLayout {
  const { cols, rows } = computePassportGrid(count);
  const safeMargin = Math.max(2, Math.min(20, minMarginMm));
  const availW = A4_MM.width - safeMargin * 2;
  const availH = A4_MM.height - safeMargin * 2;

  const maxSpaceX = cols > 1 ? Math.max(0, (availW - cols * PASSPORT_MM.width) / (cols - 1)) : 20;
  const maxSpaceY = rows > 1 ? Math.max(0, (availH - rows * PASSPORT_MM.height) / (rows - 1)) : 20;
  const spacingMm = Math.max(0, Math.min(requestedSpacingMm, maxSpaceX, maxSpaceY));

  const gridW = cols * PASSPORT_MM.width + (cols - 1) * spacingMm;
  const gridH = rows * PASSPORT_MM.height + (rows - 1) * spacingMm;
  const startX = (A4_MM.width - gridW) / 2;
  const startY = (A4_MM.height - gridH) / 2;

  const slots: SheetSlotMm[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      slots.push({
        x: startX + c * (PASSPORT_MM.width + spacingMm),
        y: startY + r * (PASSPORT_MM.height + spacingMm),
        width: PASSPORT_MM.width,
        height: PASSPORT_MM.height,
      });
    }
  }

  return { cols, rows, spacingMm, slots };
}

/**
 * Computes a proportional cover-crop rectangle inside source dimensions.
 * Uses a gentle upper-frame vertical bias (default 0.28) so heads sit cleanly in passport frames.
 */
export function computeCoverCropRect(
  srcWidth: number,
  srcHeight: number,
  targetAspect = PASSPORT_ASPECT,
  verticalBias = 0.28
): CropRect {
  const w = Math.max(1, srcWidth);
  const h = Math.max(1, srcHeight);
  const safeAspect = targetAspect > 0 ? targetAspect : PASSPORT_ASPECT;
  const srcAspect = w / h;

  if (srcAspect > safeAspect) {
    // Source is wider than target — crop horizontally centered
    const sw = h * safeAspect;
    return {
      sx: (w - sw) / 2,
      sy: 0,
      sw,
      sh: h,
    };
  }

  // Source is taller than target — crop vertically with gentle head-friendly bias
  const sh = w / safeAspect;
  const clampedBias = Math.min(1, Math.max(0, verticalBias));
  return {
    sx: 0,
    sy: (h - sh) * clampedBias,
    sw: w,
    sh,
  };
}

/**
 * Weighted perceptual RGB distance (~0 for identical, ~441 for black vs white).
 */
export function colorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const wR = 2 + rMean / 256;
  const wG = 4;
  const wB = 2 + (255 - rMean) / 256;
  return Math.sqrt((wR * dr * dr + wG * dg * dg + wB * db * db) / 3);
}

/**
 * Smart edge-seeded background removal mask returning foreground alpha (0..255) per pixel.
 * Combines border color comparison with gentle neighbor-gradient propagation so unevenly lit
 * studio walls clear cleanly while enclosed foreground details stay intact.
 */
export function computeEdgeBackgroundMask(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  tolerance = 32,
  smoothness = 2
): Uint8Array {
  const count = width * height;
  const mask = new Uint8Array(count);
  mask.fill(255);

  if (width <= 0 || height <= 0 || rgba.length < count * 4) {
    return mask;
  }

  // Sample average border color clusters from the 4 edges (top/left/right strongest to avoid shirt colors)
  const samples: Array<[number, number, number]> = [];
  const stepX = Math.max(1, Math.floor(width / 24));
  const stepY = Math.max(1, Math.floor(height / 24));

  const pushSample = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    if (rgba[idx + 3] > 20) {
      samples.push([rgba[idx], rgba[idx + 1], rgba[idx + 2]]);
    }
  };

  for (let x = 0; x < width; x += stepX) {
    pushSample(x, 0);
  }
  const sideLimit = Math.floor(height * 0.72);
  for (let y = 0; y < sideLimit; y += stepY) {
    pushSample(0, y);
    pushSample(width - 1, y);
  }

  // Fallback to median/average if no opaque edge pixels exist
  let refR = 255;
  let refG = 255;
  let refB = 255;
  if (samples.length > 0) {
    // Pick the dominant sample cluster (most neighbors within distance 30)
    let bestCluster: Array<[number, number, number]> = [samples[0]];
    for (let i = 0; i < samples.length; i += Math.max(1, Math.floor(samples.length / 24))) {
      const cand = samples[i];
      const cluster = samples.filter((s) => colorDistance(cand[0], cand[1], cand[2], s[0], s[1], s[2]) <= 34);
      if (cluster.length > bestCluster.length) {
        bestCluster = cluster;
      }
    }
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (const s of bestCluster) {
      sumR += s[0];
      sumG += s[1];
      sumB += s[2];
    }
    refR = sumR / bestCluster.length;
    refG = sumG / bestCluster.length;
    refB = sumB / bestCluster.length;
  }

  // Scale tolerance (5..90) into perceptual RGB threshold
  const clampedTol = Math.min(100, Math.max(1, tolerance));
  const globalThreshold = clampedTol * 2.15 + 8;
  const stepThreshold = clampedTol * 0.85 + 6;

  const visited = new Uint8Array(count);
  const isBg = new Uint8Array(count);
  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const p = y * width + x;
    if (visited[p]) return;
    visited[p] = 1;
    const o = p * 4;
    const a = rgba[o + 3];
    if (a < 24) {
      isBg[p] = 1;
      mask[p] = 0;
      queue[tail++] = p;
      return;
    }
    const dist = colorDistance(rgba[o], rgba[o + 1], rgba[o + 2], refR, refG, refB);
    if (dist <= globalThreshold) {
      isBg[p] = 1;
      mask[p] = 0;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x += 1) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  // 4-connected BFS flood-fill from perimeter seeds
  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    const o = p * 4;
    const pr = rgba[o];
    const pg = rgba[o + 1];
    const pb = rgba[o + 2];

    const checkNeighbor = (nx: number, ny: number) => {
      const np = ny * width + nx;
      if (visited[np]) return;
      visited[np] = 1;
      const no = np * 4;
      const na = rgba[no + 3];
      if (na < 24) {
        isBg[np] = 1;
        mask[np] = 0;
        queue[tail++] = np;
        return;
      }
      const distRef = colorDistance(rgba[no], rgba[no + 1], rgba[no + 2], refR, refG, refB);
      if (distRef <= globalThreshold) {
        const distStep = colorDistance(rgba[no], rgba[no + 1], rgba[no + 2], pr, pg, pb);
        if (distStep <= stepThreshold || distRef <= globalThreshold * 0.65) {
          isBg[np] = 1;
          mask[np] = 0;
          queue[tail++] = np;
        }
      }
    };

    if (x > 0) checkNeighbor(x - 1, y);
    if (x + 1 < width) checkNeighbor(x + 1, y);
    if (y > 0) checkNeighbor(x, y - 1);
    if (y + 1 < height) checkNeighbor(x, y + 1);
  }

  // Soft edge feathering / anti-aliasing along the cutout boundary
  const passes = Math.max(0, Math.min(5, Math.round(smoothness)));
  if (passes > 0) {
    let curr = mask;
    let next = new Uint8Array(count);

    for (let pass = 0; pass < passes; pass += 1) {
      next.set(curr);
      for (let y = 1; y < height - 1; y += 1) {
        const row = y * width;
        for (let x = 1; x < width - 1; x += 1) {
          const p = row + x;
          // Only soften boundary pixels adjacent to transparency
          const c = curr[p];
          if (c === 0) continue;
          const up = curr[p - width];
          const down = curr[p + width];
          const left = curr[p - 1];
          const right = curr[p + 1];
          if (up < 240 || down < 240 || left < 240 || right < 240) {
            const avg = (c * 2 + up + down + left + right) / 6;
            next[p] = Math.round(avg);
          }
        }
      }
      const swap = curr;
      curr = next;
      next = swap;
    }

    if (curr !== mask) {
      mask.set(curr);
    }
  }

  return mask;
}

/**
 * Applies a circular erase or restore dab directly onto a foreground alpha mask.
 * Supports both 'soft' (feathered) and 'hard' (crisp) brush profiles.
 */
export function applyBrushToMask(
  mask: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radiusPx: number,
  mode: 'erase' | 'restore',
  softness: 'soft' | 'hard' = 'soft'
): void {
  const r = Math.max(1, radiusPx);
  const rSq = r * r;
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(width - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(height - 1, Math.ceil(cy + r));
  const innerRatio = softness === 'hard' ? 0.9 : 0.35;
  const outerSpan = Math.max(0.05, 1 - innerRatio);

  for (let y = minY; y <= maxY; y += 1) {
    const dy = y - cy;
    const row = y * width;
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - cx;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq) continue;
      const d = Math.sqrt(dSq);
      const norm = d / r;
      let strength = 1;
      if (norm > innerRatio) {
        const u = Math.max(0, Math.min(1, (1 - norm) / outerSpan));
        // Smoothstep falloff eliminates harsh brush rings
        strength = softness === 'hard' ? u : u * u * (3 - 2 * u);
      }
      const p = row + x;
      if (mode === 'erase') {
        const target = Math.round(255 * (1 - strength));
        if (target < mask[p]) {
          mask[p] = target;
        }
      } else {
        const target = Math.round(255 * strength);
        if (target > mask[p]) {
          mask[p] = target;
        }
      }
    }
  }
}

/**
 * Interpolates brush dabs along a pointer drag segment so strokes stay seamless.
 */
export function applyLineBrushToMask(
  mask: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radiusPx: number,
  mode: 'erase' | 'restore',
  softness: 'soft' | 'hard' = 'soft'
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const step = Math.max(1, radiusPx * 0.28);
  const steps = Math.max(1, Math.ceil(dist / step));

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    applyBrushToMask(
      mask,
      width,
      height,
      x0 + (x1 - x0) * t,
      y0 + (y1 - y0) * t,
      radiusPx,
      mode,
      softness
    );
  }
}

/**
 * Converts continuous AI segmentation probabilities (0..1) into a crisp anti-aliased
 * foreground alpha mask (0..255) using a configurable threshold and smooth edge feathering.
 */
export function refineConfidenceMask(
  probs: Float32Array,
  width: number,
  height: number,
  threshold = 0.5,
  feather = 2
): Uint8Array {
  const count = width * height;
  const mask = new Uint8Array(count);
  if (count === 0 || probs.length < count) return mask;

  const t = Math.min(0.88, Math.max(0.12, threshold));
  // Soft transition band controlled by feather (0 = hard cutout, 5 = silky hair transition)
  const halfBand = Math.max(0.015, feather * 0.045 + 0.02);
  const low = t - halfBand;
  const high = t + halfBand;
  const span = Math.max(0.001, high - low);

  for (let i = 0; i < count; i += 1) {
    const p = probs[i];
    if (p <= low) {
      mask[i] = 0;
    } else if (p >= high) {
      mask[i] = 255;
    } else {
      // Smoothstep S-curve for natural crisp cutout without halos
      const u = (p - low) / span;
      const smooth = u * u * (3 - 2 * u);
      mask[i] = Math.round(smooth * 255);
    }
  }

  return mask;
}

/**
 * Slices RGBA pixel buffer, foreground mask, and optional AI confidence probabilities
 * cleanly to a normalized crop rectangle [0..1].
 */
export function sliceImageBuffers(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  aiProbs: Float32Array | null,
  width: number,
  height: number,
  crop: { x: number; y: number; width: number; height: number }
): {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  mask: Uint8Array;
  aiProbs: Float32Array | null;
} {
  const sx = Math.max(0, Math.min(width - 1, Math.round(crop.x * width)));
  const sy = Math.max(0, Math.min(height - 1, Math.round(crop.y * height)));
  const sw = Math.max(1, Math.min(width - sx, Math.round(crop.width * width)));
  const sh = Math.max(1, Math.min(height - sy, Math.round(crop.height * height)));

  const nextRgba = new Uint8ClampedArray(sw * sh * 4);
  const nextMask = new Uint8Array(sw * sh);
  const nextProbs = aiProbs ? new Float32Array(sw * sh) : null;

  for (let y = 0; y < sh; y += 1) {
    const srcRow = (sy + y) * width + sx;
    const dstRow = y * sw;
    for (let x = 0; x < sw; x += 1) {
      const sp = srcRow + x;
      const dp = dstRow + x;
      const so = sp * 4;
      const doff = dp * 4;
      nextRgba[doff] = rgba[so];
      nextRgba[doff + 1] = rgba[so + 1];
      nextRgba[doff + 2] = rgba[so + 2];
      nextRgba[doff + 3] = rgba[so + 3];
      nextMask[dp] = mask[sp];
      if (nextProbs && aiProbs) {
        nextProbs[dp] = aiProbs[sp];
      }
    }
  }

  return { width: sw, height: sh, rgba: nextRgba, mask: nextMask, aiProbs: nextProbs };
}

/**
 * Non-destructive alpha mask post-processing:
 * - edgeTrimPx (-5..+5): negative values erode (shave off bright halos), positive values dilate.
 * - edgeFeatherPx (0..8): smooth separable 2-pass box blur approximating Gaussian edge feathering.
 */
export function applyMaskEdgePostProcess(
  mask: Uint8Array,
  width: number,
  height: number,
  edgeTrimPx = 0,
  edgeFeatherPx = 0
): Uint8Array {
  const trim = Math.max(-5, Math.min(5, Math.round(edgeTrimPx)));
  const feather = Math.max(0, Math.min(8, Math.round(edgeFeatherPx)));
  const count = width * height;
  if (count === 0 || (trim === 0 && feather === 0)) {
    return mask;
  }

  let curr: Uint8Array = new Uint8Array(mask);
  let temp: Uint8Array = new Uint8Array(count);

  // 1) Separable morphological erosion (trim < 0) or dilation (trim > 0)
  if (trim !== 0) {
    const radius = Math.abs(trim);
    const isErode = trim < 0;

    // Horizontal pass
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(width - 1, x + radius);
        let acc = isErode ? 255 : 0;
        for (let kx = x0; kx <= x1; kx += 1) {
          const v = curr[row + kx];
          if (isErode ? v < acc : v > acc) acc = v;
        }
        temp[row + x] = acc;
      }
    }

    // Vertical pass
    for (let y = 0; y < height; y += 1) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        let acc = isErode ? 255 : 0;
        for (let ky = y0; ky <= y1; ky += 1) {
          const v = temp[ky * width + x];
          if (isErode ? v < acc : v > acc) acc = v;
        }
        curr[row + x] = acc;
      }
    }
  }

  // 2) Two-pass separable box blur approximating smooth Gaussian alpha feathering
  if (feather > 0) {
    const r = feather;
    for (let pass = 0; pass < 2; pass += 1) {
      // Horizontal prefix-sum pass (O(W×H) regardless of radius!)
      for (let y = 0; y < height; y += 1) {
        const row = y * width;
        let sum = 0;
        let winCount = 0;
        for (let kx = 0; kx <= Math.min(width - 1, r); kx += 1) {
          sum += curr[row + kx];
          winCount += 1;
        }
        for (let x = 0; x < width; x += 1) {
          temp[row + x] = Math.round(sum / winCount);
          const addX = x + r + 1;
          const remX = x - r;
          if (addX < width) {
            sum += curr[row + addX];
            winCount += 1;
          }
          if (remX >= 0) {
            sum -= curr[row + remX];
            winCount -= 1;
          }
        }
      }

      // Vertical sliding-window pass
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        let winCount = 0;
        for (let ky = 0; ky <= Math.min(height - 1, r); ky += 1) {
          sum += temp[ky * width + x];
          winCount += 1;
        }
        for (let y = 0; y < height; y += 1) {
          curr[y * width + x] = Math.round(sum / winCount);
          const addY = y + r + 1;
          const remY = y - r;
          if (addY < height) {
            sum += temp[addY * width + x];
            winCount += 1;
          }
          if (remY >= 0) {
            sum -= temp[remY * width + x];
            winCount -= 1;
          }
        }
      }
    }
  }

  return curr;
}

