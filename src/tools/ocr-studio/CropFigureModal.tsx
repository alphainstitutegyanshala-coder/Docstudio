import { Check, Crop, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';

export interface CropSourcePage {
  id: string;
  label: string;
  previewUrl: string;
}

interface CropFigureModalProps {
  open: boolean;
  pages: CropSourcePage[];
  initialPageId: string | null;
  suggestedLabel: string;
  onClose: () => void;
  onConfirm: (payload: {
    pageId: string;
    previewUrl: string;
    box2d: [number, number, number, number];
    label: string;
  }) => void;
}

interface BoxState {
  top: number; // 0..1
  left: number; // 0..1
  right: number; // 0..1
  bottom: number; // 0..1
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_SIZE = 0.08;

export function CropFigureModal({
  open,
  pages,
  initialPageId,
  suggestedLabel,
  onClose,
  onConfirm,
}: CropFigureModalProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('');
  const [label, setLabel] = useState(suggestedLabel);
  const [box, setBox] = useState<BoxState>({ top: 0.2, left: 0.15, right: 0.85, bottom: 0.65 });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startBox: BoxState;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedPageId(initialPageId && pages.some((p) => p.id === initialPageId) ? initialPageId : pages[0]?.id ?? '');
    setLabel(suggestedLabel);
    setBox({ top: 0.2, left: 0.15, right: 0.85, bottom: 0.65 });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPageId, suggestedLabel]);

  const activePage = pages.find((p) => p.id === selectedPageId) ?? pages[0];

  const beginDrag = (handle: DragHandle) => (e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startBox: box,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;

    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    const b = drag.startBox;

    if (drag.handle === 'move') {
      const w = b.right - b.left;
      const h = b.bottom - b.top;
      const left = Math.max(0, Math.min(1 - w, b.left + dx));
      const top = Math.max(0, Math.min(1 - h, b.top + dy));
      setBox({ left, top, right: left + w, bottom: top + h });
      return;
    }

    let { top, left, right, bottom } = b;
    if (drag.handle.includes('n')) {
      top = Math.max(0, Math.min(bottom - MIN_SIZE, b.top + dy));
    }
    if (drag.handle.includes('s')) {
      bottom = Math.min(1, Math.max(top + MIN_SIZE, b.bottom + dy));
    }
    if (drag.handle.includes('w')) {
      left = Math.max(0, Math.min(right - MIN_SIZE, b.left + dx));
    }
    if (drag.handle.includes('e')) {
      right = Math.min(1, Math.max(left + MIN_SIZE, b.right + dx));
    }
    setBox({ top, left, right, bottom });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const handleConfirm = () => {
    if (!activePage) return;
    const box2d: [number, number, number, number] = [
      Math.round(box.top * 1000),
      Math.round(box.left * 1000),
      Math.round(box.bottom * 1000),
      Math.round(box.right * 1000),
    ];
    onConfirm({
      pageId: activePage.id,
      previewUrl: activePage.previewUrl,
      box2d,
      label: label.trim() || suggestedLabel,
    });
  };

  if (!open || !activePage || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop diagram or figure"
      data-testid="ocr-crop-figure-modal"
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950 text-white"
    >
      {/* Top Bar */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 bg-slate-950 px-4">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold text-white cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          Cancel
        </button>

        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Crop className="h-4 w-4 text-fuchsia-400" aria-hidden="true" />
          Crop Figure
        </div>

        <button
          type="button"
          data-testid="ocr-crop-figure-confirm"
          onClick={handleConfirm}
          className="studio-purple-rose-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold text-white cursor-pointer"
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          Add Figure
        </button>
      </div>

      {/* Multi-page picker strip when >1 page */}
      {pages.length > 1 ? (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-white/10 bg-slate-900/90 px-4 py-2">
          {pages.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPageId(p.id)}
              className={`shrink-0 rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer ${
                p.id === activePage.id
                  ? 'border-fuchsia-400 bg-fuchsia-500/25 text-white'
                  : 'border-white/15 bg-white/5 text-slate-300'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Touch-friendly crop viewport */}
      <div
        className="flex flex-1 items-center justify-center overflow-hidden bg-black p-4 select-none"
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          ref={stageRef}
          className="relative inline-block max-h-full max-w-full overflow-hidden rounded-lg touch-none"
        >
          <img
            src={activePage.previewUrl}
            alt="Select diagram region"
            draggable={false}
            className="block max-h-[60vh] sm:max-h-[68vh] w-auto max-w-full object-contain pointer-events-none select-none"
          />

          {/* Dimmed outer mask via box-shadow on crop frame */}
          <div
            onPointerDown={beginDrag('move')}
            className="absolute cursor-move border-2 border-fuchsia-400 touch-none"
            style={{
              top: `${box.top * 100}%`,
              left: `${box.left * 100}%`,
              right: `${(1 - box.right) * 100}%`,
              bottom: `${(1 - box.bottom) * 100}%`,
              boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.58)',
            }}
          >
            {/* Subtle rule-of-thirds guides */}
            <div className="pointer-events-none absolute inset-0 border border-white/25 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/15" />
              ))}
            </div>

            {/* 4 draggable corner handles */}
            <button
              type="button"
              aria-label="Resize top-left corner"
              onPointerDown={beginDrag('nw')}
              className="absolute -left-3 -top-3 h-7 w-7 rounded-full border-2 border-white bg-fuchsia-500 shadow-lg touch-none cursor-nwse-resize"
            />
            <button
              type="button"
              aria-label="Resize top-right corner"
              onPointerDown={beginDrag('ne')}
              className="absolute -right-3 -top-3 h-7 w-7 rounded-full border-2 border-white bg-fuchsia-500 shadow-lg touch-none cursor-nesw-resize"
            />
            <button
              type="button"
              aria-label="Resize bottom-left corner"
              onPointerDown={beginDrag('sw')}
              className="absolute -bottom-3 -left-3 h-7 w-7 rounded-full border-2 border-white bg-fuchsia-500 shadow-lg touch-none cursor-nesw-resize"
            />
            <button
              type="button"
              aria-label="Resize bottom-right corner"
              onPointerDown={beginDrag('se')}
              className="absolute -bottom-3 -right-3 h-7 w-7 rounded-full border-2 border-white bg-fuchsia-500 shadow-lg touch-none cursor-nwse-resize"
            />
          </div>
        </div>
      </div>

      {/* Bottom Label Input */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-white/10 bg-slate-950 px-4 py-3 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2.5">
          <span className="shrink-0 text-xs font-bold text-slate-300">Label</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Circuit diagram"
            className="h-10 flex-1 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white placeholder:text-slate-400 focus:border-fuchsia-400 focus:outline-none"
          />
        </div>
        <p className="text-center text-[10.5px] text-slate-400">
          Drag inside the box to move, or pull any corner handle to fit your diagram.
        </p>
      </div>
    </div>,
    document.body
  );
}
