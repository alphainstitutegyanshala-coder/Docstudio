import {
  Calendar,
  Check,
  Download,
  FilePlus2,
  ImagePlus,
  Loader2,
  PenTool,
  RotateCw,
  Stamp,
  Trash2,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { formatFileSize, sanitizeFileName } from '../../utils/docMath';
import { readImageFile, triggerBlobDownload } from '../../utils/imageIo';
import { destroyPdfDocumentProxy, openPdfDocumentProxy, renderPdfPageToDataUrl } from '../../utils/pdfRender';
import {
  applyOverlaysToImage,
  applyOverlaysToPdf,
  removeWhiteBgFromImageDataUrl,
  renderTextStampDataUrl,
  type SignOverlaySpec,
} from '../../utils/pdfSuiteEngine';

type SignTab = 'draw' | 'upload' | 'text';
type DocKind = 'pdf' | 'image';
type ApplyScope = 'current' | 'all';
type ExportFmt = 'pdf' | 'png' | 'jpg';

interface PageThumb {
  pageNumber: number;
  thumbUrl: string;
}

interface StrokePoint {
  x: number;
  y: number;
  w: number;
}

interface DrawnStroke {
  color: string;
  points: StrokePoint[];
}

const INK_COLORS = [
  { id: 'black', label: 'Classic Black', hex: '#0f172a' },
  { id: 'blue', label: 'Royal Blue', hex: '#1d4ed8' },
  { id: 'red', label: 'Crimson Red', hex: '#dc2626' },
] as const;

const CURSIVE_FONTS = [
  { id: 'dancing', label: 'Elegant', css: '"Dancing Script", cursive' },
  { id: 'vibes', label: 'Classic', css: '"Great Vibes", cursive' },
  { id: 'pacifico', label: 'Bold Brush', css: '"Pacifico", cursive' },
  { id: 'kalam', label: 'Handwritten', css: '"Kalam", cursive' },
] as const;

let ovSeq = 1;
function makeOverlayId(): string {
  ovSeq += 1;
  return `ov-${Date.now()}-${ovSeq}`;
}

export function EsignStudioTool() {
  // Document state
  const [docKind, setDocKind] = useState<DocKind | null>(null);
  const [docName, setDocName] = useState('signed-document');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [imageOrigUrl, setImageOrigUrl] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [activePageNum, setActivePageNum] = useState(1);
  const [pageThumbs, setPageThumbs] = useState<PageThumb[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewAspect, setPreviewAspect] = useState(0.707);

  // Signature creation tabs
  const [signTab, setSignTab] = useState<SignTab>('draw');
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[1].hex);
  const [strokeWidth, setStrokeWidth] = useState(3.6);

  // Draw pad state
  const padRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<DrawnStroke[]>([]);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);

  // Upload photo / stamp state
  const [uploadedRawUrl, setUploadedRawUrl] = useState<string | null>(null);
  const [uploadedProcessedUrl, setUploadedProcessedUrl] = useState<string | null>(null);
  const [autoRemoveWhiteBg, setAutoRemoveWhiteBg] = useState(true);
  const [bgSensitivity, setBgSensitivity] = useState(52);
  const [isProcessingStamp, setIsProcessingStamp] = useState(false);

  // Text signature & initials
  const [typedName, setTypedName] = useState('');
  const [cursiveFontId, setCursiveFontId] = useState<string>(CURSIVE_FONTS[0].id);
  const [initialsText, setInitialsText] = useState('');

  // Placed overlays on document
  const [overlays, setOverlays] = useState<SignOverlaySpec[]>([]);
  const [selectedOvId, setSelectedOvId] = useState<string | null>(null);
  const [applyScope, setApplyScope] = useState<ApplyScope>('current');
  const [exportFmt, setExportFmt] = useState<ExportFmt>('pdf');

  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    id: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
    origWidthPct: number;
  } | null>(null);

  const docInputRef = useRef<HTMLInputElement | null>(null);
  const stampInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Re-render draw pad whenever strokes change
  const redrawPad = useCallback(() => {
    const canvas = padRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const s of strokesRef.current) {
      if (s.points.length === 1) {
        const pt = s.points[0];
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.w / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.strokeStyle = s.color;
      for (let i = 1; i < s.points.length; i += 1) {
        const prev = s.points[i - 1];
        const curr = s.points[i];
        ctx.lineWidth = curr.w;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();
      }
    }
  }, []);

  // Load uploaded PDF page preview
  const loadPdfPreviewPage = useCallback(async (bytes: Uint8Array, pageNum: number) => {
    const doc = await openPdfDocumentProxy(bytes);
    try {
      const rendered = await renderPdfPageToDataUrl(doc, pageNum, 1280, 'image/jpeg', 0.88);
      setPreviewUrl(rendered.dataUrl);
      setPreviewAspect(rendered.widthPts / Math.max(rendered.heightPts, 1));
    } finally {
      await destroyPdfDocumentProxy(doc);
    }
  }, []);

  const handleLoadDocument = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setIsLoadingDoc(true);
    setOverlays([]);
    setSelectedOvId(null);

    try {
      const base = file.name.replace(/\.[^./\\]+$/, '') || 'document';
      setDocName(`${base}-signed`);

      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        setPdfBytes(bytes);
        setImageOrigUrl(null);
        setDocKind('pdf');
        setActivePageNum(1);
        setExportFmt('pdf');

        const doc = await openPdfDocumentProxy(bytes);
        try {
          setPageCount(doc.numPages);
          const first = await renderPdfPageToDataUrl(doc, 1, 1280, 'image/jpeg', 0.88);
          setPreviewUrl(first.dataUrl);
          setPreviewAspect(first.widthPts / Math.max(first.heightPts, 1));

          const maxThumbs = Math.min(doc.numPages, 24);
          const thumbs: PageThumb[] = [];
          for (let p = 1; p <= maxThumbs; p += 1) {
            const t = await renderPdfPageToDataUrl(doc, p, 160, 'image/jpeg', 0.72);
            thumbs.push({ pageNumber: p, thumbUrl: t.dataUrl });
          }
          setPageThumbs(thumbs);
        } finally {
          await destroyPdfDocumentProxy(doc);
        }
        showToast('PDF loaded — create & drag your signature onto it');
      } else if (file.type.startsWith('image/')) {
        const loaded = await readImageFile(file);
        setPdfBytes(null);
        setImageOrigUrl(loaded.previewUrl);
        setPreviewUrl(loaded.previewUrl);
        setPreviewAspect(loaded.width / Math.max(loaded.height, 1));
        setDocKind('image');
        setPageCount(1);
        setActivePageNum(1);
        setPageThumbs([]);
        setExportFmt('png');
        showToast('Image loaded — create & drag your signature onto it');
      } else {
        setErrorMsg('Please upload a PDF, JPG, or PNG file.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load document.');
    } finally {
      setIsLoadingDoc(false);
    }
  };

  const handleSelectPdfPage = async (pageNum: number) => {
    if (!pdfBytes || pageNum === activePageNum) return;
    setActivePageNum(pageNum);
    setIsLoadingDoc(true);
    try {
      await loadPdfPreviewPage(pdfBytes, pageNum);
    } catch {
      setErrorMsg('Could not render selected page.');
    } finally {
      setIsLoadingDoc(false);
    }
  };

  // Reprocess uploaded stamp/signature whenever white-BG toggle or sensitivity changes
  useEffect(() => {
    if (!uploadedRawUrl) {
      setUploadedProcessedUrl(null);
      return;
    }
    if (!autoRemoveWhiteBg) {
      setUploadedProcessedUrl(uploadedRawUrl);
      return;
    }
    let cancelled = false;
    setIsProcessingStamp(true);
    removeWhiteBgFromImageDataUrl(uploadedRawUrl, bgSensitivity)
      .then((res) => {
        if (!cancelled) setUploadedProcessedUrl(res);
      })
      .catch(() => {
        if (!cancelled) setUploadedProcessedUrl(uploadedRawUrl);
      })
      .finally(() => {
        if (!cancelled) setIsProcessingStamp(false);
      });
    return () => {
      cancelled = true;
    };
  }, [autoRemoveWhiteBg, bgSensitivity, uploadedRawUrl]);

  const handleUploadStampPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const loaded = await readImageFile(file);
      setUploadedRawUrl(loaded.previewUrl);
      showToast('Signature photo loaded');
    } catch {
      setErrorMsg('Could not read signature image.');
    }
  };

  // Draw Pad pointer handlers (smooth velocity-tapered ink!)
  const getPadPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(rect.width, 1)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(rect.height, 1)) * canvas.height,
    };
  };

  const handlePadDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = getPadPoint(e);
    drawingRef.current = true;
    lastPtRef.current = { x: p.x, y: p.y, t: performance.now() };
    strokesRef.current.push({
      color: inkColor,
      points: [{ x: p.x, y: p.y, w: strokeWidth * 1.4 }],
    });
    redrawPad();
    setStrokeCount(strokesRef.current.length);
  };

  const handlePadMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const p = getPadPoint(e);
    const now = performance.now();
    const last = lastPtRef.current;
    let w = strokeWidth * 1.4;
    if (last) {
      const dist = Math.hypot(p.x - last.x, p.y - last.y);
      const speed = dist / Math.max(1, now - last.t);
      // Natural pressure-like tapering: faster strokes get slightly thinner
      const taper = Math.max(0.62, Math.min(1.22, 1.15 - speed * 0.28));
      w = strokeWidth * 1.45 * taper;
    }
    lastPtRef.current = { x: p.x, y: p.y, t: now };
    const current = strokesRef.current[strokesRef.current.length - 1];
    if (current) {
      current.points.push({ x: p.x, y: p.y, w });
      redrawPad();
    }
  };

  const handlePadUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handlePadUndo = () => {
    strokesRef.current.pop();
    redrawPad();
    setStrokeCount(strokesRef.current.length);
  };

  const handlePadClear = () => {
    strokesRef.current = [];
    redrawPad();
    setStrokeCount(0);
  };

  const placeOverlay = (dataUrl: string, aspect: number, widthPct = 0.34) => {
    const id = makeOverlayId();
    // Stagger new placements slightly so they never completely hide previous stamps
    const offset = (overlays.length % 4) * 0.05;
    const item: SignOverlaySpec = {
      id,
      dataUrl,
      xPct: Math.min(0.82, 0.5 + offset),
      yPct: Math.min(0.84, 0.68 - offset),
      widthPct,
      aspect: Math.max(0.25, aspect),
      rotationDeg: 0,
      opacity: 1,
    };
    setOverlays((prev) => [...prev, item]);
    setSelectedOvId(id);
    showToast('Placed — drag to position or resize');
  };

  const handlePlaceDrawnSignature = () => {
    const canvas = padRef.current;
    if (!canvas || strokesRef.current.length === 0) {
      setErrorMsg('Draw your signature first.');
      return;
    }
    // Tight-crop bounding box around ink strokes for razor-sharp placement
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas;
    const img = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (img[(y * width + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) return;
    const pad = 12;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + pad * 2);

    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    out.getContext('2d')?.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    placeOverlay(out.toDataURL('image/png'), sw / sh, 0.34);
  };

  const handlePlaceUploadedStamp = () => {
    if (!uploadedProcessedUrl) return;
    const img = new Image();
    img.onload = () => {
      placeOverlay(
        uploadedProcessedUrl,
        (img.naturalWidth || 2) / Math.max(1, img.naturalHeight || 1),
        0.28
      );
    };
    img.src = uploadedProcessedUrl;
  };

  const handlePlaceTextSignature = () => {
    const clean = typedName.trim();
    if (!clean) {
      setErrorMsg('Type your name for the text signature.');
      return;
    }
    const font = CURSIVE_FONTS.find((f) => f.id === cursiveFontId) ?? CURSIVE_FONTS[0];
    const { dataUrl, aspect } = renderTextStampDataUrl(clean, {
      fontFamily: font.css,
      colorHex: inkColor,
      fontSizePx: 104,
    });
    if (dataUrl) placeOverlay(dataUrl, aspect, 0.38);
  };

  const handleAddDateStamp = () => {
    const today = new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const { dataUrl, aspect } = renderTextStampDataUrl(today, {
      fontFamily: '"JetBrains Mono", monospace',
      colorHex: inkColor,
      fontSizePx: 48,
      bold: true,
      bordered: true,
    });
    if (dataUrl) placeOverlay(dataUrl, aspect, 0.24);
  };

  const handleAddInitials = () => {
    const val = (initialsText.trim() || typedName.trim().split(/\s+/).map((w) => w[0]).join('').toUpperCase()).slice(0, 6);
    if (!val) {
      setErrorMsg('Type initials (e.g., KG) first.');
      return;
    }
    const font = CURSIVE_FONTS.find((f) => f.id === cursiveFontId) ?? CURSIVE_FONTS[0];
    const { dataUrl, aspect } = renderTextStampDataUrl(val, {
      fontFamily: font.css,
      colorHex: inkColor,
      fontSizePx: 88,
      bold: true,
    });
    if (dataUrl) placeOverlay(dataUrl, aspect, 0.16);
  };

  // Smooth drag / resize overlay over document preview
  const handleOverlayPointerDown = (
    ov: SignOverlaySpec,
    mode: 'move' | 'resize',
    e: ReactPointerEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSelectedOvId(ov.id);
    dragStateRef.current = {
      id: ov.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: ov.xPct,
      origYPct: ov.yPct,
      origWidthPct: ov.widthPct,
    };
  };

  const handleOverlayPointerMove = (e: ReactPointerEvent) => {
    const ds = dragStateRef.current;
    const stage = stageRef.current;
    if (!ds || !stage) return;
    e.preventDefault();
    const rect = stage.getBoundingClientRect();
    const dxPct = (e.clientX - ds.startX) / Math.max(rect.width, 1);
    const dyPct = (e.clientY - ds.startY) / Math.max(rect.height, 1);

    setOverlays((prev) =>
      prev.map((ov) => {
        if (ov.id !== ds.id) return ov;
        if (ds.mode === 'move') {
          return {
            ...ov,
            xPct: Math.min(0.95, Math.max(0.05, ds.origXPct + dxPct)),
            yPct: Math.min(0.95, Math.max(0.05, ds.origYPct + dyPct)),
          };
        }
        return {
          ...ov,
          widthPct: Math.min(0.85, Math.max(0.08, ds.origWidthPct + dxPct * 1.4)),
        };
      })
    );
  };

  const handleOverlayPointerUp = () => {
    dragStateRef.current = null;
  };

  const selectedOv = overlays.find((o) => o.id === selectedOvId) ?? null;

  const handleExport = async () => {
    if (!docKind || overlays.length === 0 || isExporting) return;
    setErrorMsg(null);
    setIsExporting(true);

    try {
      let blob: Blob;
      if (docKind === 'pdf' && pdfBytes) {
        if (exportFmt === 'pdf') {
          blob = await applyOverlaysToPdf(pdfBytes, overlays, applyScope, activePageNum - 1);
        } else if (previewUrl) {
          blob = await applyOverlaysToImage(previewUrl, overlays, exportFmt);
        } else {
          throw new Error('Document preview unavailable.');
        }
      } else if (imageOrigUrl) {
        blob = await applyOverlaysToImage(imageOrigUrl, overlays, exportFmt);
      } else {
        throw new Error('Load a PDF or image first.');
      }

      const outName = sanitizeFileName(docName, 'signed-document', exportFmt);
      triggerBlobDownload(blob, outName);
      showToast(`Signed ${exportFmt.toUpperCase()} saved (${formatFileSize(blob.size)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <section
      aria-labelledby="esign-heading"
      className="mx-auto flex w-full max-w-5xl flex-col gap-5 sm:gap-6"
    >
      <input
        ref={docInputRef}
        type="file"
        accept="application/pdf,.pdf,image/png,image/jpeg,image/webp"
        onChange={(e) => void handleLoadDocument(e)}
        className="sr-only"
      />
      <input
        ref={stampInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleUploadStampPhoto(e)}
        className="sr-only"
      />

      {/* Heading */}
      <div className="flex items-start gap-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-500/40">
          <PenTool className="h-6 w-6" strokeWidth={2.2} aria-hidden="true" />
        </div>
        <div>
          <h1
            id="esign-heading"
            className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white"
          >
            E-Sign &amp; Stamp Studio
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
            Draw, upload &amp; clean stamps, or type cursive signatures. Drag, resize, rotate, and export signed PDF, PNG, or JPG locally.
          </p>
        </div>
      </div>

      {toastMsg ? (
        <div
          role="status"
          data-testid="esign-toast"
          className="fixed bottom-4 right-4 z-40 inline-flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          <Check className="h-4 w-4 shrink-0" />
          <span className="truncate">{toastMsg}</span>
        </div>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          data-testid="esign-error"
          className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Step 1: Load Document */}
      {!docKind ? (
        <button
          type="button"
          data-testid="esign-upload-doc"
          onClick={() => docInputRef.current?.click()}
          className="studio-card flex w-full flex-col items-center justify-center rounded-3xl border-2 border-dashed border-emerald-400/75 px-5 py-12 text-center hover:border-emerald-500 cursor-pointer"
        >
          <div className="mb-3 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/35">
            <FilePlus2 className="h-6 w-6" />
          </div>
          <p className="text-base font-bold text-slate-900 dark:text-white">
            Upload a PDF, JPG, or PNG to sign
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-300">
            Nothing leaves your device. Sign single photos or multi-page PDF agreements with transparent stamps, dates, and initials.
          </p>
          <span className="studio-emerald-teal-btn mt-5 inline-flex h-11 items-center gap-2 rounded-2xl px-6 text-sm font-bold text-white">
            <Upload className="h-4 w-4" />
            Choose Document
          </span>
        </button>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Interactive Document Stage */}
          <div className="studio-card rounded-3xl p-4 sm:p-5 space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Document Preview {pageCount > 1 ? `(Page ${activePageNum}/${pageCount})` : ''}
              </div>
              <button
                type="button"
                onClick={() => docInputRef.current?.click()}
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100 cursor-pointer"
              >
                Replace File
              </button>
            </div>

            <div className="checkerboard relative flex min-h-[340px] items-center justify-center overflow-hidden rounded-2xl border border-slate-200 p-3 dark:border-white/15">
              {previewUrl ? (
                <div
                  ref={stageRef}
                  data-testid="esign-doc-stage"
                  onClick={() => setSelectedOvId(null)}
                  style={{ aspectRatio: String(previewAspect) }}
                  className="relative max-h-[540px] w-full max-w-full overflow-hidden rounded-lg bg-white shadow-xl touch-none"
                >
                  <img
                    src={previewUrl}
                    alt="Document to sign"
                    draggable={false}
                    className="h-full w-full object-contain pointer-events-none select-none"
                  />

                  {/* Draggable, Resizable, Rotatable Overlays */}
                  {overlays.map((ov) => {
                    const selected = ov.id === selectedOvId;
                    return (
                      <div
                        key={ov.id}
                        data-testid={`esign-overlay-${ov.id}`}
                        onPointerDown={(e) => handleOverlayPointerDown(ov, 'move', e)}
                        onPointerMove={handleOverlayPointerMove}
                        onPointerUp={handleOverlayPointerUp}
                        onPointerCancel={handleOverlayPointerUp}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedOvId(ov.id);
                        }}
                        style={{
                          left: `${ov.xPct * 100}%`,
                          top: `${ov.yPct * 100}%`,
                          width: `${ov.widthPct * 100}%`,
                          aspectRatio: String(ov.aspect),
                          transform: `translate(-50%, -50%) rotate(${ov.rotationDeg}deg)`,
                        }}
                        className={`absolute touch-none cursor-grab active:cursor-grabbing ${
                          selected
                            ? 'z-20 ring-2 ring-emerald-500 ring-offset-1 rounded-sm'
                            : 'z-10 hover:ring-1 hover:ring-emerald-400/70'
                        }`}
                      >
                        <img
                          src={ov.dataUrl}
                          alt="Signature overlay"
                          draggable={false}
                          className="h-full w-full object-contain pointer-events-none select-none"
                        />
                        {selected ? (
                          <>
                            <button
                              type="button"
                              aria-label="Delete overlay"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOverlays((prev) => prev.filter((item) => item.id !== ov.id));
                                setSelectedOvId(null);
                              }}
                              className="absolute -right-3.5 -top-3.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow cursor-pointer"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                            <div
                              aria-label="Resize overlay"
                              onPointerDown={(e) => handleOverlayPointerDown(ov, 'resize', e)}
                              className="absolute -bottom-3 -right-3 h-4 w-4 rounded-full border-2 border-white bg-emerald-500 shadow cursor-nwse-resize"
                            />
                          </>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {isLoadingDoc ? (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/40 text-white">
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-300" />
                </div>
              ) : null}
            </div>

            {/* Selected Overlay Size & Rotation Sliders */}
            {selectedOv ? (
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/75 p-3 dark:border-emerald-400/30 dark:bg-emerald-950/35">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10.5px] font-bold text-emerald-900 dark:text-emerald-100">
                    <span>Size</span>
                    <span className="font-mono">{Math.round(selectedOv.widthPct * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={75}
                    value={Math.round(selectedOv.widthPct * 100)}
                    onChange={(e) =>
                      setOverlays((prev) =>
                        prev.map((o) =>
                          o.id === selectedOv.id ? { ...o, widthPct: Number(e.target.value) / 100 } : o
                        )
                      )
                    }
                    className="studio-slider w-full bg-emerald-200/80 dark:bg-white/15"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[10.5px] font-bold text-emerald-900 dark:text-emerald-100">
                    <span className="inline-flex items-center gap-1">
                      <RotateCw className="h-3 w-3" /> Rotate
                    </span>
                    <span className="font-mono">{selectedOv.rotationDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={selectedOv.rotationDeg}
                    onChange={(e) =>
                      setOverlays((prev) =>
                        prev.map((o) =>
                          o.id === selectedOv.id ? { ...o, rotationDeg: Number(e.target.value) } : o
                        )
                      )
                    }
                    className="studio-slider w-full bg-emerald-200/80 dark:bg-white/15"
                  />
                </label>
              </div>
            ) : null}

            {/* Multi-Page PDF Thumbnail Selector */}
            {pageThumbs.length > 1 ? (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {pageThumbs.map((t) => (
                  <button
                    key={t.pageNumber}
                    type="button"
                    onClick={() => void handleSelectPdfPage(t.pageNumber)}
                    className={`shrink-0 rounded-xl border p-1 cursor-pointer ${
                      activePageNum === t.pageNumber
                        ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-400/40 dark:bg-emerald-500/20'
                        : 'border-slate-200 bg-white dark:border-white/15 dark:bg-slate-900/60'
                    }`}
                  >
                    <img src={t.thumbUrl} alt={`Page ${t.pageNumber}`} className="h-14 w-11 rounded object-contain bg-white" />
                    <div className="mt-0.5 text-center font-mono text-[9.5px] font-bold">P{t.pageNumber}</div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Right: Create Signature (3 Modes) + Extras + Export */}
          <div className="studio-card rounded-3xl p-4 sm:p-5 space-y-4 lg:col-span-5">
            {/* 3 Tabs */}
            <div className="grid grid-cols-3 gap-1 rounded-2xl border border-slate-200 bg-slate-100/90 p-1 dark:border-white/15 dark:bg-slate-900/70">
              {(
                [
                  { id: 'draw', label: 'Draw', icon: PenTool },
                  { id: 'upload', label: 'Upload', icon: ImagePlus },
                  { id: 'text', label: 'Type', icon: Type },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`esign-tab-${id}`}
                  aria-pressed={signTab === id}
                  onClick={() => {
                    setSignTab(id);
                    setErrorMsg(null);
                  }}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    signTab === id
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Ink Color Picker */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Ink Color
              </span>
              <div className="flex items-center gap-2">
                {INK_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={c.label}
                    onClick={() => setInkColor(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    className={`h-7 w-7 rounded-full border-2 transition-transform cursor-pointer ${
                      inkColor === c.hex
                        ? 'scale-110 border-emerald-500 ring-2 ring-emerald-400/40'
                        : 'border-white dark:border-slate-700'
                    }`}
                  />
                ))}
              </div>
            </div>

            {signTab === 'draw' ? (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-2xl border-2 border-dashed border-emerald-300 bg-white dark:border-emerald-500/45">
                  <canvas
                    ref={padRef}
                    width={640}
                    height={240}
                    data-testid="esign-draw-pad"
                    onPointerDown={handlePadDown}
                    onPointerMove={handlePadMove}
                    onPointerUp={handlePadUp}
                    onPointerCancel={handlePadUp}
                    onPointerLeave={handlePadUp}
                    className="h-36 w-full touch-none cursor-crosshair block"
                  />
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    <span>Stroke Thickness</span>
                    <span className="font-mono">{strokeWidth.toFixed(1)}px</span>
                  </div>
                  <input
                    type="range"
                    min={1.5}
                    max={8}
                    step={0.3}
                    value={strokeWidth}
                    onChange={(e) => setStrokeWidth(Number(e.target.value))}
                    className="studio-slider w-full bg-slate-200 dark:bg-white/15"
                  />
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={strokeCount === 0}
                    onClick={handlePadUndo}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 disabled:opacity-40 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                  >
                    <Undo2 className="h-3.5 w-3.5" /> Undo
                  </button>
                  <button
                    type="button"
                    disabled={strokeCount === 0}
                    onClick={handlePadClear}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-600 disabled:opacity-40 dark:border-rose-500/35 dark:bg-rose-950/40 dark:text-rose-300 cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    data-testid="esign-place-drawn"
                    onClick={handlePlaceDrawnSignature}
                    className="studio-emerald-teal-btn ml-auto inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-white cursor-pointer"
                  >
                    <PenTool className="h-3.5 w-3.5" /> Place
                  </button>
                </div>
              </div>
            ) : null}

            {signTab === 'upload' ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => stampInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 py-3.5 text-xs font-bold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/25 dark:text-emerald-200 cursor-pointer"
                >
                  <Stamp className="h-4 w-4" />
                  {uploadedRawUrl ? 'Change Signature / Stamp Photo' : 'Upload Signature or Stamp Photo'}
                </button>

                {uploadedProcessedUrl ? (
                  <>
                    <div className="checkerboard relative flex h-28 items-center justify-center rounded-2xl border border-slate-200 p-2 dark:border-white/15">
                      <img src={uploadedProcessedUrl} alt="Stamp preview" className="max-h-full max-w-full object-contain" />
                      {isProcessingStamp ? (
                        <Loader2 className="absolute right-2 top-2 h-4 w-4 animate-spin text-emerald-600" />
                      ) : null}
                    </div>

                    <label className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                      <span>Auto Remove White Background</span>
                      <input
                        type="checkbox"
                        checked={autoRemoveWhiteBg}
                        onChange={(e) => setAutoRemoveWhiteBg(e.target.checked)}
                        className="h-4 w-4 accent-emerald-600"
                      />
                    </label>

                    {autoRemoveWhiteBg ? (
                      <label className="block space-y-1">
                        <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          <span>Sensitivity</span>
                          <span className="font-mono">{bgSensitivity}%</span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={95}
                          value={bgSensitivity}
                          onChange={(e) => setBgSensitivity(Number(e.target.value))}
                          className="studio-slider w-full bg-slate-200 dark:bg-white/15"
                        />
                      </label>
                    ) : null}

                    <button
                      type="button"
                      onClick={handlePlaceUploadedStamp}
                      className="studio-emerald-teal-btn inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold text-white cursor-pointer"
                    >
                      <Stamp className="h-3.5 w-3.5" /> Place Stamp on Document
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}

            {signTab === 'text' ? (
              <div className="space-y-3">
                <input
                  type="text"
                  value={typedName}
                  data-testid="esign-text-input"
                  onChange={(e) => setTypedName(e.target.value)}
                  placeholder="Type your full name…"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
                />

                <div className="grid grid-cols-2 gap-2">
                  {CURSIVE_FONTS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={cursiveFontId === f.id}
                      onClick={() => setCursiveFontId(f.id)}
                      className={`rounded-xl border px-2 py-2 text-center transition-all cursor-pointer ${
                        cursiveFontId === f.id
                          ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-400/50 dark:border-emerald-400 dark:bg-emerald-500/20'
                          : 'border-slate-200 bg-white dark:border-white/12 dark:bg-white/[0.05]'
                      }`}
                    >
                      <div
                        style={{ fontFamily: f.css, color: inkColor }}
                        className="truncate text-lg leading-tight bg-white/80 rounded px-1"
                      >
                        {typedName.trim() || 'Your Name'}
                      </div>
                      <div className="mt-1 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        {f.label}
                      </div>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="esign-place-text"
                  onClick={handlePlaceTextSignature}
                  className="studio-emerald-teal-btn inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold text-white cursor-pointer"
                >
                  <Type className="h-3.5 w-3.5" /> Place Text Signature
                </button>
              </div>
            ) : null}

            {/* Quick Date Stamp & Initials */}
            <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="esign-add-date"
                  onClick={handleAddDateStamp}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-500/15 dark:text-emerald-100 cursor-pointer"
                >
                  <Calendar className="h-3.5 w-3.5" /> + Date
                </button>
                <input
                  type="text"
                  value={initialsText}
                  maxLength={6}
                  onChange={(e) => setInitialsText(e.target.value)}
                  placeholder="Initials (KG)"
                  className="h-9 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddInitials}
                  className="inline-flex h-9 shrink-0 items-center rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                >
                  + Initials
                </button>
              </div>
            </div>

            {/* Scope (for multi-page PDFs) + Format + Export */}
            <div className="space-y-2.5 border-t border-slate-200/80 pt-3 dark:border-white/10">
              {docKind === 'pdf' && pageCount > 1 ? (
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 dark:border-white/15 dark:bg-slate-900/70">
                  <button
                    type="button"
                    aria-pressed={applyScope === 'current'}
                    onClick={() => setApplyScope('current')}
                    className={`h-8 rounded-lg text-[11px] font-bold cursor-pointer ${
                      applyScope === 'current'
                        ? 'bg-white text-emerald-800 shadow-sm dark:bg-emerald-500/35 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Current Page ({activePageNum})
                  </button>
                  <button
                    type="button"
                    aria-pressed={applyScope === 'all'}
                    onClick={() => setApplyScope('all')}
                    className={`h-8 rounded-lg text-[11px] font-bold cursor-pointer ${
                      applyScope === 'all'
                        ? 'bg-white text-emerald-800 shadow-sm dark:bg-emerald-500/35 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    All {pageCount} Pages
                  </button>
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-1.5">
                {(['pdf', 'png', 'jpg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    aria-pressed={exportFmt === fmt}
                    onClick={() => setExportFmt(fmt)}
                    className={`h-8 rounded-xl border text-xs font-bold uppercase cursor-pointer ${
                      exportFmt === fmt
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-100'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-300'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>

              <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3 dark:border-white/15 dark:bg-white/[0.06]">
                <input
                  type="text"
                  aria-label="Output signed file name"
                  value={docName}
                  onChange={(e) => setDocName(e.target.value)}
                  className="h-10 flex-1 bg-transparent text-sm font-medium text-slate-900 focus:outline-none dark:text-white"
                />
                <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                  .{exportFmt}
                </span>
              </div>

              <button
                type="button"
                disabled={overlays.length === 0 || isExporting}
                data-testid="esign-export-btn"
                onClick={() => void handleExport()}
                className="studio-emerald-teal-btn inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold text-white cursor-pointer disabled:opacity-45"
              >
                {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {isExporting ? 'Exporting…' : `Download Signed ${exportFmt.toUpperCase()}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
