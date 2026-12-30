import { Check, Eraser, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';

interface SignaturePadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveSignature: (dataUrl: string) => void;
}

const INK_COLORS = [
  { id: 'black', label: 'Black', hex: '#0f172a' },
  { id: 'blue', label: 'Royal Blue', hex: '#1d4ed8' },
  { id: 'indigo', label: 'Indigo', hex: '#3730a3' },
] as const;

export function SignaturePadModal({
  isOpen,
  onClose,
  onSaveSignature,
}: SignaturePadModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const [inkColor, setInkColor] = useState<string>('#0f172a');
  const [lineWidth, setLineWidth] = useState<number>(3.5);
  const [hasStroke, setHasStroke] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const getPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    drawingRef.current = true;
    lastPointRef.current = pt;

    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      setHasStroke(true);
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPointRef.current) return;
    e.preventDefault();
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPointRef.current = pt;
    setHasStroke(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) return;
    onSaveSignature(canvas.toDataURL('image/png'));
    onClose();
  };

  const handleUploadFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onSaveSignature(reader.result);
        onClose();
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Digital signature pad"
      data-testid="signature-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
    >
      <div className="studio-card w-full max-w-md rounded-3xl p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Add Digital Signature
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Sign with your finger or upload a signature photo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature pad"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Ink color & thickness */}
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {INK_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={c.label}
                aria-pressed={inkColor === c.hex}
                onClick={() => setInkColor(c.hex)}
                className={`h-7 w-7 rounded-full border-2 transition-transform cursor-pointer ${
                  inkColor === c.hex
                    ? 'scale-110 border-amber-500 ring-2 ring-amber-400/40'
                    : 'border-slate-300 dark:border-white/25'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <span>Pen</span>
            {[2.5, 4, 6].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setLineWidth(w)}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border cursor-pointer ${
                  lineWidth === w
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-amber-400 dark:bg-amber-400/20 dark:text-amber-200'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-300'
                }`}
              >
                <span
                  className="rounded-full bg-current"
                  style={{ width: w + 3, height: w + 3 }}
                />
              </button>
            ))}
          </div>
        </div>

        {/* Touch drawing canvas */}
        <div className="relative mt-3 overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-white dark:border-slate-600">
          <canvas
            ref={canvasRef}
            width={640}
            height={240}
            data-testid="signature-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="block h-[160px] w-full cursor-crosshair touch-none"
          />
          {!hasStroke ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm font-medium text-slate-400">
              Draw your signature here
            </span>
          ) : null}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 bottom-6 border-b border-slate-200"
          />
        </div>

        {/* Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-200 cursor-pointer"
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-200 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Photo
            </button>
            <input
              ref={uploadRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleUploadFile}
              className="sr-only"
            />
          </div>

          <button
            type="button"
            disabled={!hasStroke}
            onClick={handleSave}
            data-testid="save-signature-btn"
            className="studio-amber-indigo-btn inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Check className="h-4 w-4" />
            Use Signature
          </button>
        </div>
      </div>
    </div>
  );
}
