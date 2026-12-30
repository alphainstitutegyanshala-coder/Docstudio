import {
  getOverlayFontCss,
  getRotatedDimensions,
  getStraightenCoverScale,
  isFullCrop,
  type DrawStroke,
  type PhotoEditorState,
  type TextOverlay,
  type TransformState,
} from './photoEditorState';
import {
  applyColorAdjustmentsToPixels,
  applySharpnessToPixels,
  isDefaultAdjustments,
} from './photoGrading';

/**
 * Renders rotated, straightened, and flipped base frame onto a canvas.
 */
function buildTransformedBaseCanvas(
  sourceImage: HTMLImageElement,
  transform: TransformState,
  maxDimension?: number,
  fillWhiteBackground = false
): HTMLCanvasElement {
  const srcW = sourceImage.naturalWidth || sourceImage.width;
  const srcH = sourceImage.naturalHeight || sourceImage.height;
  const rotDims = getRotatedDimensions(srcW, srcH, transform.rotation);

  let outW = rotDims.width;
  let outH = rotDims.height;
  if (maxDimension && Math.max(outW, outH) > maxDimension) {
    const scale = maxDimension / Math.max(outW, outH);
    outW = Math.max(1, Math.round(outW * scale));
    outH = Math.max(1, Math.round(outH * scale));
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

  if (fillWhiteBackground) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
  }

  // Fit draw dimensions to match post-rotation canvas aspect ratio
  const fitScale = outW / rotDims.width;
  const drawW = srcW * fitScale;
  const drawH = srcH * fitScale;
  const coverScale = getStraightenCoverScale(outW, outH, transform.straighten);

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.scale(transform.flipX ? -1 : 1, transform.flipY ? -1 : 1);
  ctx.rotate(((transform.rotation + transform.straighten) * Math.PI) / 180);
  ctx.scale(coverScale, coverScale);
  ctx.drawImage(sourceImage, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas;
}

/**
 * Slices and bakes rotation, straighten, flip, and crop box directly into a fresh full-resolution canvas
 * so tapping Apply in Crop truly cuts the image and updates its resolution.
 */
export function bakeTransformAndCropCanvas(
  sourceImage: HTMLImageElement,
  transform: TransformState,
  fillWhiteBackground = false
): HTMLCanvasElement {
  const base = buildTransformedBaseCanvas(
    sourceImage,
    transform,
    undefined,
    fillWhiteBackground
  );

  if (isFullCrop(transform.crop)) {
    return base;
  }

  const c = transform.crop;
  const sx = Math.max(0, Math.min(base.width - 1, Math.round(c.x * base.width)));
  const sy = Math.max(0, Math.min(base.height - 1, Math.round(c.y * base.height)));
  const sw = Math.max(1, Math.min(base.width - sx, Math.round(c.width * base.width)));
  const sh = Math.max(1, Math.min(base.height - sy, Math.round(c.height * base.height)));

  const sliced = document.createElement('canvas');
  sliced.width = sw;
  sliced.height = sh;
  const ctx = sliced.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(base, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  return sliced;
}

/**
 * Draws a freehand path onto a canvas context scaled to canvas pixel dimensions.
 */
function traceStrokePath(
  ctx: CanvasRenderingContext2D,
  stroke: DrawStroke,
  w: number,
  h: number
): void {
  if (stroke.points.length === 0) return;
  ctx.beginPath();
  if (stroke.points.length === 1) {
    const p = stroke.points[0];
    ctx.moveTo(p.x * w, p.y * h);
    ctx.lineTo(p.x * w + 0.1, p.y * h + 0.1);
    return;
  }
  ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
  for (let i = 1; i < stroke.points.length - 1; i += 1) {
    const curr = stroke.points[i];
    const next = stroke.points[i + 1];
    const mx = ((curr.x + next.x) / 2) * w;
    const my = ((curr.y + next.y) / 2) * h;
    ctx.quadraticCurveTo(curr.x * w, curr.y * h, mx, my);
  }
  const last = stroke.points[stroke.points.length - 1];
  ctx.lineTo(last.x * w, last.y * h);
}

/**
 * Renders Pen, Highlighter, Blur, and Pixelate strokes permanently onto the canvas.
 */
function renderStrokes(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  strokes: readonly DrawStroke[]
): void {
  if (strokes.length === 0) return;
  const w = canvas.width;
  const h = canvas.height;
  const minDim = Math.min(w, h);

  // Lazily snapshot base pixels once for privacy blur/pixelate brush strokes
  let blurSnapshot: HTMLCanvasElement | null = null;
  let pixelateSnapshot: HTMLCanvasElement | null = null;

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const lineWidth = Math.max(2, stroke.size * minDim);

    if (stroke.tool === 'pen') {
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.globalAlpha = stroke.opacity;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      traceStrokePath(ctx, stroke, w, h);
      ctx.stroke();
      ctx.restore();
    } else if (stroke.tool === 'highlighter') {
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.globalAlpha = 0.42;
      ctx.globalCompositeOperation = 'multiply';
      ctx.lineWidth = lineWidth * 1.45;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      traceStrokePath(ctx, stroke, w, h);
      ctx.stroke();
      ctx.restore();
    } else if (stroke.tool === 'blur') {
      if (!blurSnapshot) {
        blurSnapshot = document.createElement('canvas');
        blurSnapshot.width = w;
        blurSnapshot.height = h;
        const bctx = blurSnapshot.getContext('2d');
        if (bctx) {
          const blurRadius = Math.max(6, Math.round(minDim * 0.022));
          bctx.filter = `blur(${blurRadius}px)`;
          bctx.drawImage(canvas, 0, 0);
          bctx.filter = 'none';
        }
      }

      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = w;
      maskCanvas.height = h;
      const mctx = maskCanvas.getContext('2d');
      if (mctx) {
        mctx.strokeStyle = '#000000';
        mctx.lineWidth = lineWidth * 1.5;
        mctx.lineCap = 'round';
        mctx.lineJoin = 'round';
        traceStrokePath(mctx, stroke, w, h);
        mctx.stroke();
        mctx.globalCompositeOperation = 'source-in';
        mctx.drawImage(blurSnapshot, 0, 0);
        ctx.drawImage(maskCanvas, 0, 0);
      }
    } else if (stroke.tool === 'pixelate') {
      if (!pixelateSnapshot) {
        const block = Math.max(8, Math.round(minDim * 0.03));
        const tiny = document.createElement('canvas');
        tiny.width = Math.max(1, Math.round(w / block));
        tiny.height = Math.max(1, Math.round(h / block));
        const tctx = tiny.getContext('2d');
        if (tctx) {
          tctx.imageSmoothingEnabled = false;
          tctx.drawImage(canvas, 0, 0, tiny.width, tiny.height);
        }

        pixelateSnapshot = document.createElement('canvas');
        pixelateSnapshot.width = w;
        pixelateSnapshot.height = h;
        const pctx = pixelateSnapshot.getContext('2d');
        if (pctx) {
          pctx.imageSmoothingEnabled = false;
          pctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, 0, 0, w, h);
        }
      }

      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = w;
      maskCanvas.height = h;
      const mctx = maskCanvas.getContext('2d');
      if (mctx) {
        mctx.strokeStyle = '#000000';
        mctx.lineWidth = lineWidth * 1.5;
        mctx.lineCap = 'round';
        mctx.lineJoin = 'round';
        traceStrokePath(mctx, stroke, w, h);
        mctx.stroke();
        mctx.globalCompositeOperation = 'source-in';
        mctx.drawImage(pixelateSnapshot, 0, 0);
        ctx.drawImage(maskCanvas, 0, 0);
      }
    }
  }
}

/**
 * Draws custom text / watermark overlays scaled cleanly to full resolution.
 */
function renderTextOverlays(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  overlays: readonly TextOverlay[]
): void {
  for (const overlay of overlays) {
    const text = overlay.text.trim();
    if (!text) continue;

    const fontPx = Math.max(12, Math.round((overlay.size / 100) * w));
    const weight = overlay.bold || overlay.fontFamily === 'display' ? '800' : '600';
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0.08, overlay.opacity));
    ctx.font = `${weight} ${fontPx}px ${getOverlayFontCss(overlay.fontFamily)}`;
    ctx.fillStyle = overlay.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Subtle soft contrast shadow so text reads crisply on bright or dark photos
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = Math.max(2, Math.round(fontPx * 0.14));
    ctx.shadowOffsetY = Math.max(1, Math.round(fontPx * 0.04));

    const lines = text.split('\n');
    const lineHeight = fontPx * 1.22;
    const totalHeight = (lines.length - 1) * lineHeight;
    const cx = overlay.x * w;
    const cy = overlay.y * h - totalHeight / 2;

    for (let i = 0; i < lines.length; i += 1) {
      ctx.fillText(lines[i], cx, cy + i * lineHeight);
    }
    ctx.restore();
  }
}

/**
 * Full unified Photo Studio render pipeline (transform -> crop -> grade -> draw/blur -> text).
 * Pass `maxDimension` for snappy live preview, omit it for 100% full-resolution export.
 */
export function renderEditedPhotoCanvas(
  sourceImage: HTMLImageElement,
  state: PhotoEditorState,
  options?: {
    maxDimension?: number;
    applyCrop?: boolean;
    fillWhiteBackground?: boolean;
  }
): HTMLCanvasElement {
  const applyCrop = options?.applyCrop ?? true;
  const base = buildTransformedBaseCanvas(
    sourceImage,
    state.transform,
    options?.maxDimension,
    options?.fillWhiteBackground ?? false
  );

  let workingCanvas = base;
  if (applyCrop && !isFullCrop(state.transform.crop)) {
    const c = state.transform.crop;
    const sx = Math.round(c.x * base.width);
    const sy = Math.round(c.y * base.height);
    const sw = Math.max(1, Math.round(c.width * base.width));
    const sh = Math.max(1, Math.round(c.height * base.height));

    const cropped = document.createElement('canvas');
    cropped.width = sw;
    cropped.height = sh;
    const cctx = cropped.getContext('2d');
    if (cctx) {
      cctx.imageSmoothingEnabled = true;
      cctx.imageSmoothingQuality = 'high';
      cctx.drawImage(base, sx, sy, sw, sh, 0, 0, sw, sh);
    }
    workingCanvas = cropped;
  }

  const ctx = workingCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering is unavailable.');
  }

  // 1. Existing Color Grading & Sharpness (untouched logic!)
  if (!isDefaultAdjustments(state.adjustments)) {
    const imgData = ctx.getImageData(0, 0, workingCanvas.width, workingCanvas.height);
    applyColorAdjustmentsToPixels(imgData.data, state.adjustments);
    if (state.adjustments.sharpness > 0) {
      applySharpnessToPixels(
        imgData.data,
        workingCanvas.width,
        workingCanvas.height,
        state.adjustments.sharpness
      );
    }
    ctx.putImageData(imgData, 0, 0);

    if (state.adjustments.vignette > 0) {
      const alpha = Math.min(0.88, (state.adjustments.vignette / 100) * 0.85);
      const ow = workingCanvas.width;
      const oh = workingCanvas.height;
      const outer = Math.hypot(ow / 2, oh / 2);
      const grad = ctx.createRadialGradient(ow / 2, oh / 2, outer * 0.42, ow / 2, oh / 2, outer);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${alpha.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, ow, oh);
    }
  }

  // 2. Pen, Highlighter, Blur & Pixelate Privacy Strokes
  renderStrokes(ctx, workingCanvas, state.strokes);

  // 3. Text & Watermark Overlays
  renderTextOverlays(ctx, workingCanvas.width, workingCanvas.height, state.textOverlays);

  return workingCanvas;
}
