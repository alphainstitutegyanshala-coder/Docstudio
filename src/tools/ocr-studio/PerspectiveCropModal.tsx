import {
  Check,
  Loader2,
  Maximize2,
  RotateCw,
  Scan,
  Sparkles,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  FULL_CORNERS,
  cloneCorners,
  detectDocumentEdges,
  getDefaultCropCornersForMode,
  normalizeRotation,
  type ScanCornerPoints,
  type ScanDocMode,
  type ScanPageRotation,
} from '../../utils/scanEnhancer';

interface PerspectiveCropModalProps {
  open: boolean;
  imageSrc: string | null;
  imageWidth: number;
  imageHeight: number;
  docMode: ScanDocMode;
  initialCorners?: ScanCornerPoints;
  initialRotation?: ScanPageRotation;
  title?: string;
  subtitle?: string;
  confirmLabel?: string;
  autoDetectOnOpen?: boolean;
  onCancel: () => void;
  onConfirm: (result: { corners: ScanCornerPoints; rotation: ScanPageRotation }) => void;
}

const CORNER_LABELS = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'] as const;

export function PerspectiveCropModal({
  open,
  imageSrc,
  imageWidth,
  imageHeight,
  docMode,
  initialCorners,
  initialRotation = 0,
  title = 'Crop & Straighten',
  subtitle = 'Drag 4 corners to straighten',
  confirmLabel = 'Apply',
  autoDetectOnOpen = false,
  onCancel,
  onConfirm,
}: PerspectiveCropModalProps) {
  const [corners, setCorners] = useState<ScanCornerPoints>(() =>
    initialCorners ? cloneCorners(initialCorners) : cloneCorners(FULL_CORNERS)
  );
  const [rotation, setRotation] = useState<ScanPageRotation>(initialRotation);
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectHint, setDetectHint] = useState<string | null>(null);
  const [activeHandle, setActiveHandle] = useState<number | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 320, h: 320 });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageBoxRef = useRef<HTMLDivElement | null>(null);
  const hintTimerRef = useRef<number | null>(null);

  const showHint = useCallback((msg: string) => {
    setDetectHint(msg);
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => setDetectHint(null), 2200);
  }, []);

  const runAutoDetect = useCallback(
    async (src: string) => {
      setIsDetecting(true);
      try {
        const detected = await detectDocumentEdges(src, docMode);
        setCorners(detected);
        showHint('Edges detected · Drag to adjust');
      } catch {
        setCorners(getDefaultCropCornersForMode(docMode, imageWidth, imageHeight));
        showHint('Applied mode preset frame');
      } finally {
        setIsDetecting(false);
      }
    },
    [docMode, imageHeight, imageWidth, showHint]
  );

  useEffect(() => {
    if (!open || !imageSrc) return;
    setRotation(initialRotation);
    setActiveHandle(null);

    if (initialCorners) {
      setCorners(cloneCorners(initialCorners));
    } else {
      setCorners(getDefaultCropCornersForMode(docMode, imageWidth, imageHeight));
    }

    if (autoDetectOnOpen) {
      void runAutoDetect(imageSrc);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, imageSrc]);

  useEffect(() => {
    if (!open) return;
    const updateSize = () => {
      const el = containerRef.current;
      if (!el) return;
      const pad = 28;
      const maxW = Math.max(120, el.clientWidth - pad * 2);
      const maxH = Math.max(120, el.clientHeight - pad * 2);
      const imgRatio = Math.max(1, imageWidth) / Math.max(1, imageHeight);
      let w = maxW;
      let h = w / imgRatio;
      if (h > maxH) {
        h = maxH;
        w = h * imgRatio;
      }
      setStageSize({ w: Math.round(w), h: Math.round(h) });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [imageHeight, imageWidth, open]);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    };
  }, []);

  if (!open || !imageSrc || typeof document === 'undefined') return null;

  const updateCornerFromPointer = (index: number, clientX: number, clientY: number) => {
    const box = imageBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(rect.width, 1)));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(rect.height, 1)));

    setCorners((prev) => {
      const next = cloneCorners(prev);
      next[index] = { x, y };
      return next;
    });
  };

  const handlePointerDown = (index: number, e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveHandle(index);
    updateCornerFromPointer(index, e.clientX, e.clientY);
  };

  const handlePointerMove = (index: number, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (activeHandle !== index) return;
    e.preventDefault();
    updateCornerFromPointer(index, e.clientX, e.clientY);
  };

  const handlePointerUp = (index: number, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (activeHandle === index) {
      setActiveHandle(null);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
    }
  };

  const ptsPx = corners.map((p) => ({
    x: p.x * stageSize.w,
    y: p.y * stageSize.h,
  }));

  const polyPath = `M ${ptsPx[0].x} ${ptsPx[0].y} L ${ptsPx[1].x} ${ptsPx[1].y} L ${ptsPx[2].x} ${ptsPx[2].y} L ${ptsPx[3].x} ${ptsPx[3].y} Z`;
  const maskPath = `M 0 0 H ${stageSize.w} V ${stageSize.h} H 0 Z ${polyPath}`;

  const modePresetLabel =
    docMode === 'aadhaar' || docMode === 'pan'
      ? 'ID Ratio'
      : docMode === 'passbook'
        ? 'Passbook Ratio'
        : 'A4 Inset';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="4-corner perspective crop editor"
      data-testid="ocr-perspective-crop-modal"
      className="fixed inset-0 z-[110] flex flex-col bg-slate-950 text-white select-none"
    >
      {/* Top Bar */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-slate-950/95 px-3 sm:px-4">
        <button
          type="button"
          onClick={onCancel}
          data-testid="ocr-crop-cancel"
          className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold text-white cursor-pointer"
        >
          <X className="h-4 w-4 shrink-0" aria-hidden="true" />
          Cancel
        </button>

        <div className="min-w-0 flex-1 px-1 text-center">
          <div className="truncate text-sm font-bold leading-tight">{title}</div>
          <div className="truncate text-[10.5px] text-slate-400">
            {rotation > 0 ? `Rotated ${rotation}° · ${subtitle}` : subtitle}
          </div>
        </div>

        <button
          type="button"
          data-testid="ocr-crop-apply"
          onClick={() => onConfirm({ corners: cloneCorners(corners), rotation })}
          className="studio-purple-rose-btn inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-3.5 text-xs font-bold text-white cursor-pointer"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          {confirmLabel}
        </button>
      </div>

      {/* Interactive 4-Corner Canvas */}
      <div
        ref={containerRef}
        className="relative flex flex-1 items-center justify-center overflow-hidden bg-slate-950"
      >
        <div
          ref={imageBoxRef}
          style={{ width: `${stageSize.w}px`, height: `${stageSize.h}px` }}
          className="relative touch-none"
        >
          <img
            src={imageSrc}
            alt="Document to crop"
            draggable={false}
            className="h-full w-full object-fill pointer-events-none select-none rounded-sm"
          />

          {/* Dimmed Outside Mask + Quad Outline */}
          <svg
            width={stageSize.w}
            height={stageSize.h}
            viewBox={`0 0 ${stageSize.w} ${stageSize.h}`}
            className="pointer-events-none absolute inset-0"
          >
            <path d={maskPath} fill="rgba(2, 6, 23, 0.56)" fillRule="evenodd" />
            <path
              d={polyPath}
              fill="none"
              stroke="#e879f9"
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
          </svg>

          {/* 4 Draggable Corner Handles */}
          {ptsPx.map((pt, idx) => (
            <button
              key={idx}
              type="button"
              data-testid={`ocr-crop-handle-${idx}`}
              aria-label={`Drag ${CORNER_LABELS[idx]} corner`}
              onPointerDown={(e) => handlePointerDown(idx, e)}
              onPointerMove={(e) => handlePointerMove(idx, e)}
              onPointerUp={(e) => handlePointerUp(idx, e)}
              onPointerCancel={(e) => handlePointerUp(idx, e)}
              style={{
                left: `${pt.x}px`,
                top: `${pt.y}px`,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full touch-none cursor-grab active:cursor-grabbing ${
                activeHandle === idx ? 'z-20 scale-110' : 'z-10'
              }`}
            >
              <span
                className={`h-5 w-5 rounded-full border-2 border-white shadow-lg ${
                  activeHandle === idx
                    ? 'bg-rose-500 ring-4 ring-rose-400/40'
                    : 'bg-fuchsia-500 ring-2 ring-fuchsia-400/35'
                }`}
              />
            </button>
          ))}
        </div>

        {/* Status Toast inside modal */}
        {detectHint ? (
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-emerald-400/40 bg-slate-900/90 px-3.5 py-1 text-xs font-semibold text-emerald-200 shadow-lg">
            {detectHint}
          </div>
        ) : null}
      </div>

      {/* Bottom Controls */}
      <div className="grid shrink-0 grid-cols-4 gap-2 border-t border-white/10 bg-slate-950/95 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          disabled={isDetecting}
          data-testid="ocr-crop-auto-detect"
          onClick={() => void runAutoDetect(imageSrc)}
          className="inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-fuchsia-400/45 bg-fuchsia-500/20 text-[10.5px] font-bold text-fuchsia-100 cursor-pointer disabled:opacity-50"
        >
          {isDetecting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-4 w-4 text-fuchsia-300" aria-hidden="true" />
          )}
          <span>Auto Detect</span>
        </button>

        <button
          type="button"
          data-testid="ocr-crop-mode-ratio"
          onClick={() => {
            setCorners(getDefaultCropCornersForMode(docMode, imageWidth, imageHeight));
            showHint(`Applied ${modePresetLabel} guide`);
          }}
          className="inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-white/15 bg-white/10 text-[10.5px] font-bold text-slate-100 cursor-pointer"
        >
          <Scan className="h-4 w-4 text-sky-300" aria-hidden="true" />
          <span>{modePresetLabel}</span>
        </button>

        <button
          type="button"
          data-testid="ocr-crop-full"
          onClick={() => {
            setCorners(cloneCorners(FULL_CORNERS));
            showHint('Reset to full photo');
          }}
          className="inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-white/15 bg-white/10 text-[10.5px] font-bold text-slate-100 cursor-pointer"
        >
          <Maximize2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
          <span>Full Page</span>
        </button>

        <button
          type="button"
          data-testid="ocr-crop-rotate"
          onClick={() => {
            setRotation((r) => normalizeRotation(r + 90));
          }}
          className="inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-white/15 bg-white/10 text-[10.5px] font-bold text-slate-100 cursor-pointer"
        >
          <RotateCw className="h-4 w-4 text-amber-300" aria-hidden="true" />
          <span>Rotate {rotation > 0 ? `${rotation}°` : '90°'}</span>
        </button>
      </div>
    </div>,
    document.body
  );
}
