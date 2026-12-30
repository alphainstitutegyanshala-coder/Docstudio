import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Droplets,
  FilePlus2,
  Hash,
  Loader2,
  Stamp,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { formatFileSize, sanitizeFileName } from '../../utils/docMath';
import { triggerBlobDownload } from '../../utils/imageIo';
import {
  formatPageNumberText,
  shouldSkipPageNumber,
  type PageNumFormat,
  type PageNumPosition,
} from '../../utils/pdfRange';
import { destroyPdfDocumentProxy, openPdfDocumentProxy, renderPdfPageToDataUrl } from '../../utils/pdfRender';
import {
  applyWatermarkAndPageNumbers,
  type PageNumbersConfig,
  type WatermarkConfig,
} from '../../utils/pdfSuiteEngine';

type WmTab = 'watermark' | 'numbers';

const WM_QUICK_TEXTS = ['CONFIDENTIAL', 'DRAFT', 'COPY', 'SAMPLE'] as const;

const WM_COLORS = ['#ef4444', '#f97316', '#0f172a', '#475569', '#2563eb', '#059669'] as const;

const WM_ROTATIONS = [
  { deg: 0, label: '0°' },
  { deg: 45, label: '45°' },
  { deg: -45, label: '-45°' },
] as const;

const POS_GRID: readonly { id: PageNumPosition; label: string }[] = [
  { id: 'top-left', label: 'TL' },
  { id: 'top-center', label: 'TC' },
  { id: 'top-right', label: 'TR' },
  { id: 'bottom-left', label: 'BL' },
  { id: 'bottom-center', label: 'BC' },
  { id: 'bottom-right', label: 'BR' },
];

const FORMAT_OPTIONS: readonly { id: PageNumFormat; sample: (n: number, t: number) => string }[] = [
  { id: 'plain', sample: (n) => `${n}` },
  { id: 'slash', sample: (n, t) => `${n} / ${t}` },
  { id: 'of', sample: (n, t) => `Page ${n} of ${t}` },
];

export function WatermarkPdfTool() {
  const [activeTab, setActiveTab] = useState<WmTab>('watermark');

  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [activePageNum, setActivePageNum] = useState(1);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pagePts, setPagePts] = useState<{ w: number; h: number }>({ w: 595, h: 842 });
  const [outputName, setOutputName] = useState('watermarked-document');

  const [watermark, setWatermark] = useState<WatermarkConfig>({
    enabled: true,
    text: 'CONFIDENTIAL',
    fontSize: 44,
    opacityPct: 28,
    rotationDeg: -45,
    colorHex: '#ef4444',
    layout: 'single',
  });

  const [pageNumbers, setPageNumbers] = useState<PageNumbersConfig>({
    enabled: true,
    format: 'of',
    position: 'bottom-center',
    fontSize: 11,
    colorHex: '#334155',
    marginPts: 24,
    skipCoverPage: false,
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidthPx, setStageWidthPx] = useState(320);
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

  // Measure live preview width so font size / margin match real PDF points accurately
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStageWidthPx(Math.max(120, el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [previewUrl]);

  const renderPage = useCallback(async (bytes: Uint8Array, pageNum: number) => {
    const doc = await openPdfDocumentProxy(bytes);
    try {
      const rendered = await renderPdfPageToDataUrl(doc, pageNum, 1080, 'image/jpeg', 0.86);
      setPreviewUrl(rendered.dataUrl);
      setPagePts({ w: rendered.widthPts, h: rendered.heightPts });
      return doc.numPages;
    } finally {
      await destroyPdfDocumentProxy(doc);
    }
  }, []);

  const handleUploadPdf = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Please choose a valid PDF file.');
      return;
    }

    setErrorMsg(null);
    setIsLoading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const count = await renderPage(bytes, 1);
      setPdfBytes(bytes);
      setPageCount(count);
      setActivePageNum(1);
      const base = file.name.replace(/\.pdf$/i, '') || 'document';
      setOutputName(`${base}-marked`);
      showToast(`Loaded PDF (${count} page${count === 1 ? '' : 's'})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load PDF.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleChangePage = async (nextPage: number) => {
    if (!pdfBytes || nextPage < 1 || nextPage > pageCount) return;
    setActivePageNum(nextPage);
    setIsLoading(true);
    try {
      await renderPage(pdfBytes, nextPage);
    } catch {
      setErrorMsg('Could not render selected page.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleExport = async () => {
    if (!pdfBytes || isExporting) return;
    if (!watermark.enabled && !pageNumbers.enabled) {
      setErrorMsg('Enable Watermark or Page Numbers before exporting.');
      return;
    }
    setErrorMsg(null);
    setIsExporting(true);
    setProgressPct(5);
    setProgressLabel('Starting…');

    try {
      const blob = await applyWatermarkAndPageNumbers(pdfBytes, watermark, pageNumbers, (pct, lbl) => {
        setProgressPct(pct);
        setProgressLabel(lbl);
      });
      const outFile = sanitizeFileName(outputName, 'watermarked-document', 'pdf');
      triggerBlobDownload(blob, outFile);
      showToast(`Saved ${outFile} (${formatFileSize(blob.size)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export PDF.');
    } finally {
      setIsExporting(false);
      setProgressPct(0);
      setProgressLabel('');
    }
  };

  const pxPerPt = stageWidthPx / Math.max(pagePts.w, 1);
  const wmFontPx = Math.max(8, watermark.fontSize * pxPerPt);
  const pnFontPx = Math.max(7, pageNumbers.fontSize * pxPerPt);
  const pnMarginPx = Math.max(4, pageNumbers.marginPts * pxPerPt);

  const previewIndex0 = activePageNum - 1;
  const showNumberOnPreview =
    pageNumbers.enabled && !shouldSkipPageNumber(previewIndex0, pageNumbers.skipCoverPage);
  const previewNumLabel = formatPageNumberText(
    pageNumbers.format,
    pageNumbers.skipCoverPage ? previewIndex0 : activePageNum,
    pageNumbers.skipCoverPage ? Math.max(1, pageCount - 1) : Math.max(1, pageCount)
  );

  const getNumberOverlayPosStyle = () => {
    const pos = pageNumbers.position;
    const isTop = pos.startsWith('top-');
    const isLeft = pos.endsWith('-left');
    const isRight = pos.endsWith('-right');
    return {
      top: isTop ? `${pnMarginPx}px` : undefined,
      bottom: !isTop ? `${pnMarginPx}px` : undefined,
      left: isLeft ? `${pnMarginPx}px` : !isRight ? '50%' : undefined,
      right: isRight ? `${pnMarginPx}px` : undefined,
      transform: !isLeft && !isRight ? 'translateX(-50%)' : undefined,
      fontSize: `${pnFontPx}px`,
      color: pageNumbers.colorHex,
    };
  };

  return (
    <section
      aria-labelledby="watermark-heading"
      className="mx-auto flex w-full max-w-5xl flex-col gap-5 sm:gap-6"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => void handleUploadPdf(e)}
        className="sr-only"
      />

      {/* Heading */}
      <div className="flex items-start gap-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 via-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/40">
          <Droplets className="h-6 w-6" strokeWidth={2.2} aria-hidden="true" />
        </div>
        <div>
          <h1
            id="watermark-heading"
            className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white"
          >
            Watermark &amp; Page Numbers
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
            Stamp single or tiled diagonal watermarks and crisp page numbers with live preview — 100% client-side.
          </p>
        </div>
      </div>

      {toastMsg ? (
        <div
          role="status"
          data-testid="wm-toast"
          className="fixed bottom-4 right-4 z-40 inline-flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full bg-orange-600 px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          <Check className="h-4 w-4 shrink-0" />
          <span className="truncate">{toastMsg}</span>
        </div>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          data-testid="wm-error"
          className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {!pdfBytes ? (
        <button
          type="button"
          data-testid="wm-upload-btn"
          onClick={() => fileInputRef.current?.click()}
          className="studio-card flex w-full flex-col items-center justify-center rounded-3xl border-2 border-dashed border-orange-300/90 px-5 py-12 text-center hover:border-orange-400 cursor-pointer"
        >
          <div className="mb-3 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 via-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/35">
            <FilePlus2 className="h-6 w-6" />
          </div>
          <p className="text-base font-bold text-slate-900 dark:text-white">
            Upload a PDF to stamp &amp; number
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-300">
            Preview Page 1 live with diagonal watermarks, opacity control, custom page number positions, and Skip Cover Page.
          </p>
          <span className="studio-coral-amber-btn mt-5 inline-flex h-11 items-center gap-2 rounded-2xl px-6 text-sm font-bold text-white">
            <Upload className="h-4 w-4" />
            Choose PDF File
          </span>
        </button>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Live Visual Preview */}
          <div className="studio-card rounded-3xl p-4 sm:p-5 space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={activePageNum <= 1 || isLoading}
                  aria-label="Previous page"
                  onClick={() => void handleChangePage(activePageNum - 1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 disabled:opacity-35 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[82px] text-center font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
                  Page {activePageNum} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={activePageNum >= pageCount || isLoading}
                  aria-label="Next page"
                  onClick={() => void handleChangePage(activePageNum + 1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 disabled:opacity-35 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 items-center rounded-xl border border-orange-300 bg-orange-50 px-2.5 text-[11px] font-bold text-orange-800 dark:border-orange-400/40 dark:bg-orange-500/20 dark:text-orange-100 cursor-pointer"
              >
                Replace PDF
              </button>
            </div>

            <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-slate-200/70 p-3 dark:border-white/12 dark:bg-slate-950/60">
              {previewUrl ? (
                <div
                  ref={stageRef}
                  data-testid="wm-live-preview"
                  style={{ aspectRatio: `${pagePts.w} / ${pagePts.h}` }}
                  className="relative w-full max-w-[420px] overflow-hidden rounded-lg bg-white shadow-xl"
                >
                  <img
                    src={previewUrl}
                    alt={`Page ${activePageNum} live preview`}
                    className="h-full w-full object-contain pointer-events-none select-none"
                  />

                  {/* Live Watermark Overlay */}
                  {watermark.enabled && watermark.text.trim() ? (
                    watermark.layout === 'tiled' ? (
                      <div className="pointer-events-none absolute inset-0 overflow-hidden">
                        <div className="grid h-[140%] w-[140%] -translate-x-[14%] -translate-y-[14%] grid-cols-3 place-items-center gap-6">
                          {Array.from({ length: 15 }).map((_, idx) => (
                            <span
                              key={idx}
                              style={{
                                fontSize: `${wmFontPx * 0.72}px`,
                                opacity: watermark.opacityPct / 100,
                                color: watermark.colorHex,
                                transform: `rotate(${-watermark.rotationDeg}deg)`,
                              }}
                              className="whitespace-nowrap font-bold tracking-wider select-none"
                            >
                              {watermark.text}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                        <span
                          style={{
                            fontSize: `${wmFontPx}px`,
                            opacity: watermark.opacityPct / 100,
                            color: watermark.colorHex,
                            transform: `rotate(${-watermark.rotationDeg}deg)`,
                          }}
                          className="whitespace-nowrap font-bold tracking-wider select-none"
                        >
                          {watermark.text}
                        </span>
                      </div>
                    )
                  ) : null}

                  {/* Live Page Number Overlay */}
                  {showNumberOnPreview ? (
                    <span
                      data-testid="wm-preview-number"
                      style={getNumberOverlayPosStyle()}
                      className="pointer-events-none absolute whitespace-nowrap font-medium leading-none select-none"
                    >
                      {previewNumLabel}
                    </span>
                  ) : null}

                  {isLoading ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35">
                      <Loader2 className="h-6 w-6 animate-spin text-orange-300" />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Right: Watermark & Page Numbers Controls */}
          <div className="studio-card rounded-3xl p-4 sm:p-5 space-y-4 lg:col-span-6">
            {/* Sub-Navigation Tabs */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-slate-100/90 p-1 dark:border-white/15 dark:bg-slate-900/70">
              <button
                type="button"
                data-testid="wm-tab-watermark"
                aria-pressed={activeTab === 'watermark'}
                onClick={() => setActiveTab('watermark')}
                className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'watermark'
                    ? 'bg-gradient-to-r from-rose-500 to-amber-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Stamp className="h-3.5 w-3.5" />
                Text Watermark
              </button>
              <button
                type="button"
                data-testid="wm-tab-numbers"
                aria-pressed={activeTab === 'numbers'}
                onClick={() => setActiveTab('numbers')}
                className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'numbers'
                    ? 'bg-gradient-to-r from-rose-500 to-amber-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Hash className="h-3.5 w-3.5" />
                Page Numbers
              </button>
            </div>

            {activeTab === 'watermark' ? (
              <div className="space-y-3.5">
                <label className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <span>Enable Text Watermark</span>
                  <input
                    type="checkbox"
                    checked={watermark.enabled}
                    onChange={(e) => setWatermark((w) => ({ ...w, enabled: e.target.checked }))}
                    className="h-4 w-4 accent-orange-500"
                  />
                </label>

                <div className="space-y-2">
                  <input
                    type="text"
                    value={watermark.text}
                    data-testid="wm-text-input"
                    onChange={(e) => setWatermark((w) => ({ ...w, text: e.target.value }))}
                    placeholder="e.g., CONFIDENTIAL"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-orange-500 focus:outline-none dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {WM_QUICK_TEXTS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setWatermark((w) => ({ ...w, text: preset, enabled: true }))}
                        className="rounded-lg border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10.5px] font-bold text-orange-800 dark:border-orange-400/35 dark:bg-orange-500/15 dark:text-orange-200 cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Layout Selector */}
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'single', label: 'Single Center' },
                      { id: 'tiled', label: 'Tiled Diagonal Grid' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`wm-layout-${opt.id}`}
                      aria-pressed={watermark.layout === opt.id}
                      onClick={() => setWatermark((w) => ({ ...w, layout: opt.id }))}
                      className={`h-9 rounded-xl border text-xs font-bold cursor-pointer ${
                        watermark.layout === opt.id
                          ? 'border-orange-500 bg-orange-50 text-orange-900 ring-1 ring-orange-400/50 dark:border-amber-400 dark:bg-orange-500/20 dark:text-amber-100'
                          : 'border-slate-200 bg-white text-slate-700 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Font Size & Opacity */}
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Font Size</span>
                      <span className="font-mono">{watermark.fontSize}pt</span>
                    </div>
                    <input
                      type="range"
                      min={16}
                      max={96}
                      value={watermark.fontSize}
                      onChange={(e) => setWatermark((w) => ({ ...w, fontSize: Number(e.target.value) }))}
                      className="studio-slider w-full bg-slate-200 dark:bg-white/15"
                    />
                  </label>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Opacity</span>
                      <span className="font-mono">{watermark.opacityPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={watermark.opacityPct}
                      onChange={(e) => setWatermark((w) => ({ ...w, opacityPct: Number(e.target.value) }))}
                      className="studio-slider w-full bg-slate-200 dark:bg-white/15"
                    />
                  </label>
                </div>

                {/* Rotation + Color */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">Angle</span>
                    {WM_ROTATIONS.map((r) => (
                      <button
                        key={r.deg}
                        type="button"
                        aria-pressed={watermark.rotationDeg === r.deg}
                        onClick={() => setWatermark((w) => ({ ...w, rotationDeg: r.deg }))}
                        className={`h-8 rounded-lg border px-2.5 text-xs font-bold cursor-pointer ${
                          watermark.rotationDeg === r.deg
                            ? 'border-orange-500 bg-orange-50 text-orange-800 dark:border-amber-400 dark:bg-orange-500/20 dark:text-amber-100'
                            : 'border-slate-200 bg-white text-slate-600 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-300'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {WM_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Watermark color ${hex}`}
                        onClick={() => setWatermark((w) => ({ ...w, colorHex: hex }))}
                        style={{ backgroundColor: hex }}
                        className={`h-6 w-6 rounded-full border-2 cursor-pointer ${
                          watermark.colorHex === hex
                            ? 'scale-110 border-slate-900 dark:border-white'
                            : 'border-white/80 dark:border-slate-700'
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Custom watermark color"
                      value={watermark.colorHex}
                      onChange={(e) => setWatermark((w) => ({ ...w, colorHex: e.target.value }))}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <label className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <span>Enable Page Numbers</span>
                  <input
                    type="checkbox"
                    data-testid="wm-numbers-toggle"
                    checked={pageNumbers.enabled}
                    onChange={(e) => setPageNumbers((n) => ({ ...n, enabled: e.target.checked }))}
                    className="h-4 w-4 accent-orange-500"
                  />
                </label>

                {/* Format Selector */}
                <div className="grid grid-cols-3 gap-1.5">
                  {FORMAT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={pageNumbers.format === opt.id}
                      onClick={() => setPageNumbers((n) => ({ ...n, format: opt.id }))}
                      className={`h-9 rounded-xl border text-xs font-bold cursor-pointer ${
                        pageNumbers.format === opt.id
                          ? 'border-orange-500 bg-orange-50 text-orange-900 dark:border-amber-400 dark:bg-orange-500/20 dark:text-amber-100'
                          : 'border-slate-200 bg-white text-slate-700 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200'
                      }`}
                    >
                      {opt.sample(1, Math.max(pageCount, 5))}
                    </button>
                  ))}
                </div>

                {/* 6-Position Grid */}
                <div>
                  <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Position
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {POS_GRID.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`wm-pos-${p.id}`}
                        aria-pressed={pageNumbers.position === p.id}
                        onClick={() => setPageNumbers((n) => ({ ...n, position: p.id }))}
                        className={`h-9 rounded-xl border text-[11px] font-bold cursor-pointer ${
                          pageNumbers.position === p.id
                            ? 'border-orange-500 bg-orange-50 text-orange-900 dark:border-amber-400 dark:bg-orange-500/20 dark:text-amber-100'
                            : 'border-slate-200 bg-white text-slate-600 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-300'
                        }`}
                      >
                        {p.id.replace('-', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Font Size & Margin */}
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Font Size</span>
                      <span className="font-mono">{pageNumbers.fontSize}pt</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={24}
                      value={pageNumbers.fontSize}
                      onChange={(e) => setPageNumbers((n) => ({ ...n, fontSize: Number(e.target.value) }))}
                      className="studio-slider w-full bg-slate-200 dark:bg-white/15"
                    />
                  </label>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Margin</span>
                      <span className="font-mono">{pageNumbers.marginPts}pt</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={60}
                      value={pageNumbers.marginPts}
                      onChange={(e) => setPageNumbers((n) => ({ ...n, marginPts: Number(e.target.value) }))}
                      className="studio-slider w-full bg-slate-200 dark:bg-white/15"
                    />
                  </label>
                </div>

                {/* Skip Cover Page + Color */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="wm-skip-cover"
                      checked={pageNumbers.skipCoverPage}
                      onChange={(e) => setPageNumbers((n) => ({ ...n, skipCoverPage: e.target.checked }))}
                      className="h-4 w-4 accent-orange-500"
                    />
                    <span>Skip Cover Page (start Page 2)</span>
                  </label>
                  <input
                    type="color"
                    aria-label="Page number color"
                    value={pageNumbers.colorHex}
                    onChange={(e) => setPageNumbers((n) => ({ ...n, colorHex: e.target.value }))}
                    className="h-7 w-9 cursor-pointer rounded border border-slate-200 bg-transparent p-0.5"
                  />
                </div>
              </div>
            )}

            {/* Progress Bar */}
            {isExporting ? (
              <div className="space-y-1 rounded-xl border border-orange-200 bg-orange-50/75 px-3 py-2 dark:border-orange-400/30 dark:bg-orange-950/35">
                <div className="flex justify-between text-[11px] font-bold text-orange-900 dark:text-orange-100">
                  <span>{progressLabel}</span>
                  <span className="font-mono">{progressPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-orange-200/80 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500 transition-all"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                </div>
              </div>
            ) : null}

            {/* Output Name & Export */}
            <div className="space-y-2.5 border-t border-slate-200/80 pt-3 dark:border-white/10">
              <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3 dark:border-white/15 dark:bg-white/[0.06]">
                <input
                  type="text"
                  aria-label="Output PDF file name"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  className="h-10 flex-1 bg-transparent text-sm font-medium text-slate-900 focus:outline-none dark:text-white"
                />
                <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                  .pdf
                </span>
              </div>

              <button
                type="button"
                disabled={isExporting || (!watermark.enabled && !pageNumbers.enabled)}
                data-testid="wm-export-btn"
                onClick={() => void handleExport()}
                className="studio-coral-amber-btn inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold text-white cursor-pointer disabled:opacity-45"
              >
                {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {isExporting ? 'Applying…' : 'Apply & Download PDF'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
