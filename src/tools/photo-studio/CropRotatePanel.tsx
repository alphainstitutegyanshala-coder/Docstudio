import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw } from 'lucide-react';
import {
  CROP_ASPECT_PRESETS,
  isFullCrop,
  type CropAspectPresetId,
  type TransformState,
} from '../../utils/photoEditorState';
import { formatSignedValue } from '../../utils/photoGrading';

interface CropRotatePanelProps {
  transform: TransformState;
  onSelectAspect: (presetId: CropAspectPresetId) => void;
  onRotate: (direction: 'left' | 'right') => void;
  onStraightenStart: () => void;
  onStraightenEnd: () => void;
  onStraightenChange: (deg: number) => void;
  onFlip: (axis: 'x' | 'y') => void;
  onResetTransform: () => void;
}

export function CropRotatePanel({
  transform,
  onSelectAspect,
  onRotate,
  onStraightenStart,
  onStraightenEnd,
  onStraightenChange,
  onFlip,
  onResetTransform,
}: CropRotatePanelProps) {
  const isDefault =
    transform.rotation === 0 &&
    transform.straighten === 0 &&
    !transform.flipX &&
    !transform.flipY &&
    isFullCrop(transform.crop);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b border-slate-200/60 pb-2.5 dark:border-white/[0.08]">
        <h2 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">
          Crop & Transform
        </h2>
        <button
          type="button"
          onClick={onResetTransform}
          disabled={isDefault}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/75 px-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/15 dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.14] cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {/* Aspect ratio presets */}
      <fieldset className="space-y-2">
        <legend className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">
          Aspect ratio
        </legend>
        <div className="grid grid-cols-3 gap-1.5">
          {CROP_ASPECT_PRESETS.map((preset) => {
            const active = transform.aspectPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectAspect(preset.id)}
                aria-pressed={active}
                className={`flex min-h-[46px] flex-col items-center justify-center rounded-xl px-2 py-1.5 text-center transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-br from-orange-500 to-rose-500 text-white shadow-sm shadow-rose-500/30'
                    : 'border border-slate-200/80 bg-white/65 text-slate-800 hover:bg-white dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.12]'
                }`}
              >
                <span className="text-xs font-semibold leading-tight">{preset.label}</span>
                {preset.hint ? (
                  <span
                    className={`mt-0.5 font-mono text-[10px] leading-none ${
                      active ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {preset.hint}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Drag the corners or center of the crop box directly on the photo.
        </p>
      </fieldset>

      {/* Rotate 90° & Flip */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onRotate('left')}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200/85 bg-white/75 px-3 text-xs font-semibold text-slate-800 transition-all hover:bg-white active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:border-white/12 dark:bg-white/[0.07] dark:text-white dark:hover:bg-white/[0.14] cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Rotate 90° L</span>
        </button>
        <button
          type="button"
          onClick={() => onRotate('right')}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200/85 bg-white/75 px-3 text-xs font-semibold text-slate-800 transition-all hover:bg-white active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:border-white/12 dark:bg-white/[0.07] dark:text-white dark:hover:bg-white/[0.14] cursor-pointer whitespace-nowrap"
        >
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          <span>Rotate 90° R</span>
        </button>
        <button
          type="button"
          onClick={() => onFlip('x')}
          aria-pressed={transform.flipX}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-all active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer whitespace-nowrap ${
            transform.flipX
              ? 'bg-gradient-to-br from-orange-500/20 to-pink-500/25 text-slate-950 ring-1 ring-rose-500/70 dark:text-white dark:ring-rose-400'
              : 'border border-slate-200/85 bg-white/75 text-slate-800 hover:bg-white dark:border-white/12 dark:bg-white/[0.07] dark:text-white dark:hover:bg-white/[0.14]'
          }`}
        >
          <FlipHorizontal2 className="h-4 w-4" aria-hidden="true" />
          <span>Flip Horizontal</span>
        </button>
        <button
          type="button"
          onClick={() => onFlip('y')}
          aria-pressed={transform.flipY}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-all active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer whitespace-nowrap ${
            transform.flipY
              ? 'bg-gradient-to-br from-orange-500/20 to-pink-500/25 text-slate-950 ring-1 ring-rose-500/70 dark:text-white dark:ring-rose-400'
              : 'border border-slate-200/85 bg-white/75 text-slate-800 hover:bg-white dark:border-white/12 dark:bg-white/[0.07] dark:text-white dark:hover:bg-white/[0.14]'
          }`}
        >
          <FlipVertical2 className="h-4 w-4" aria-hidden="true" />
          <span>Flip Vertical</span>
        </button>
      </div>

      {/* Fine Straighten slider */}
      <div className="space-y-1.5 touch-pan-y">
        <div className="flex items-center justify-between">
          <label
            htmlFor="straighten-slider"
            className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100"
          >
            Straighten
          </label>
          <span
            data-testid="value-straighten"
            className="font-mono text-xs font-semibold text-slate-700 tabular-nums dark:text-slate-200"
          >
            {`${formatSignedValue(transform.straighten)}°`}
          </span>
        </div>
        <input
          id="straighten-slider"
          type="range"
          min={-45}
          max={45}
          step={1}
          value={transform.straighten}
          onPointerDown={onStraightenStart}
          onPointerUp={onStraightenEnd}
          onPointerCancel={onStraightenEnd}
          onBlur={onStraightenEnd}
          onChange={(e) => onStraightenChange(Number(e.target.value))}
          className="photo-slider photo-slider-orange w-full cursor-pointer touch-pan-y"
          style={{
            background: 'linear-gradient(90deg, #38bdf8 0%, #cbd5e1 50%, #fb923c 100%)',
          }}
        />
        <div className="flex justify-between font-mono text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
          <span>-45°</span>
          <span>0°</span>
          <span>+45°</span>
        </div>
      </div>
    </div>
  );
}
