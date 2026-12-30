export type PageOrientation = 'portrait' | 'landscape';
export type PageMarginPreset = 'none' | 'small' | 'medium';
export type PdfQualityMode = 'original' | 'balanced';
export type RasterImageFormat = 'jpeg' | 'png' | 'webp';
export type OutputFileFormat = RasterImageFormat | 'pdf';
export type CompressorMode = 'quality' | 'target';

export const A4_DIMENSIONS_MM = {
  short: 210,
  long: 297,
} as const;

export const MARGIN_PRESETS_MM: Record<PageMarginPreset, number> = {
  none: 0,
  small: 10,
  medium: 20,
};

export const TARGET_KB_PRESETS = [50, 100, 200, 500] as const;

export const SUPPORTED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export interface A4PageMetrics {
  pageWidth: number;
  pageHeight: number;
  margin: number;
  contentWidth: number;
  contentHeight: number;
}

export interface A4Placement extends A4PageMetrics {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Returns A4 page dimensions and usable content area in millimeters.
 */
export function getA4PageMetrics(
  orientation: PageOrientation,
  marginPreset: PageMarginPreset
): A4PageMetrics {
  const pageWidth =
    orientation === 'portrait' ? A4_DIMENSIONS_MM.short : A4_DIMENSIONS_MM.long;
  const pageHeight =
    orientation === 'portrait' ? A4_DIMENSIONS_MM.long : A4_DIMENSIONS_MM.short;
  const margin = MARGIN_PRESETS_MM[marginPreset];
  const contentWidth = Math.max(1, pageWidth - margin * 2);
  const contentHeight = Math.max(1, pageHeight - margin * 2);

  return {
    pageWidth,
    pageHeight,
    margin,
    contentWidth,
    contentHeight,
  };
}

/**
 * Computes centered, aspect-ratio-preserving image placement on an A4 page
 * without stretching or distortion.
 */
export function calculateA4Placement(
  imageWidth: number,
  imageHeight: number,
  orientation: PageOrientation,
  marginPreset: PageMarginPreset
): A4Placement {
  const metrics = getA4PageMetrics(orientation, marginPreset);
  const safeW = Number.isFinite(imageWidth) && imageWidth > 0 ? imageWidth : 1;
  const safeH = Number.isFinite(imageHeight) && imageHeight > 0 ? imageHeight : 1;

  const scale = Math.min(metrics.contentWidth / safeW, metrics.contentHeight / safeH);
  const width = safeW * scale;
  const height = safeH * scale;
  const x = (metrics.pageWidth - width) / 2;
  const y = (metrics.pageHeight - height) / 2;

  return {
    ...metrics,
    x,
    y,
    width,
    height,
  };
}

/**
 * Returns a new array with the item at `index` shifted up (-1) or down (+1).
 * Leaves the array unchanged when moving past list boundaries.
 */
export function reorderItem<T>(
  items: readonly T[],
  index: number,
  direction: 'up' | 'down'
): T[] {
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (
    index < 0 ||
    index >= items.length ||
    targetIndex < 0 ||
    targetIndex >= items.length
  ) {
    return items.slice();
  }
  const next = items.slice();
  const temp = next[index];
  next[index] = next[targetIndex];
  next[targetIndex] = temp;
  return next;
}

/**
 * Formats byte counts into crisp human-readable units.
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export interface SizeDelta {
  byteDiff: number;
  percentChange: number;
  direction: 'smaller' | 'larger' | 'same';
  label: string;
}

/**
 * Computes exact byte difference and percentage change between original and output sizes.
 */
export function calculateSizeDelta(
  originalBytes: number,
  convertedBytes: number
): SizeDelta {
  if (
    !Number.isFinite(originalBytes) ||
    originalBytes <= 0 ||
    !Number.isFinite(convertedBytes) ||
    convertedBytes < 0
  ) {
    return {
      byteDiff: 0,
      percentChange: 0,
      direction: 'same',
      label: 'No change',
    };
  }

  const byteDiff = convertedBytes - originalBytes;
  const percentChange = (Math.abs(byteDiff) / originalBytes) * 100;

  if (byteDiff === 0) {
    return {
      byteDiff: 0,
      percentChange: 0,
      direction: 'same',
      label: 'Same size',
    };
  }

  const formattedPct =
    percentChange < 1 && percentChange > 0
      ? '<1%'
      : `${Math.round(percentChange)}%`;

  if (byteDiff < 0) {
    return {
      byteDiff,
      percentChange,
      direction: 'smaller',
      label: `${formattedPct} smaller`,
    };
  }

  return {
    byteDiff,
    percentChange,
    direction: 'larger',
    label: `${formattedPct} larger`,
  };
}

/**
 * Computes saved percentage label specifically for the Before vs After compression card.
 */
export function formatSavedSummary(
  originalBytes: number,
  compressedBytes: number
): { savedPercentText: string; direction: 'smaller' | 'larger' | 'same' } {
  const delta = calculateSizeDelta(originalBytes, compressedBytes);
  if (delta.direction === 'smaller') {
    const pct = delta.percentChange < 1 && delta.percentChange > 0
      ? '<1%'
      : `${Math.round(delta.percentChange)}%`;
    return { savedPercentText: `${pct} saved`, direction: 'smaller' };
  }
  if (delta.direction === 'larger') {
    const pct = delta.percentChange < 1 && delta.percentChange > 0
      ? '<1%'
      : `${Math.round(delta.percentChange)}%`;
    return { savedPercentText: `+${pct}`, direction: 'larger' };
  }
  return { savedPercentText: '0%', direction: 'same' };
}

/**
 * Checks whether a File's MIME type or extension is a supported JPG, PNG, or WEBP image.
 */
export function isSupportedImageFile(file: { type: string; name: string }): boolean {
  const mime = file.type.toLowerCase();
  if ((SUPPORTED_IMAGE_MIME_TYPES as readonly string[]).includes(mime)) {
    return true;
  }
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

/**
 * Checks whether a File is a PDF document.
 */
export function isSupportedPdfFile(file: { type: string; name: string }): boolean {
  const mime = file.type.toLowerCase();
  if (mime === 'application/pdf') {
    return true;
  }
  return /\.pdf$/i.test(file.name);
}

/**
 * Checks whether a File is supported by the High-Res Compressor (JPG, PNG, WEBP, or PDF).
 */
export function isSupportedCompressorFile(file: { type: string; name: string }): boolean {
  return isSupportedImageFile(file) || isSupportedPdfFile(file);
}

/**
 * Reads the JPEG EXIF Orientation tag (1..8) directly from raw bytes without decoding pixels.
 * Returns 1 when no EXIF tag is present or the input is not a JPEG.
 */
export function getJpegExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return 1;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;

    if (marker === 0xffda || marker === 0xffd9) {
      break;
    }

    if (offset + 2 > view.byteLength) {
      break;
    }

    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > view.byteLength) {
      break;
    }

    // APP1 marker containing Exif\0\0 header
    if (marker === 0xffe1 && segmentLength >= 16) {
      const exifOffset = offset + 2;
      if (
        bytes[exifOffset] === 0x45 && // E
        bytes[exifOffset + 1] === 0x78 && // x
        bytes[exifOffset + 2] === 0x69 && // i
        bytes[exifOffset + 3] === 0x66 && // f
        bytes[exifOffset + 4] === 0x00 &&
        bytes[exifOffset + 5] === 0x00
      ) {
        const tiffStart = exifOffset + 6;
        if (tiffStart + 8 <= view.byteLength) {
          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949;
          if (!littleEndian && byteOrder !== 0x4d4d) {
            return 1;
          }
          const ifdOffset = view.getUint32(tiffStart + 4, littleEndian);
          const dirStart = tiffStart + ifdOffset;
          if (dirStart + 2 <= view.byteLength) {
            const entries = view.getUint16(dirStart, littleEndian);
            for (let i = 0; i < entries; i += 1) {
              const entryOffset = dirStart + 2 + i * 12;
              if (entryOffset + 12 > view.byteLength) {
                break;
              }
              const tag = view.getUint16(entryOffset, littleEndian);
              if (tag === 0x0112) {
                const value = view.getUint16(entryOffset + 8, littleEndian);
                return value >= 1 && value <= 8 ? value : 1;
              }
            }
          }
        }
      }
      return 1;
    }

    offset += segmentLength;
  }

  return 1;
}

/**
 * Strips any existing extension and invalid filesystem characters, then appends target extension.
 */
export function sanitizeFileName(
  rawName: string,
  fallback: string,
  extension: string
): string {
  const cleanExt = extension.replace(/^\.+/, '').toLowerCase();
  const withoutExt = rawName.trim().replace(/\.[^./\\]+$/, '');
  const sanitized = withoutExt
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

  const base = sanitized || fallback;
  return `${base}.${cleanExt}`;
}

/**
 * Converts a target KB value to bytes with sensible clamping (min 10 KB, max 50,000 KB).
 */
export function clampTargetKb(kb: number): number {
  if (!Number.isFinite(kb)) {
    return 100;
  }
  return Math.min(50000, Math.max(10, Math.round(kb)));
}

/**
 * Suggests a sensible default output format when switching to the Converter tab.
 */
export function getOppositeImageFormat(mimeType: string, fileName = ''): RasterImageFormat {
  const normalized = mimeType.toLowerCase();
  if (normalized === 'image/png' || /\.png$/i.test(fileName)) {
    return 'jpeg';
  }
  if (normalized === 'image/webp' || /\.webp$/i.test(fileName)) {
    return 'jpeg';
  }
  return 'png';
}

export function formatToMime(format: OutputFileFormat): string {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  if (format === 'pdf') return 'application/pdf';
  return 'image/png';
}

export function formatToExtension(format: OutputFileFormat): string {
  if (format === 'jpeg') return 'jpg';
  if (format === 'webp') return 'webp';
  if (format === 'pdf') return 'pdf';
  return 'png';
}

export function formatDisplayLabel(format: OutputFileFormat): 'JPG' | 'PNG' | 'WEBP' | 'PDF' {
  if (format === 'jpeg') return 'JPG';
  if (format === 'webp') return 'WEBP';
  if (format === 'pdf') return 'PDF';
  return 'PNG';
}

export function formatLabelFromMime(
  mimeType: string,
  fileName = ''
): 'JPG' | 'PNG' | 'WEBP' | 'PDF' {
  const normalized = mimeType.toLowerCase();
  if (normalized === 'application/pdf' || /\.pdf$/i.test(fileName)) {
    return 'PDF';
  }
  if (normalized === 'image/webp' || /\.webp$/i.test(fileName)) {
    return 'WEBP';
  }
  if (normalized === 'image/png' || /\.png$/i.test(fileName)) {
    return 'PNG';
  }
  return 'JPG';
}

export function rasterFormatFromMime(mimeType: string, fileName = ''): RasterImageFormat {
  const label = formatLabelFromMime(mimeType, fileName);
  if (label === 'PNG') return 'png';
  if (label === 'WEBP') return 'webp';
  return 'jpeg';
}
