export type PageNumFormat = 'plain' | 'slash' | 'of';

export type PageNumPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface Rgb01 {
  r: number;
  g: number;
  b: number;
}

export interface RangeGroup {
  label: string;
  pages: number[];
}

/**
 * Parses a comma-separated 1-based page selection like "1-3, 5, 8-10"
 * into unique valid page numbers (1..maxPage), preserving first-seen order.
 */
export function parsePageRanges(
  input: string,
  maxPage: number
): { pages: number[]; error?: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { pages: [], error: 'Enter at least one page or range (e.g., 1-3, 5).' };
  }
  if (maxPage < 1) {
    return { pages: [], error: 'Upload a PDF first.' };
  }

  const seen = new Set<number>();
  const pages: number[] = [];
  const tokens = trimmed.split(',').map((t) => t.trim()).filter(Boolean);

  for (const token of tokens) {
    const single = /^(\d+)$/.exec(token);
    if (single) {
      const n = Number(single[1]);
      if (n < 1 || n > maxPage) {
        return { pages: [], error: `Page ${n} is out of range (1–${maxPage}).` };
      }
      if (!seen.has(n)) {
        seen.add(n);
        pages.push(n);
      }
      continue;
    }

    const range = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(token);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start < 1 || end < 1 || start > maxPage || end > maxPage) {
        return { pages: [], error: `Range "${token}" is out of bounds (1–${maxPage}).` };
      }
      const step = start <= end ? 1 : -1;
      for (let n = start; step > 0 ? n <= end : n >= end; n += step) {
        if (!seen.has(n)) {
          seen.add(n);
          pages.push(n);
        }
      }
      continue;
    }

    return { pages: [], error: `Invalid range syntax: "${token}". Use e.g. 1-3, 5.` };
  }

  if (pages.length === 0) {
    return { pages: [], error: 'No valid pages matched.' };
  }
  return { pages };
}

/**
 * Parses comma-separated range groups like "1-2, 3-5, 6" into separate output PDFs.
 */
export function parseMultiRangeGroups(
  input: string,
  maxPage: number
): { groups: RangeGroup[]; error?: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { groups: [], error: 'Enter comma-separated ranges (e.g., 1-2, 3-5).' };
  }
  if (maxPage < 1) {
    return { groups: [], error: 'Upload a PDF first.' };
  }

  const tokens = trimmed.split(',').map((t) => t.trim()).filter(Boolean);
  const groups: RangeGroup[] = [];

  for (const token of tokens) {
    const parsed = parsePageRanges(token, maxPage);
    if (parsed.error) {
      return { groups: [], error: parsed.error };
    }
    const cleanLabel = token.replace(/\s+/g, '').replace(/[–—]/g, '-');
    groups.push({
      label: `pages-${cleanLabel}`,
      pages: parsed.pages,
    });
  }

  if (groups.length === 0) {
    return { groups: [], error: 'No valid ranges provided.' };
  }
  return { groups };
}

export function hexToRgb01(hex: string): Rgb01 {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return { r: 0, g: 0, b: 0 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export function formatPageNumberText(
  format: PageNumFormat,
  pageNumber: number,
  totalPages: number
): string {
  if (format === 'plain') return String(pageNumber);
  if (format === 'slash') return `${pageNumber} / ${totalPages}`;
  return `Page ${pageNumber} of ${totalPages}`;
}

export function shouldSkipPageNumber(pageIndexZeroBased: number, skipCoverPage: boolean): boolean {
  return skipCoverPage && pageIndexZeroBased === 0;
}

/**
 * Computes PDF bottom-left-origin text coordinates for all 6 page number positions.
 */
export function computePageNumberCoords(
  position: PageNumPosition,
  pageWidth: number,
  pageHeight: number,
  marginPts: number,
  textWidth: number,
  fontSize: number
): { x: number; y: number } {
  const isTop = position.startsWith('top-');
  const isLeft = position.endsWith('-left');
  const isRight = position.endsWith('-right');

  let x = (pageWidth - textWidth) / 2;
  if (isLeft) x = marginPts;
  else if (isRight) x = Math.max(marginPts, pageWidth - marginPts - textWidth);

  const y = isTop
    ? Math.max(fontSize, pageHeight - marginPts - fontSize * 0.78)
    : Math.max(4, marginPts);

  return { x, y };
}

/**
 * Computes staggered diagonal tile grid centers covering a page cleanly for tiled watermarks.
 */
export function computeWatermarkTileCenters(
  pageWidth: number,
  pageHeight: number,
  textWidth: number,
  fontSize: number
): Array<{ x: number; y: number }> {
  const stepX = Math.max(textWidth + 64, pageWidth * 0.36, 160);
  const stepY = Math.max(fontSize * 3.8, pageHeight * 0.19, 120);
  const centers: Array<{ x: number; y: number }> = [];

  let row = 0;
  for (let y = stepY * 0.55; y < pageHeight + stepY * 0.2; y += stepY) {
    const offset = row % 2 === 1 ? stepX * 0.5 : 0;
    for (let x = -stepX * 0.2 + offset; x < pageWidth + stepX * 0.3; x += stepX) {
      centers.push({ x, y });
    }
    row += 1;
  }
  return centers;
}

/**
 * Removes white/near-white paper backgrounds from uploaded signature or stamp photos
 * in-place on RGBA pixel data, using smooth alpha ramping so ink edges stay clean.
 * `sensitivity` ranges 0..100 (higher removes darker off-white shadows).
 */
export function removeWhiteBackgroundFromPixels(
  data: Uint8ClampedArray,
  sensitivity: number
): Uint8ClampedArray {
  const s = Math.min(100, Math.max(0, sensitivity));
  // Higher sensitivity lowers the whiteness cutoff so light gray paper disappears cleanly
  const hardWhite = 248 - s * 1.15; // ~248 down to ~133
  const softStart = Math.max(40, hardWhite - 46); // smooth transition feather band

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a === 0) continue;

    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);

    // Protect vivid colored ink (blue/red/green stamps & pens) from being erased
    if (chroma > 42 && luma < 235) {
      continue;
    }

    if (luma >= hardWhite) {
      data[i + 3] = 0;
    } else if (luma > softStart) {
      const t = (hardWhite - luma) / Math.max(1, hardWhite - softStart);
      data[i + 3] = Math.round(a * t * t);
    }
  }
  return data;
}
