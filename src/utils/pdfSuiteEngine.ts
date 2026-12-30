import JSZip from 'jszip';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import {
  computePageNumberCoords,
  computeWatermarkTileCenters,
  formatPageNumberText,
  hexToRgb01,
  removeWhiteBackgroundFromPixels,
  shouldSkipPageNumber,
  type PageNumFormat,
  type PageNumPosition,
  type RangeGroup,
} from './pdfRange';

export interface MergePageSpec {
  fileId: string;
  pageIndex0: number;
  /** Additional CW rotation in degrees (0 | 90 | 180 | 270) */
  rotation: number;
}

export interface SignOverlaySpec {
  id: string;
  dataUrl: string;
  /** Center X normalized [0..1] across displayed page width */
  xPct: number;
  /** Center Y normalized [0..1] from top across displayed page height */
  yPct: number;
  /** Width normalized [0..1] of displayed page width */
  widthPct: number;
  /** Aspect ratio (naturalWidth / naturalHeight) */
  aspect: number;
  /** Clockwise rotation degrees (-180..180) */
  rotationDeg: number;
  opacity?: number;
}

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  fontSize: number;
  /** 10..100 */
  opacityPct: number;
  /** degrees, e.g. 0, 45, -45 */
  rotationDeg: number;
  colorHex: string;
  layout: 'single' | 'tiled';
}

export interface PageNumbersConfig {
  enabled: boolean;
  format: PageNumFormat;
  position: PageNumPosition;
  fontSize: number;
  colorHex: string;
  marginPts: number;
  skipCoverPage: boolean;
}

function toBlobPart(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return bytes.slice() as Uint8Array<ArrayBuffer>;
}

/**
 * Merges ordered pages from one or multiple source PDFs directly in the browser,
 * preserving vector quality and applying per-page 90° rotations.
 */
export async function mergePdfPages(
  sourceFiles: ReadonlyMap<string, Uint8Array>,
  orderedPages: ReadonlyArray<MergePageSpec>,
  onProgress?: (pct: number, label: string) => void
): Promise<Blob> {
  if (orderedPages.length === 0) {
    throw new Error('Add at least one PDF page to merge.');
  }

  onProgress?.(5, 'Loading source PDFs…');
  const loadedDocs = new Map<string, PDFDocument>();
  const neededIds = Array.from(new Set(orderedPages.map((p) => p.fileId)));

  for (let i = 0; i < neededIds.length; i += 1) {
    const id = neededIds[i];
    const bytes = sourceFiles.get(id);
    if (!bytes) continue;
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    loadedDocs.set(id, doc);
    onProgress?.(Math.round(5 + ((i + 1) / Math.max(neededIds.length, 1)) * 25), 'Loading PDFs…');
  }

  const outPdf = await PDFDocument.create();
  for (let i = 0; i < orderedPages.length; i += 1) {
    const spec = orderedPages[i];
    const srcDoc = loadedDocs.get(spec.fileId);
    if (!srcDoc) continue;

    const [copied] = await outPdf.copyPages(srcDoc, [spec.pageIndex0]);
    if (spec.rotation % 360 !== 0) {
      const existingAngle = copied.getRotation().angle;
      copied.setRotation(degrees((existingAngle + spec.rotation) % 360));
    }
    outPdf.addPage(copied);

    const pct = Math.round(30 + ((i + 1) / orderedPages.length) * 60);
    onProgress?.(pct, `Merging page ${i + 1} of ${orderedPages.length}…`);
  }

  onProgress?.(94, 'Saving merged PDF…');
  const outBytes = await outPdf.save();
  onProgress?.(100, 'Done!');
  return new Blob([toBlobPart(outBytes)], { type: 'application/pdf' });
}

/**
 * Extracts selected 1-based page numbers from one source PDF into a single new PDF.
 */
export async function extractPdfPages(
  sourceBytes: Uint8Array,
  pageNumbers1Based: ReadonlyArray<number>,
  rotationsByPage?: ReadonlyMap<number, number>,
  onProgress?: (pct: number, label: string) => void
): Promise<Blob> {
  if (pageNumbers1Based.length === 0) {
    throw new Error('Select at least one page to extract.');
  }
  onProgress?.(15, 'Reading PDF…');
  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const outPdf = await PDFDocument.create();
  const maxPage = srcDoc.getPageCount();

  for (let i = 0; i < pageNumbers1Based.length; i += 1) {
    const pNum = pageNumbers1Based[i];
    if (pNum < 1 || pNum > maxPage) continue;
    const [copied] = await outPdf.copyPages(srcDoc, [pNum - 1]);
    const extraRot = rotationsByPage?.get(pNum) ?? 0;
    if (extraRot % 360 !== 0) {
      copied.setRotation(degrees((copied.getRotation().angle + extraRot) % 360));
    }
    outPdf.addPage(copied);
    onProgress?.(Math.round(20 + ((i + 1) / pageNumbers1Based.length) * 68), `Extracting page ${pNum}…`);
  }

  const outBytes = await outPdf.save();
  onProgress?.(100, 'Done!');
  return new Blob([toBlobPart(outBytes)], { type: 'application/pdf' });
}

/**
 * Splits every page of a PDF into its own single-page PDF bundled inside a .zip archive.
 */
export async function splitEveryPageToZip(
  sourceBytes: Uint8Array,
  baseName: string,
  rotationsByPage?: ReadonlyMap<number, number>,
  onProgress?: (pct: number, label: string) => void
): Promise<Blob> {
  onProgress?.(10, 'Opening PDF…');
  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const zip = new JSZip();
  const padWidth = Math.max(2, String(total).length);

  for (let i = 0; i < total; i += 1) {
    const single = await PDFDocument.create();
    const [copied] = await single.copyPages(srcDoc, [i]);
    const extraRot = rotationsByPage?.get(i + 1) ?? 0;
    if (extraRot % 360 !== 0) {
      copied.setRotation(degrees((copied.getRotation().angle + extraRot) % 360));
    }
    single.addPage(copied);
    const bytes = await single.save();
    const numStr = String(i + 1).padStart(padWidth, '0');
    zip.file(`${baseName}-page-${numStr}.pdf`, bytes);
    onProgress?.(Math.round(12 + ((i + 1) / total) * 72), `Splitting page ${i + 1} of ${total}…`);
  }

  onProgress?.(90, 'Creating ZIP archive…');
  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  onProgress?.(100, 'Done!');
  return zipBlob;
}

/**
 * Splits a PDF into multiple PDFs grouped by range expressions, bundled into a .zip
 * (or returned directly as a PDF if only one range group is given).
 */
export async function splitPdfByRangeGroups(
  sourceBytes: Uint8Array,
  groups: ReadonlyArray<RangeGroup>,
  baseName: string,
  rotationsByPage?: ReadonlyMap<number, number>,
  onProgress?: (pct: number, label: string) => void
): Promise<{ blob: Blob; ext: 'pdf' | 'zip' }> {
  if (groups.length === 0) {
    throw new Error('Enter at least one range to split.');
  }

  if (groups.length === 1) {
    const blob = await extractPdfPages(sourceBytes, groups[0].pages, rotationsByPage, onProgress);
    return { blob, ext: 'pdf' };
  }

  onProgress?.(10, 'Opening PDF…');
  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const zip = new JSZip();

  for (let g = 0; g < groups.length; g += 1) {
    const group = groups[g];
    const part = await PDFDocument.create();
    const indices = group.pages.map((p) => p - 1);
    const copiedPages = await part.copyPages(srcDoc, indices);

    copiedPages.forEach((copied, i) => {
      const pNum = group.pages[i];
      const extraRot = rotationsByPage?.get(pNum) ?? 0;
      if (extraRot % 360 !== 0) {
        copied.setRotation(degrees((copied.getRotation().angle + extraRot) % 360));
      }
      part.addPage(copied);
    });

    const bytes = await part.save();
    zip.file(`${baseName}-${group.label}.pdf`, bytes);
    onProgress?.(
      Math.round(15 + ((g + 1) / groups.length) * 68),
      `Building part ${g + 1} of ${groups.length}…`
    );
  }

  onProgress?.(90, 'Creating ZIP archive…');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  onProgress?.(100, 'Done!');
  return { blob, ext: 'zip' };
}

/**
 * Strips near-white paper background from an uploaded signature or stamp photo, returning transparent PNG data URL.
 */
export async function removeWhiteBgFromImageDataUrl(
  imageSrc: string,
  sensitivity: number
): Promise<string> {
  const img = await loadImage(imageSrc);
  const scale = Math.min(1, 1400 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return imageSrc;

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  removeWhiteBackgroundFromPixels(imgData.data, sensitivity);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image.'));
    img.src = src;
  });
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Renders a text signature or date stamp into a crisp transparent PNG data URL.
 */
export function renderTextStampDataUrl(
  text: string,
  options: {
    fontFamily: string;
    colorHex: string;
    fontSizePx?: number;
    bold?: boolean;
    bordered?: boolean;
  }
): { dataUrl: string; aspect: number } {
  const label = text.trim() || 'Signature';
  const fontSize = options.fontSizePx ?? 96;
  const fontWeight = options.bold ? '700' : '400';
  const font = `${fontWeight} ${fontSize}px ${options.fontFamily}`;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return { dataUrl: '', aspect: 3 };
  mCtx.font = font;
  const metrics = mCtx.measureText(label);
  const padX = options.bordered ? 38 : 30;
  const padY = options.bordered ? 24 : 28;
  const w = Math.max(80, Math.ceil(metrics.width + padX * 2));
  const h = Math.max(60, Math.ceil(fontSize * 1.45 + padY * 2));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', aspect: w / h };

  ctx.clearRect(0, 0, w, h);
  if (options.bordered) {
    ctx.strokeStyle = options.colorHex;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(8, 8, w - 16, h - 16, 14);
    ctx.stroke();
  }

  ctx.font = font;
  ctx.fillStyle = options.colorHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2 + 2);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    aspect: w / h,
  };
}

/**
 * Applies interactive signature/stamp/date overlays onto a PDF (Current Page Only or All Pages).
 */
export async function applyOverlaysToPdf(
  pdfBytes: Uint8Array,
  overlays: ReadonlyArray<SignOverlaySpec>,
  scope: 'current' | 'all',
  activePageIndex0: number
): Promise<Blob> {
  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();

  // Embed each unique overlay image once
  const embedded = new Map<string, Awaited<ReturnType<typeof pdfDoc.embedPng>>>();
  for (const ov of overlays) {
    if (!embedded.has(ov.id)) {
      const imgBytes = dataUrlToBytes(ov.dataUrl);
      const isPng = ov.dataUrl.startsWith('data:image/png');
      const img = isPng ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
      embedded.set(ov.id, img);
    }
  }

  const targetIndices =
    scope === 'all'
      ? pages.map((_, i) => i)
      : [Math.max(0, Math.min(pages.length - 1, activePageIndex0))];

  for (const pageIdx of targetIndices) {
    const page = pages[pageIdx];
    const { width: pageW, height: pageH } = page.getSize();

    for (const ov of overlays) {
      const img = embedded.get(ov.id);
      if (!img) continue;

      const drawW = ov.widthPct * pageW;
      const drawH = drawW / Math.max(0.15, ov.aspect);
      const cx = ov.xPct * pageW;
      const cy = pageH - ov.yPct * pageH;

      // Rotate around the overlay CENTER matching CSS transform-origin: center
      const rad = (-ov.rotationDeg * Math.PI) / 180;
      const dx = -drawW / 2;
      const dy = -drawH / 2;
      const x = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
      const y = cy + dx * Math.sin(rad) + dy * Math.cos(rad);

      page.drawImage(img, {
        x,
        y,
        width: drawW,
        height: drawH,
        rotate: degrees(-ov.rotationDeg),
        opacity: ov.opacity ?? 1,
      });
    }
  }

  const outBytes = await pdfDoc.save();
  return new Blob([toBlobPart(outBytes)], { type: 'application/pdf' });
}

/**
 * Composites overlays onto a JPG/PNG image and exports high-res PNG, JPG, or PDF.
 */
export async function applyOverlaysToImage(
  imageSrc: string,
  overlays: ReadonlyArray<SignOverlaySpec>,
  format: 'png' | 'jpg' | 'pdf'
): Promise<Blob> {
  const baseImg = await loadImage(imageSrc);
  const w = baseImg.naturalWidth || 1200;
  const h = baseImg.naturalHeight || 1600;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  if (format === 'jpg' || format === 'pdf') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(baseImg, 0, 0, w, h);

  for (const ov of overlays) {
    const ovImg = await loadImage(ov.dataUrl);
    const drawW = ov.widthPct * w;
    const drawH = drawW / Math.max(0.15, ov.aspect);
    const cx = ov.xPct * w;
    const cy = ov.yPct * h;

    ctx.save();
    ctx.globalAlpha = ov.opacity ?? 1;
    ctx.translate(cx, cy);
    ctx.rotate((ov.rotationDeg * Math.PI) / 180);
    ctx.drawImage(ovImg, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  if (format === 'pdf') {
    const jpgData = canvas.toDataURL('image/jpeg', 0.92);
    const pdfDoc = await PDFDocument.create();
    const imgEmbed = await pdfDoc.embedJpg(dataUrlToBytes(jpgData));
    const pageW = 595.28; // A4 pt width reference
    const pageH = (h / Math.max(w, 1)) * pageW;
    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(imgEmbed, { x: 0, y: 0, width: pageW, height: pageH });
    const bytes = await pdfDoc.save();
    return new Blob([toBlobPart(bytes)], { type: 'application/pdf' });
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not export signed image.'))),
      format === 'png' ? 'image/png' : 'image/jpeg',
      0.93
    );
  });
}

/**
 * Applies text watermark (single center or tiled diagonal grid) and/or page numbers directly via pdf-lib.
 */
export async function applyWatermarkAndPageNumbers(
  pdfBytes: Uint8Array,
  watermark: WatermarkConfig,
  pageNumbers: PageNumbersConfig,
  onProgress?: (pct: number, label: string) => void
): Promise<Blob> {
  onProgress?.(10, 'Loading PDF…');
  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const pages = pdfDoc.getPages();
  const total = pages.length;

  const wmText = watermark.text.trim();
  const wmColor = hexToRgb01(watermark.colorHex);
  const wmOpacity = Math.min(1, Math.max(0.1, watermark.opacityPct / 100));
  const pnColor = hexToRgb01(pageNumbers.colorHex);

  for (let i = 0; i < total; i += 1) {
    const page = pages[i];
    const { width: pageW, height: pageH } = page.getSize();

    // 1. Watermark
    if (watermark.enabled && wmText) {
      const textWidth = fontBold.widthOfTextAtSize(wmText, watermark.fontSize);
      const textHeight = watermark.fontSize * 0.72;
      const rad = (watermark.rotationDeg * Math.PI) / 180;

      const drawCenteredAt = (cx: number, cy: number) => {
        const dx = -textWidth / 2;
        const dy = -textHeight / 2;
        const x = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
        const y = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
        page.drawText(wmText, {
          x,
          y,
          size: watermark.fontSize,
          font: fontBold,
          color: rgb(wmColor.r, wmColor.g, wmColor.b),
          opacity: wmOpacity,
          rotate: degrees(watermark.rotationDeg),
        });
      };

      if (watermark.layout === 'tiled') {
        const centers = computeWatermarkTileCenters(pageW, pageH, textWidth, watermark.fontSize);
        for (const c of centers) {
          drawCenteredAt(c.x, c.y);
        }
      } else {
        drawCenteredAt(pageW / 2, pageH / 2);
      }
    }

    // 2. Page Numbers
    if (pageNumbers.enabled && !shouldSkipPageNumber(i, pageNumbers.skipCoverPage)) {
      const displayNum = pageNumbers.skipCoverPage ? i : i + 1;
      const displayTotal = pageNumbers.skipCoverPage ? Math.max(1, total - 1) : total;
      const label = formatPageNumberText(pageNumbers.format, displayNum, displayTotal);
      const textWidth = fontRegular.widthOfTextAtSize(label, pageNumbers.fontSize);
      const coords = computePageNumberCoords(
        pageNumbers.position,
        pageW,
        pageH,
        pageNumbers.marginPts,
        textWidth,
        pageNumbers.fontSize
      );
      page.drawText(label, {
        x: coords.x,
        y: coords.y,
        size: pageNumbers.fontSize,
        font: fontRegular,
        color: rgb(pnColor.r, pnColor.g, pnColor.b),
      });
    }

    onProgress?.(Math.round(15 + ((i + 1) / total) * 75), `Processing page ${i + 1} of ${total}…`);
  }

  onProgress?.(94, 'Saving PDF…');
  const outBytes = await pdfDoc.save();
  onProgress?.(100, 'Done!');
  return new Blob([toBlobPart(outBytes)], { type: 'application/pdf' });
}
