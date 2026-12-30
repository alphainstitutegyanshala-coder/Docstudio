import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface RenderedPdfPage {
  pageNumber: number;
  dataUrl: string;
  widthPts: number;
  heightPts: number;
  widthPx: number;
  heightPx: number;
}

const loadingTaskMap = new WeakMap<pdfjsLib.PDFDocumentProxy, pdfjsLib.PDFDocumentLoadingTask>();

/**
 * Loads a PDF safely from a copied ArrayBuffer/Uint8Array so pdf.js worker transfer
 * never detaches the caller's original source bytes used later by pdf-lib.
 */
export async function openPdfDocumentProxy(sourceBytes: Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  const safeCopy = sourceBytes.slice();
  const loadingTask = pdfjsLib.getDocument({ data: safeCopy });
  const doc = await loadingTask.promise;
  loadingTaskMap.set(doc, loadingTask);
  return doc;
}

export async function destroyPdfDocumentProxy(doc: pdfjsLib.PDFDocumentProxy): Promise<void> {
  const task = loadingTaskMap.get(doc);
  if (task) {
    loadingTaskMap.delete(doc);
    await task.destroy();
  }
}

export async function renderPdfPageToDataUrl(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  maxEdge = 280,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  quality = 0.84
): Promise<RenderedPdfPage> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2.2, maxEdge / Math.max(baseViewport.width, baseViewport.height, 1));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas unavailable to render PDF preview.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  const dataUrl =
    mimeType === 'image/png'
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', quality);

  page.cleanup();

  return {
    pageNumber,
    dataUrl,
    widthPts: baseViewport.width,
    heightPts: baseViewport.height,
    widthPx: canvas.width,
    heightPx: canvas.height,
  };
}

export async function getPdfPageCount(sourceBytes: Uint8Array): Promise<number> {
  const doc = await openPdfDocumentProxy(sourceBytes);
  try {
    return doc.numPages;
  } finally {
    await destroyPdfDocumentProxy(doc);
  }
}

export async function renderAllPdfThumbnails(
  sourceBytes: Uint8Array,
  maxEdge = 260,
  onProgress?: (done: number, total: number) => void
): Promise<RenderedPdfPage[]> {
  const doc = await openPdfDocumentProxy(sourceBytes);
  try {
    const total = doc.numPages;
    const out: RenderedPdfPage[] = [];
    for (let p = 1; p <= total; p += 1) {
      const rendered = await renderPdfPageToDataUrl(doc, p, maxEdge, 'image/jpeg', 0.8);
      out.push(rendered);
      onProgress?.(p, total);
    }
    return out;
  } finally {
    await destroyPdfDocumentProxy(doc);
  }
}
