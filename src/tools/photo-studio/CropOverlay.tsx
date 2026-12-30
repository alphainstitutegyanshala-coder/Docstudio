import { type PointerEvent, useRef } from 'react';
import { clampCropRect, type CropRect } from '../../utils/photoEditorState';

type DragKind = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface CropOverlayProps {
  crop: CropRect;
  aspectRatio: number | null; // width / height in real pixels
  frameWidth: number;
  frameHeight: number;
  onDragStart: () => void;
  onChange: (nextCrop: CropRect) => void;
  onDragEnd: () => void;
}

export function CropOverlay({
  crop,
  aspectRatio,
  frameWidth,
  frameHeight,
  onDragStart,
  onChange,
  onDragEnd,
}: CropOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    kind: DragKind;
    startX: number;
    startY: number;
    startCrop: CropRect;
  } | null>(null);

  const handlePointerDown = (kind: DragKind) => (e: PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    onDragStart();
    dragStateRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLElement>) => {
    const drag = dragStateRef.current;
    const container = containerRef.current;
    if (!drag || !container) return;
    e.preventDefault();
    e.stopPropagation();

    const bounds = container.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    const dx = (e.clientX - drag.startX) / bounds.width;
    const dy = (e.clientY - drag.startY) / bounds.height;
    const s = drag.startCrop;

    if (drag.kind === 'move') {
      onChange(clampCropRect({ ...s, x: s.x + dx, y: s.y + dy }));
      return;
    }

    const minSize = 0.08;
    let x = s.x;
    let y = s.y;
    let width = s.width;
    let height = s.height;

    if (drag.kind === 'se') {
      width = Math.max(minSize, Math.min(1 - s.x, s.width + dx));
      height = Math.max(minSize, Math.min(1 - s.y, s.height + dy));
      if (aspectRatio && frameWidth > 0 && frameHeight > 0) {
        const normRatio = (aspectRatio * frameHeight) / frameWidth;
        height = width / normRatio;
        if (s.y + height > 1) {
          height = 1 - s.y;
          width = height * normRatio;
        }
      }
    } else if (drag.kind === 'sw') {
      const right = s.x + s.width;
      width = Math.max(minSize, Math.min(right, s.width - dx));
      height = Math.max(minSize, Math.min(1 - s.y, s.height + dy));
      if (aspectRatio && frameWidth > 0 && frameHeight > 0) {
        const normRatio = (aspectRatio * frameHeight) / frameWidth;
        height = width / normRatio;
        if (s.y + height > 1) {
          height = 1 - s.y;
          width = height * normRatio;
        }
      }
      x = right - width;
    } else if (drag.kind === 'ne') {
      const bottom = s.y + s.height;
      width = Math.max(minSize, Math.min(1 - s.x, s.width + dx));
      height = Math.max(minSize, Math.min(bottom, s.height - dy));
      if (aspectRatio && frameWidth > 0 && frameHeight > 0) {
        const normRatio = (aspectRatio * frameHeight) / frameWidth;
        height = width / normRatio;
        if (bottom - height < 0) {
          height = bottom;
          width = height * normRatio;
        }
      }
      y = bottom - height;
    } else if (drag.kind === 'nw') {
      const right = s.x + s.width;
      const bottom = s.y + s.height;
      width = Math.max(minSize, Math.min(right, s.width - dx));
      height = Math.max(minSize, Math.min(bottom, s.height - dy));
      if (aspectRatio && frameWidth > 0 && frameHeight > 0) {
        const normRatio = (aspectRatio * frameHeight) / frameWidth;
        height = width / normRatio;
        if (bottom - height < 0) {
          height = bottom;
          width = height * normRatio;
        }
      }
      x = right - width;
      y = bottom - height;
    }

    onChange(clampCropRect({ x, y, width, height }));
  };

  const handlePointerUp = (e: PointerEvent<HTMLElement>) => {
    if (dragStateRef.current) {
      e.stopPropagation();
      dragStateRef.current = null;
      onDragEnd();
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid="crop-overlay"
      className="pointer-events-auto absolute inset-0 touch-none select-none"
    >
      {/* Clipped outer darkened scrim strictly matching canvas bounds */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
        <div
          className="absolute shadow-[0_0_0_9999px_rgba(6,8,20,0.58)]"
          style={{
            left: `${crop.x * 100}%`,
            top: `${crop.y * 100}%`,
            width: `${crop.width * 100}%`,
            height: `${crop.height * 100}%`,
          }}
        />
      </div>

      {/* Active crop frame with unclipped corner drag handles */}
      <div
        role="presentation"
        onPointerDown={handlePointerDown('move')}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="absolute cursor-move border-2 border-white/95"
        style={{
          left: `${crop.x * 100}%`,
          top: `${crop.y * 100}%`,
          width: `${crop.width * 100}%`,
          height: `${crop.height * 100}%`,
        }}
      >
        {/* Rule of thirds guide lines */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
          <div className="border-r border-b border-white/35" />
          <div className="border-r border-b border-white/35" />
          <div className="border-b border-white/35" />
          <div className="border-r border-b border-white/35" />
          <div className="border-r border-b border-white/35" />
          <div className="border-b border-white/35" />
          <div className="border-r border-white/35" />
          <div className="border-r border-white/35" />
          <div />
        </div>

        {/* Four large touch-friendly corner drag handles with aligned L-brackets */}
        <button
          type="button"
          aria-label="Resize top-left crop corner"
          onPointerDown={handlePointerDown('nw')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute -left-2 -top-2 flex h-10 w-10 cursor-nwse-resize items-start justify-start p-1 touch-none focus-visible:outline-none"
        >
          <span className="h-4 w-4 rounded-tl-[4px] border-l-4 border-t-4 border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]" />
        </button>

        <button
          type="button"
          aria-label="Resize top-right crop corner"
          onPointerDown={handlePointerDown('ne')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute -right-2 -top-2 flex h-10 w-10 cursor-nesw-resize items-start justify-end p-1 touch-none focus-visible:outline-none"
        >
          <span className="h-4 w-4 rounded-tr-[4px] border-r-4 border-t-4 border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]" />
        </button>

        <button
          type="button"
          aria-label="Resize bottom-left crop corner"
          onPointerDown={handlePointerDown('sw')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute -bottom-2 -left-2 flex h-10 w-10 cursor-nesw-resize items-end justify-start p-1 touch-none focus-visible:outline-none"
        >
          <span className="h-4 w-4 rounded-bl-[4px] border-b-4 border-l-4 border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]" />
        </button>

        <button
          type="button"
          aria-label="Resize bottom-right crop corner"
          onPointerDown={handlePointerDown('se')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute -bottom-2 -right-2 flex h-10 w-10 cursor-nwse-resize items-end justify-end p-1 touch-none focus-visible:outline-none"
        >
          <span className="h-4 w-4 rounded-br-[4px] border-b-4 border-r-4 border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]" />
        </button>
      </div>
    </div>
  );
}
