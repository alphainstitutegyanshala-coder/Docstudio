import { jsPDF } from 'jspdf';
import {
  calculateA4Placement,
  formatToMime,
  getJpegExifOrientation,
  type OutputFileFormat,
  type PageMarginPreset,
  type PageOrientation,
  type PdfQualityMode,
  type RasterImageFormat,
} from './docMath';

export interface LoadedImageItem {
  id: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  name: string;
  size: number;
  mimeType: string;
}

/**
 * Loads an image File into an HTMLImageElement to read its natural dimensions
 * (modern browsers automatically apply EXIF orientation for naturalWidth/naturalHeight).
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

/**
 * Creates a LoadedImageItem with a local object URL and natural dimensions.
 */
export async function readImageFile(file: File): Promise<LoadedImageItem> {
  const previewUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(previewUrl);
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    const guessedMime =
      file.type ||
      (/\.png$/i.test(file.name)
        ? 'image/png'
        : /\.webp$/i.test(file.name)
          ? 'image/webp'
          : 'image/jpeg');

    return {
      id,
      file,
      previewUrl,
      width: img.naturalWidth,
      height: img.naturalHeight,
      name: file.name,
      size: file.size,
      mimeType: guessedMime,
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }
}

/**
 * Draws an image onto a canvas at exact naturalWidth × naturalHeight (or optional scale)
 * with white matte when exporting to JPEG.
 */
export async function renderImageCanvas(
  previewUrl: string,
  targetFormat: RasterImageFormat,
  scale = 1
): Promise<HTMLCanvasElement> {
  const img = await loadImageElement(previewUrl);
  const clampedScale = Math.min(1, Math.max(0.05, scale));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * clampedScale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * clampedScale));

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering is unavailable in this browser.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (targetFormat === 'jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Encodes a canvas into a Blob for the chosen raster image format.
 */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  targetFormat: RasterImageFormat,
  quality?: number
): Promise<Blob> {
  const mime = formatToMime(targetFormat);
  const effectiveQuality =
    targetFormat === 'png'
      ? undefined
      : Math.min(1, Math.max(0.1, quality ?? 0.92));

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Image encoding failed in this browser.'));
        }
      },
      mime,
      effectiveQuality
    );
  });
}

/**
 * Prepares image payload for jsPDF at full naturalWidth × naturalHeight resolution
 * WITHOUT ever embedding giant uncompressed raw PNG/bitmap buffers:
 * - In 'original' mode:
 *   - Unrotated JPEGs embed their exact original JPEG bytes directly (sharp & realistic size).
 *   - PNGs, WEBP, and EXIF-rotated JPEGs encode full-resolution canvas as high-quality JPEG (0.93).
 * - In 'balanced' mode: encodes crisp JPEG at 0.85 quality (max 2400px long edge).
 */
async function preparePdfImagePayload(
  item: LoadedImageItem,
  qualityMode: PdfQualityMode
): Promise<{
  data: Uint8Array | string;
  format: 'JPEG';
  compression: 'FAST' | 'MEDIUM';
}> {
  const mime = item.mimeType.toLowerCase();
  const isJpeg = mime === 'image/jpeg' || mime === 'image/jpg' || /\.jpe?g$/i.test(item.name);

  if (qualityMode === 'original') {
    if (isJpeg) {
      const rawBytes = new Uint8Array(await item.file.arrayBuffer());
      const exifOrientation = getJpegExifOrientation(rawBytes);

      if (exifOrientation === 1) {
        // Already JPEG-compressed — embed original bytes at full resolution without bloat
        return {
          data: rawBytes,
          format: 'JPEG',
          compression: 'FAST',
        };
      }
    }

    // PNG, WEBP, or EXIF-rotated JPEG: full original dimensions encoded as crisp high-quality JPEG (0.93)
    const canvas = await renderImageCanvas(item.previewUrl, 'jpeg', 1);
    return {
      data: canvas.toDataURL('image/jpeg', 0.93),
      format: 'JPEG',
      compression: 'FAST',
    };
  }

  // Balanced mode: high-clarity JPEG encoding with moderate file size reduction
  const maxLongEdge = 2400;
  const longEdge = Math.max(item.width, item.height);
  const scale = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
  const canvas = await renderImageCanvas(item.previewUrl, 'jpeg', scale);

  return {
    data: canvas.toDataURL('image/jpeg', 0.85),
    format: 'JPEG',
    compression: 'MEDIUM',
  };
}

/**
 * Generates an A4 PDF containing every image fitted proportionally without distortion.
 * Keeps full resolution razor-sharp while preventing giant uncompressed bitmap bloat.
 */
export async function generateA4PdfBlob(
  images: readonly LoadedImageItem[],
  orientation: PageOrientation,
  marginPreset: PageMarginPreset,
  qualityMode: PdfQualityMode = 'original'
): Promise<Blob> {
  if (images.length === 0) {
    throw new Error('Select at least one image before creating a PDF.');
  }

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  for (let i = 0; i < images.length; i += 1) {
    const item = images[i];
    if (i > 0) {
      pdf.addPage('a4', orientation);
    }

    const payload = await preparePdfImagePayload(item, qualityMode);
    const placement = calculateA4Placement(
      item.width,
      item.height,
      orientation,
      marginPreset
    );

    pdf.addImage(
      payload.data,
      payload.format,
      placement.x,
      placement.y,
      placement.width,
      placement.height,
      undefined,
      payload.compression
    );
  }

  return pdf.output('blob');
}

/**
 * Encodes a full-resolution canvas directly as high-quality JPEG (0.93) and wraps it
 * into a crisp A4 PDF using 'FAST' compression (prevents 50–90MB uncompressed PDF bugs).
 */
export function exportCanvasToA4PdfBlob(
  sourceCanvas: HTMLCanvasElement,
  options?: {
    orientation?: PageOrientation;
    marginPreset?: PageMarginPreset;
    jpegQuality?: number;
  }
): Blob {
  const orientation: PageOrientation =
    options?.orientation ?? (sourceCanvas.width > sourceCanvas.height ? 'landscape' : 'portrait');
  const marginPreset: PageMarginPreset = options?.marginPreset ?? 'none';
  const quality = Math.min(0.98, Math.max(0.6, options?.jpegQuality ?? 0.93));

  // Ensure crisp white matte if the canvas contains any transparent pixels
  const flattened = document.createElement('canvas');
  flattened.width = sourceCanvas.width;
  flattened.height = sourceCanvas.height;
  const ctx = flattened.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering is unavailable in this browser.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, flattened.width, flattened.height);
  ctx.drawImage(sourceCanvas, 0, 0);

  const jpegDataUrl = flattened.toDataURL('image/jpeg', quality);
  const placement = calculateA4Placement(
    flattened.width,
    flattened.height,
    orientation,
    marginPreset
  );

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pdf.addImage(
    jpegDataUrl,
    'JPEG',
    placement.x,
    placement.y,
    placement.width,
    placement.height,
    undefined,
    'FAST'
  );

  return pdf.output('blob');
}

/**
 * Converts a loaded image to JPG, PNG, WEBP, or single-page A4 PDF.
 * Transparent pixels are filled with crisp white when exporting to JPG.
 */
export async function convertFileFormat(
  item: LoadedImageItem,
  targetFormat: OutputFileFormat,
  quality = 0.92
): Promise<Blob> {
  if (targetFormat === 'pdf') {
    const orientation: PageOrientation =
      item.width > item.height ? 'landscape' : 'portrait';
    return generateA4PdfBlob([item], orientation, 'none', 'original');
  }

  const canvas = await renderImageCanvas(item.previewUrl, targetFormat, 1);
  return canvasToBlob(canvas, targetFormat, quality);
}

/**
 * Triggers a clean browser file download for any Blob without popups.
 */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}
