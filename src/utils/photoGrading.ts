export interface PhotoAdjustments {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  warmth: number; // -100 to 100
  exposure: number; // -100 to 100
  sharpness: number; // 0 to 100
  vignette: number; // 0 to 100
  grayscale: boolean;
}

export type PhotoPresetId =
  | 'original'
  | 'vivid'
  | 'cinematic'
  | 'warm_glow'
  | 'cool_tone'
  | 'doc_scan';

export interface PhotoPreset {
  id: PhotoPresetId;
  label: string;
  swatchClass: string;
  adjustments: PhotoAdjustments;
}

export const DEFAULT_ADJUSTMENTS: PhotoAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  exposure: 0,
  sharpness: 0,
  vignette: 0,
  grayscale: false,
};

export const PHOTO_PRESETS: readonly PhotoPreset[] = [
  {
    id: 'original',
    label: 'Original',
    swatchClass: 'from-slate-400 to-slate-500',
    adjustments: { ...DEFAULT_ADJUSTMENTS },
  },
  {
    id: 'vivid',
    label: 'Vivid',
    swatchClass: 'from-fuchsia-500 via-rose-500 to-orange-400',
    adjustments: {
      brightness: 6,
      contrast: 18,
      saturation: 38,
      warmth: 8,
      exposure: 6,
      sharpness: 25,
      vignette: 0,
      grayscale: false,
    },
  },
  {
    id: 'cinematic',
    label: 'Cinematic',
    swatchClass: 'from-cyan-700 via-slate-700 to-amber-500',
    adjustments: {
      brightness: -6,
      contrast: 28,
      saturation: -16,
      warmth: -14,
      exposure: 4,
      sharpness: 18,
      vignette: 38,
      grayscale: false,
    },
  },
  {
    id: 'warm_glow',
    label: 'Warm Glow',
    swatchClass: 'from-amber-400 via-orange-500 to-rose-500',
    adjustments: {
      brightness: 10,
      contrast: 8,
      saturation: 18,
      warmth: 42,
      exposure: 12,
      sharpness: 10,
      vignette: 14,
      grayscale: false,
    },
  },
  {
    id: 'cool_tone',
    label: 'Cool Tone',
    swatchClass: 'from-sky-400 via-blue-500 to-indigo-600',
    adjustments: {
      brightness: 2,
      contrast: 14,
      saturation: 8,
      warmth: -40,
      exposure: 4,
      sharpness: 16,
      vignette: 10,
      grayscale: false,
    },
  },
  {
    id: 'doc_scan',
    label: 'Crisp Scan',
    swatchClass: 'from-slate-900 via-slate-500 to-white',
    adjustments: {
      brightness: 16,
      contrast: 68,
      saturation: -100,
      warmth: 0,
      exposure: 24,
      sharpness: 48,
      vignette: 0,
      grayscale: true,
    },
  },
];

export function clampAdjustment(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function isDefaultAdjustments(adj: PhotoAdjustments): boolean {
  return (
    adj.brightness === 0 &&
    adj.contrast === 0 &&
    adj.saturation === 0 &&
    adj.warmth === 0 &&
    adj.exposure === 0 &&
    adj.sharpness === 0 &&
    adj.vignette === 0 &&
    adj.grayscale === false
  );
}

export function adjustmentsMatchPreset(
  adj: PhotoAdjustments,
  preset: PhotoPreset
): boolean {
  const p = preset.adjustments;
  return (
    adj.brightness === p.brightness &&
    adj.contrast === p.contrast &&
    adj.saturation === p.saturation &&
    adj.warmth === p.warmth &&
    adj.exposure === p.exposure &&
    adj.sharpness === p.sharpness &&
    adj.vignette === p.vignette &&
    adj.grayscale === p.grayscale
  );
}

export function formatSignedValue(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${rounded}`;
  return String(rounded);
}

function clampByte(n: number): number {
  if (n <= 0) return 0;
  if (n >= 255) return 255;
  return Math.round(n);
}

/**
 * Applies exposure, brightness, contrast, saturation/grayscale, and warmth to RGBA pixel data
 * in place. Pure function safe for unit testing and full-resolution canvas export.
 */
export function applyColorAdjustmentsToPixels(
  data: Uint8ClampedArray,
  adj: PhotoAdjustments
): void {
  const exposureMult = Math.pow(2, adj.exposure / 100);
  const brightnessOffset = (adj.brightness / 100) * 76;
  const contrastScaled = adj.contrast * 2.55;
  const contrastFactor =
    (259 * (contrastScaled + 255)) / (255 * (259 - contrastScaled));
  const satMult = adj.grayscale ? 0 : Math.max(0, 1 + adj.saturation / 100);
  const warmthShift = (adj.warmth / 100) * 34;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // 1. Exposure + brightness
    r = r * exposureMult + brightnessOffset;
    g = g * exposureMult + brightnessOffset;
    b = b * exposureMult + brightnessOffset;

    // 2. Contrast around mid-grey (128)
    if (adj.contrast !== 0) {
      r = contrastFactor * (r - 128) + 128;
      g = contrastFactor * (g - 128) + 128;
      b = contrastFactor * (b - 128) + 128;
    }

    // 3. Warmth (cool blue <-> warm amber)
    if (warmthShift !== 0 && !adj.grayscale) {
      r += warmthShift;
      g += warmthShift * 0.22;
      b -= warmthShift;
    }

    // 4. Saturation / Grayscale luminance blend
    if (adj.grayscale || adj.saturation !== 0) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum + (r - lum) * satMult;
      g = lum + (g - lum) * satMult;
      b = lum + (b - lum) * satMult;
    }

    data[i] = clampByte(r);
    data[i + 1] = clampByte(g);
    data[i + 2] = clampByte(b);
  }
}

/**
 * Applies a crisp 3x3 unsharp-mask convolution kernel to RGBA pixel data.
 */
export function applySharpnessToPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  sharpnessPercent: number
): void {
  if (sharpnessPercent <= 0 || width < 3 || height < 3) {
    return;
  }

  const strength = (sharpnessPercent / 100) * 1.1;
  const src = new Uint8ClampedArray(data);
  const rowStride = width * 4;

  for (let y = 1; y < height - 1; y += 1) {
    const rowOffset = y * rowStride;
    for (let x = 1; x < width - 1; x += 1) {
      const idx = rowOffset + x * 4;
      const top = idx - rowStride;
      const bot = idx + rowStride;
      const left = idx - 4;
      const right = idx + 4;

      for (let c = 0; c < 3; c += 1) {
        const center = src[idx + c];
        const avg = (src[top + c] + src[bot + c] + src[left + c] + src[right + c]) * 0.25;
        data[idx + c] = clampByte(center + (center - avg) * strength);
      }
    }
  }
}

/**
 * Renders full-resolution (or preview-capped) graded image onto a new HTMLCanvasElement.
 */
export function renderGradedCanvas(
  sourceImage: HTMLImageElement,
  adj: PhotoAdjustments,
  options?: {
    maxDimension?: number;
    fillWhiteBackground?: boolean;
  }
): HTMLCanvasElement {
  const srcW = sourceImage.naturalWidth || sourceImage.width;
  const srcH = sourceImage.naturalHeight || sourceImage.height;
  const maxDim = options?.maxDimension;

  let outW = srcW;
  let outH = srcH;
  if (maxDim && Math.max(srcW, srcH) > maxDim) {
    const scale = maxDim / Math.max(srcW, srcH);
    outW = Math.max(1, Math.round(srcW * scale));
    outH = Math.max(1, Math.round(srcH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering is unavailable in this browser.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (options?.fillWhiteBackground) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
  }

  ctx.drawImage(sourceImage, 0, 0, outW, outH);

  if (!isDefaultAdjustments(adj)) {
    const imageData = ctx.getImageData(0, 0, outW, outH);
    applyColorAdjustmentsToPixels(imageData.data, adj);
    if (adj.sharpness > 0) {
      applySharpnessToPixels(imageData.data, outW, outH, adj.sharpness);
    }
    ctx.putImageData(imageData, 0, 0);

    if (adj.vignette > 0) {
      const alpha = Math.min(0.88, (adj.vignette / 100) * 0.85);
      const outerRadius = Math.hypot(outW / 2, outH / 2);
      const innerRadius = outerRadius * 0.42;
      const grad = ctx.createRadialGradient(
        outW / 2,
        outH / 2,
        innerRadius,
        outW / 2,
        outH / 2,
        outerRadius
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${alpha.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, outW, outH);
    }
  }

  return canvas;
}
