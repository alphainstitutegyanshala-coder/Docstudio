import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  type CompressorMode,
  type OutputFileFormat,
  type RasterImageFormat,
} from './docMath';
import {
  canvasToBlob,
  renderImageCanvas,
  type LoadedImageItem,
} from './imageIo';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface ImageCompressionResult {
  blob: Blob;
  outputWidth: number;
  outputHeight: number;
  qualityUsed: number;
  scaleUsed: number;
  targetMet: boolean;
  note?: string;
}

export interface PdfCompressionResult {
  blob: Blob;
  pageCount: number;
  previewDataUrl: string;
  targetMet: boolean;
  qualityUsed: number;
  scaleUsed: number;
  note?: string;
}

export interface PdfMetadata {
  pageCount: number;
  firstPagePreviewUrl: string;
  widthPt: number;
  heightPt: number;
}

/**
 * Reads page count and renders a crisp preview of page 1 for an uploaded PDF.
 */
export async function inspectPdfFile(file: File): Promise<PdfMetadata> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  const doc = await loadingTask.promise;

  try {
    const firstPage = await doc.getPage(1);
    const baseViewport = firstPage.getViewport({ scale: 1 });
    const previewScale = Math.min(2, 900 / Math.max(baseViewport.width, baseViewport.height));
    const viewport = firstPage.getViewport({ scale: previewScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas rendering is unavailable.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await firstPage.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    return {
      pageCount: doc.numPages,
      firstPagePreviewUrl: canvas.toDataURL('image/png'),
      widthPt: baseViewport.width,
      heightPt: baseViewport.height,
    };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Wraps a compressed raster Blob inside a single-page PDF keeping aspect ratio crisp.
 */
async function wrapImageBlobInPdf(
  imageBlob: Blob,
  imageWidth: number,
  imageHeight: number,
  rasterFormat: RasterImageFormat
): Promise<Blob> {
  const orientation = imageWidth > imageHeight ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = orientation === 'portrait' ? 210 : 297;
  const pageH = orientation === 'portrait' ? 297 : 210;
  const scale = Math.min(pageW / Math.max(1, imageWidth), pageH / Math.max(1, imageHeight));
  const w = imageWidth * scale;
  const h = imageHeight * scale;
  const x = (pageW - w) / 2;
  const y = (pageH - h) / 2;

  // Always encode PNG/WEBP blobs to high-quality JPEG so jsPDF stays crisp and compact
  if (rasterFormat === 'webp' || rasterFormat === 'png') {
    const tempUrl = URL.createObjectURL(imageBlob);
    try {
      const c = await renderImageCanvas(tempUrl, 'jpeg', 1);
      const dataUrl = c.toDataURL('image/jpeg', 0.93);
      pdf.addImage(dataUrl, 'JPEG', x, y, w, h, undefined, 'FAST');
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  } else {
    const bytes = new Uint8Array(await imageBlob.arrayBuffer());
    pdf.addImage(bytes, 'JPEG', x, y, w, h, undefined, 'FAST');
  }

  return pdf.output('blob');
}

/**
 * Compresses an image by Quality Slider (10%–100%) or Target Size (KB) binary search,
 * keeping resolution as high and sharp as possible.
 */
export async function compressImageFile(
  item: LoadedImageItem,
  options: {
    mode: CompressorMode;
    outputFormat: OutputFileFormat;
    qualityPercent: number;
    targetKb: number;
  }
): Promise<ImageCompressionResult> {
  const { mode, outputFormat, qualityPercent, targetKb } = options;
  const effectiveRaster: RasterImageFormat =
    outputFormat === 'pdf' ? 'jpeg' : outputFormat;
  const targetBytes = Math.max(10 * 1024, Math.round(targetKb * 1024));

  if (mode === 'quality') {
    const q = Math.min(1, Math.max(0.1, qualityPercent / 100));
    const canvas = await renderImageCanvas(item.previewUrl, effectiveRaster, 1);
    const rasterBlob = await canvasToBlob(canvas, effectiveRaster, q);
    const finalBlob =
      outputFormat === 'pdf'
        ? await wrapImageBlobInPdf(rasterBlob, canvas.width, canvas.height, effectiveRaster)
        : rasterBlob;

    return {
      blob: finalBlob,
      outputWidth: canvas.width,
      outputHeight: canvas.height,
      qualityUsed: Math.round(q * 100),
      scaleUsed: 1,
      targetMet: true,
      note:
        outputFormat === 'png' && qualityPercent < 100
          ? 'PNG is lossless. Switch download format to JPG or WEBP for stronger compression.'
          : undefined,
    };
  }

  // Target Size (KB) Mode
  // Reserve a tiny overhead when wrapping inside a PDF container
  const rasterBudget = outputFormat === 'pdf' ? Math.max(6 * 1024, targetBytes - 4096) : targetBytes;

  if (effectiveRaster === 'png') {
    // PNG ignores quality; try full resolution first, then gently reduce dimensions if larger
    const scaleSteps = [1, 0.85, 0.72, 0.6, 0.5, 0.4, 0.32, 0.25];
    let bestBlob: Blob | null = null;
    let bestW = item.width;
    let bestH = item.height;
    let bestScale = 1;

    for (const s of scaleSteps) {
      const canvas = await renderImageCanvas(item.previewUrl, 'png', s);
      const blob = await canvasToBlob(canvas, 'png');
      bestBlob = blob;
      bestW = canvas.width;
      bestH = canvas.height;
      bestScale = s;
      if (blob.size <= rasterBudget) {
        return {
          blob,
          outputWidth: bestW,
          outputHeight: bestH,
          qualityUsed: 100,
          scaleUsed: s,
          targetMet: true,
          note:
            s < 1
              ? `PNG is lossless, so resolution was scaled to ${bestW} × ${bestH} px to meet ${targetKb} KB.`
              : undefined,
        };
      }
    }

    return {
      blob: bestBlob!,
      outputWidth: bestW,
      outputHeight: bestH,
      qualityUsed: 100,
      scaleUsed: bestScale,
      targetMet: false,
      note: `Smallest lossless PNG reached ${Math.ceil(bestBlob!.size / 1024)} KB. Switch to JPG or WEBP to hit ${targetKb} KB at higher resolution.`,
    };
  }

  // For JPG / WEBP: binary search quality at FULL resolution first!
  const scaleSteps = [1, 0.88, 0.76, 0.64, 0.52, 0.42, 0.34, 0.26];
  let fallbackBlob: Blob | null = null;
  let fallbackW = item.width;
  let fallbackH = item.height;
  let fallbackQuality = 0.1;
  let fallbackScale = 1;

  for (const scale of scaleSteps) {
    const canvas = await renderImageCanvas(item.previewUrl, effectiveRaster, scale);

    // Quick check at lowest quality (0.10): if still over budget, try next scale down
    const minBlob = await canvasToBlob(canvas, effectiveRaster, 0.1);
    fallbackBlob = minBlob;
    fallbackW = canvas.width;
    fallbackH = canvas.height;
    fallbackQuality = 0.1;
    fallbackScale = scale;

    if (minBlob.size > rasterBudget && scale > scaleSteps[scaleSteps.length - 1]) {
      continue;
    }

    if (minBlob.size <= rasterBudget) {
      // Binary search between 0.10 and 0.96 to maximize visual clarity while staying <= budget
      let low = 0.1;
      let high = 0.96;
      let bestBlob = minBlob;
      let bestQ = 0.1;

      for (let iter = 0; iter < 6; iter += 1) {
        const mid = (low + high) / 2;
        const candidate = await canvasToBlob(canvas, effectiveRaster, mid);
        if (candidate.size <= rasterBudget) {
          bestBlob = candidate;
          bestQ = mid;
          low = mid;
        } else {
          high = mid;
        }
      }

      const finalBlob =
        outputFormat === 'pdf'
          ? await wrapImageBlobInPdf(bestBlob, canvas.width, canvas.height, effectiveRaster)
          : bestBlob;

      return {
        blob: finalBlob,
        outputWidth: canvas.width,
        outputHeight: canvas.height,
        qualityUsed: Math.round(bestQ * 100),
        scaleUsed: scale,
        targetMet: finalBlob.size <= targetBytes,
        note:
          scale < 1
            ? `Resolution adjusted to ${canvas.width} × ${canvas.height} px to hit ${targetKb} KB.`
            : undefined,
      };
    }
  }

  const finalFallback =
    outputFormat === 'pdf'
      ? await wrapImageBlobInPdf(fallbackBlob!, fallbackW, fallbackH, effectiveRaster)
      : fallbackBlob!;

  return {
    blob: finalFallback,
    outputWidth: fallbackW,
    outputHeight: fallbackH,
    qualityUsed: Math.round(fallbackQuality * 100),
    scaleUsed: fallbackScale,
    targetMet: finalFallback.size <= targetBytes,
    note:
      finalFallback.size > targetBytes
        ? `Target of ${targetKb} KB is very aggressive for this image; showing smallest sharp output.`
        : undefined,
  };
}

/**
 * Compresses a PDF client-side by rasterizing pages with pdf.js and rebuilding a crisp PDF.
 * Preserves exact original page aspect ratio and point dimensions.
 */
export async function compressPdfFile(
  file: File,
  options: {
    mode: CompressorMode;
    qualityPercent: number;
    targetKb: number;
  }
): Promise<PdfCompressionResult> {
  const { mode, qualityPercent, targetKb } = options;
  const rawData = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data: rawData });
  const doc = await loadingTask.promise;

  try {
    const pageCount = doc.numPages;

    const buildWithParams = async (
      renderScale: number,
      jpegQuality: number
    ): Promise<{ blob: Blob; previewDataUrl: string }> => {
      let pdf: jsPDF | null = null;
      let previewDataUrl = '';

      for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
        const page = await doc.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        const widthMm = (baseViewport.width * 25.4) / 72;
        const heightMm = (baseViewport.height * 25.4) / 72;
        const orientation = widthMm > heightMm ? 'landscape' : 'portrait';

        const viewport = page.getViewport({ scale: renderScale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas rendering is unavailable.');
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        }).promise;

        const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
        if (pageNum === 1) {
          previewDataUrl = dataUrl;
        }

        if (!pdf) {
          pdf = new jsPDF({
            orientation,
            unit: 'mm',
            format: [widthMm, heightMm],
            compress: true,
          });
        } else {
          pdf.addPage([widthMm, heightMm], orientation);
        }

        pdf.addImage(dataUrl, 'JPEG', 0, 0, widthMm, heightMm, undefined, 'FAST');
      }

      return {
        blob: pdf!.output('blob'),
        previewDataUrl,
      };
    };

    if (mode === 'quality') {
      const q = Math.min(1, Math.max(0.1, qualityPercent / 100));
      // Keep crisp resolution at high quality; ease DPI gracefully below 60%
      const renderScale = qualityPercent >= 80 ? 2.0 : qualityPercent >= 50 ? 1.55 : 1.25;
      const result = await buildWithParams(renderScale, q);
      return {
        ...result,
        pageCount,
        targetMet: true,
        qualityUsed: Math.round(q * 100),
        scaleUsed: renderScale,
      };
    }

    // Target Size (KB) Mode for PDFs: step down quality & DPI until under budget
    const targetBytes = Math.max(10 * 1024, Math.round(targetKb * 1024));
    const attempts: ReadonlyArray<{ scale: number; quality: number }> = [
      { scale: 1.8, quality: 0.85 },
      { scale: 1.6, quality: 0.72 },
      { scale: 1.4, quality: 0.6 },
      { scale: 1.25, quality: 0.48 },
      { scale: 1.1, quality: 0.36 },
      { scale: 0.95, quality: 0.25 },
      { scale: 0.8, quality: 0.16 },
    ];

    let bestResult: { blob: Blob; previewDataUrl: string } | null = null;
    let used = attempts[attempts.length - 1];

    for (const attempt of attempts) {
      const built = await buildWithParams(attempt.scale, attempt.quality);
      bestResult = built;
      used = attempt;
      if (built.blob.size <= targetBytes) {
        return {
          ...built,
          pageCount,
          targetMet: true,
          qualityUsed: Math.round(attempt.quality * 100),
          scaleUsed: attempt.scale,
        };
      }
    }

    return {
      ...bestResult!,
      pageCount,
      targetMet: bestResult!.blob.size <= targetBytes,
      qualityUsed: Math.round(used.quality * 100),
      scaleUsed: used.scale,
      note: `Smallest compressed PDF reached ${Math.ceil(bestResult!.blob.size / 1024)} KB for ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`,
    };
  } finally {
    await loadingTask.destroy();
  }
}
