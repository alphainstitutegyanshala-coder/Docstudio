import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Grid3X3, Scissors } from 'lucide-react';
import {
  A4_MM,
  PASSPORT_ASPECT,
  PASSPORT_COUNTS,
  PASSPORT_MM,
  computeCoverCropRect,
  computePassportGrid,
  computePassportSheetLayout,
  type PassportCount,
} from '../../utils/backgroundStudio';
import {
  canvasToBlob,
  exportCanvasToA4PdfBlob,
  triggerBlobDownload,
} from '../../utils/imageIo';
import { formatFileSize, sanitizeFileName } from '../../utils/docMath';

interface PassportSheetTabProps {
  sourceName: string;
  renderEditedCanvas: () => HTMLCanvasElement | null;
  revisionKey: string;
}

const FRAMING_PRESETS: readonly { label: string; bias: number }[] = [
  { label: 'Headroom', bias: 0.14 },
  { label: 'Balanced', bias: 0.28 },
  { label: 'Center', bias: 0.5 },
];

export function PassportSheetTab({
  sourceName,
  renderEditedCanvas,
  revisionKey,
}: PassportSheetTabProps) {
  const [count, setCount] = useState<PassportCount>(12);
  const [spacingMm, setSpacingMm] = useState(4);
  const [showBorders, setShowBorders] = useState(true);
  const [verticalBias, setVerticalBias] = useState(0.28);
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const layout = useMemo(
    () => computePassportSheetLayout(count, spacingMm, 4),
    [count, spacingMm]
  );

  // Render A4 sheet onto a target canvas at any pixels-per-mm scale
  const drawA4Sheet = (target: HTMLCanvasElement, pxPerMm: number) => {
    const src = renderEditedCanvas();
    const w = Math.round(A4_MM.width * pxPerMm);
    const h = Math.round(A4_MM.height * pxPerMm);
    target.width = w;
    target.height = h;

    const ctx = target.getContext('2d');
    if (!ctx) return;

    // Crisp white A4 photo paper
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    if (!src) return;

    const crop = computeCoverCropRect(src.width, src.height, PASSPORT_ASPECT, verticalBias);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    for (const slot of layout.slots) {
      const dx = slot.x * pxPerMm;
      const dy = slot.y * pxPerMm;
      const dw = slot.width * pxPerMm;
      const dh = slot.height * pxPerMm;

      ctx.drawImage(src, crop.sx, crop.sy, crop.sw, crop.sh, dx, dy, dw, dh);

      if (showBorders) {
        ctx.save();
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.7)';
        ctx.lineWidth = Math.max(1, pxPerMm * 0.22);
        ctx.setLineDash([pxPerMm * 1.4, pxPerMm * 1.1]);
        ctx.strokeRect(dx, dy, dw, dh);
        ctx.restore();
      }
    }
  };

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    // Preview at 4 px/mm (840×1188) — razor-sharp & instant
    drawA4Sheet(canvas, 4);
  });

  const handleExportSheet = async (format: 'pdf' | 'jpeg' | 'png') => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsExporting(true);

    try {
      const printCanvas = document.createElement('canvas');
      // 10 px/mm = 2100×2970 px (~254 DPI) print-ready A4 sheet
      drawA4Sheet(printCanvas, 10);

      const rawBase = `${sourceName.replace(/\.[^./\\]+$/, '')}-passport-${count}up-a4`;

      if (format === 'pdf') {
        const blob = exportCanvasToA4PdfBlob(printCanvas, {
          orientation: 'portrait',
          marginPreset: 'none',
          jpegQuality: 0.93,
        });
        triggerBlobDownload(blob, sanitizeFileName(rawBase, 'passport-a4', 'pdf'));
        setStatusMessage(`Saved ${count}-photo A4 PDF (${formatFileSize(blob.size)})`);
      } else if (format === 'jpeg') {
        const blob = await canvasToBlob(printCanvas, 'jpeg', 0.94);
        triggerBlobDownload(blob, sanitizeFileName(rawBase, 'passport-a4', 'jpg'));
        setStatusMessage(`Saved ${count}-photo A4 JPG (${formatFileSize(blob.size)})`);
      } else {
        const blob = await canvasToBlob(printCanvas, 'png');
        triggerBlobDownload(blob, sanitizeFileName(rawBase, 'passport-a4', 'png'));
        setStatusMessage(`Saved ${count}-photo A4 PNG (${formatFileSize(blob.size)})`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not export A4 sheet.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      data-revision={revisionKey}
      className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start"
    >
      {/* Live A4 printable sheet preview */}
      <div className="studio-card flex flex-col items-center gap-3 rounded-3xl p-4 sm:p-6">
        <div className="flex w-full items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
            <Grid3X3 className="h-4 w-4 text-teal-600 dark:text-cyan-400" aria-hidden="true" />
            <span>A4 Sheet Preview ({A4_MM.width}×{A4_MM.height} mm)</span>
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {layout.cols}×{layout.rows} · {PASSPORT_MM.width}×{PASSPORT_MM.height}mm
          </span>
        </div>

        <div className="flex w-full items-center justify-center rounded-2xl bg-slate-200/75 p-4 sm:p-6 dark:bg-slate-950/60">
          <canvas
            ref={previewCanvasRef}
            data-testid="passport-sheet-canvas"
            className="max-h-[540px] w-auto max-w-full rounded-sm bg-white shadow-[0_18px_40px_-14px_rgba(15,23,42,0.35)] ring-1 ring-slate-300/80 dark:ring-white/20"
            aria-label={`Printable A4 sheet with ${count} passport photos`}
          />
        </div>
      </div>

      {/* Sheet settings & export panel */}
      <div className="studio-card space-y-5 rounded-3xl p-4 sm:p-5">
        <div className="space-y-2.5">
          <h2 className="font-display text-[15px] font-bold text-slate-950 dark:text-white">
            Copies on one A4 sheet
          </h2>
          <div className="grid grid-cols-5 gap-1.5">
            {PASSPORT_COUNTS.map((n) => {
              const grid = computePassportGrid(n);
              const active = n === count;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setStatusMessage(null);
                    setCount(n);
                  }}
                  aria-pressed={active}
                  data-testid={`passport-count-${n}`}
                  className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl border px-1 py-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'border-teal-500 bg-gradient-to-br from-teal-500 to-sky-500 text-white shadow-md'
                      : 'border-slate-200/90 bg-white/80 text-slate-900 hover:bg-white dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.12]'
                  }`}
                >
                  <span className="font-mono text-[15px] font-extrabold leading-none tabular-nums">
                    {n}
                  </span>
                  <span
                    className={`mt-1 text-[10px] font-semibold leading-none ${
                      active ? 'text-cyan-50' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {grid.cols}×{grid.rows}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 touch-pan-y">
          <div className="flex items-center justify-between">
            <label
              htmlFor="passport-spacing-slider"
              className="text-[13px] font-semibold text-slate-900 dark:text-slate-100"
            >
              Gap spacing
            </label>
            <span className="font-mono text-xs font-bold text-teal-700 tabular-nums dark:text-cyan-300">
              {layout.spacingMm.toFixed(1)} mm
            </span>
          </div>
          <input
            id="passport-spacing-slider"
            type="range"
            min={0}
            max={12}
            step={0.5}
            value={spacingMm}
            onChange={(e) => {
              setStatusMessage(null);
              setSpacingMm(Number(e.target.value));
            }}
            className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700/80"
          />
          <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>0 mm (tight)</span>
            <span>12 mm (wide)</span>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
            Auto-crop framing
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            {FRAMING_PRESETS.map((preset) => {
              const active = Math.abs(verticalBias - preset.bias) < 0.01;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setVerticalBias(preset.bias)}
                  aria-pressed={active}
                  className={`min-h-[38px] rounded-xl border px-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'border-teal-500 bg-teal-500/15 text-teal-900 dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100'
                      : 'border-slate-200/90 bg-white/80 text-slate-700 hover:bg-white dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowBorders((prev) => !prev)}
          aria-pressed={showBorders}
          className={`flex min-h-[46px] w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
            showBorders
              ? 'border-teal-500/70 bg-teal-500/10 text-slate-950 dark:border-cyan-400/60 dark:bg-cyan-500/15 dark:text-white'
              : 'border-slate-200/90 bg-white/75 text-slate-700 dark:border-white/15 dark:bg-white/[0.05] dark:text-slate-300'
          }`}
        >
          <span className="inline-flex items-center gap-2 text-[13px] font-semibold">
            <Scissors className="h-4 w-4 text-teal-600 dark:text-cyan-400" aria-hidden="true" />
            <span>Cutting border lines</span>
          </span>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              showBorders ? 'bg-teal-500' : 'bg-slate-300 dark:bg-slate-600'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                showBorders ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </span>
        </button>

        {errorMessage ? (
          <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
            {errorMessage}
          </p>
        ) : null}

        {statusMessage ? (
          <p
            role="status"
            data-testid="passport-export-status"
            className="rounded-xl bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200"
          >
            {statusMessage}
          </p>
        ) : null}

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleExportSheet('pdf')}
            data-testid="export-passport-pdf"
            className="studio-teal-btn flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-white cursor-pointer disabled:opacity-60"
          >
            <Download className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>{isExporting ? 'Preparing sheet…' : 'Download A4 PDF'}</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportSheet('jpeg')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300/90 bg-white px-3 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.15] cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>High-Res JPG</span>
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportSheet('png')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300/90 bg-white px-3 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.15] cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>High-Res PNG</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
