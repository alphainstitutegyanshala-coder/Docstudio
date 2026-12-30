import { useState } from 'react';
import {
  Contrast,
  Droplet,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  SunMedium,
  ThermometerSun,
  CircleDashed,
} from 'lucide-react';
import {
  adjustmentsMatchPreset,
  formatSignedValue,
  isDefaultAdjustments,
  PHOTO_PRESETS,
  type PhotoAdjustments,
  type PhotoPreset,
} from '../../utils/photoGrading';

type ChannelKey = keyof Omit<PhotoAdjustments, 'grayscale'>;

interface SliderSpec {
  key: ChannelKey;
  label: string;
  min: number;
  max: number;
  thumbClass: string;
  accentBg: string;
  trackBackground: string;
  signed: boolean;
  icon: typeof Sun;
}

const SLIDER_SPECS: readonly SliderSpec[] = [
  {
    key: 'brightness',
    label: 'Brightness',
    min: -100,
    max: 100,
    thumbClass: 'photo-slider-amber',
    accentBg: 'bg-amber-500',
    trackBackground: 'linear-gradient(90deg, #475569 0%, #fbbf24 55%, #fef08a 100%)',
    signed: true,
    icon: Sun,
  },
  {
    key: 'contrast',
    label: 'Contrast',
    min: -100,
    max: 100,
    thumbClass: 'photo-slider-violet',
    accentBg: 'bg-violet-500',
    trackBackground: 'linear-gradient(90deg, #94a3b8 0%, #8b5cf6 60%, #4c1d95 100%)',
    signed: true,
    icon: Contrast,
  },
  {
    key: 'saturation',
    label: 'Saturation',
    min: -100,
    max: 100,
    thumbClass: 'photo-slider-pink',
    accentBg: 'bg-pink-500',
    trackBackground: 'linear-gradient(90deg, #64748b 0%, #f472b6 50%, #ec4899 78%, #f97316 100%)',
    signed: true,
    icon: Droplet,
  },
  {
    key: 'warmth',
    label: 'Warmth',
    min: -100,
    max: 100,
    thumbClass: 'photo-slider-orange',
    accentBg: 'bg-orange-500',
    trackBackground: 'linear-gradient(90deg, #38bdf8 0%, #cbd5e1 50%, #fb923c 80%, #ea580c 100%)',
    signed: true,
    icon: ThermometerSun,
  },
  {
    key: 'exposure',
    label: 'Exposure',
    min: -100,
    max: 100,
    thumbClass: 'photo-slider-cyan',
    accentBg: 'bg-cyan-500',
    trackBackground: 'linear-gradient(90deg, #0f172a 0%, #38bdf8 55%, #e0f2fe 100%)',
    signed: true,
    icon: SunMedium,
  },
  {
    key: 'sharpness',
    label: 'Sharpness',
    min: 0,
    max: 100,
    thumbClass: 'photo-slider-emerald',
    accentBg: 'bg-emerald-500',
    trackBackground: 'linear-gradient(90deg, #cbd5e1 0%, #34d399 55%, #059669 100%)',
    signed: false,
    icon: Sparkles,
  },
  {
    key: 'vignette',
    label: 'Vignette',
    min: 0,
    max: 100,
    thumbClass: 'photo-slider-rose',
    accentBg: 'bg-rose-500',
    trackBackground: 'linear-gradient(90deg, #e2e8f0 0%, #fb7185 55%, #1e1b4b 100%)',
    signed: false,
    icon: CircleDashed,
  },
];

interface AdjustPanelProps {
  adjustments: PhotoAdjustments;
  onApplyPreset: (preset: PhotoPreset) => void;
  onSliderStart: () => void;
  onSliderEnd: () => void;
  onSliderChange: (key: ChannelKey, value: number) => void;
  onResetAdjustments: () => void;
}

export function AdjustPanel({
  adjustments,
  onApplyPreset,
  onSliderStart,
  onSliderEnd,
  onSliderChange,
  onResetAdjustments,
}: AdjustPanelProps) {
  const [activeKey, setActiveKey] = useState<ChannelKey>('brightness');
  const isDefault = isDefaultAdjustments(adjustments);
  const activeSpec =
    SLIDER_SPECS.find((s) => s.key === activeKey) ?? SLIDER_SPECS[0];
  const activeValue = adjustments[activeSpec.key];
  const activeDisplay = activeSpec.signed
    ? formatSignedValue(activeValue)
    : `${activeValue}%`;

  const handleStep = (delta: number) => {
    const next = Math.min(activeSpec.max, Math.max(activeSpec.min, activeValue + delta));
    if (next === activeValue) return;
    onSliderStart();
    onSliderChange(activeSpec.key, next);
    onSliderEnd();
  };

  const handleResetActive = () => {
    if (activeValue === 0) return;
    onSliderStart();
    onSliderChange(activeSpec.key, 0);
    onSliderEnd();
  };

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="flex items-center justify-between border-b border-slate-200/80 pb-2 dark:border-white/[0.10]">
        <h2 className="font-display text-[14px] lg:text-[15px] font-bold text-slate-950 dark:text-white">
          Color presets & tone
        </h2>
        <button
          type="button"
          onClick={onResetAdjustments}
          disabled={isDefault}
          className="inline-flex min-h-[30px] items-center gap-1.5 rounded-xl border border-slate-300/90 bg-white px-2.5 text-[11.5px] font-semibold text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/20 dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.15] cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {/* One-tap presets */}
      <div className="grid grid-cols-3 gap-1.5">
        {PHOTO_PRESETS.map((preset) => {
          const isActive = adjustmentsMatchPreset(adjustments, preset);
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyPreset(preset)}
              aria-pressed={isActive}
              className={`flex min-h-[42px] lg:min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl p-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer ${
                isActive
                  ? 'bg-gradient-to-br from-orange-500/20 to-pink-500/25 text-slate-950 ring-2 ring-rose-500 dark:from-orange-500/30 dark:to-pink-500/30 dark:text-white dark:ring-rose-400'
                  : 'border border-slate-200/80 bg-slate-100/85 text-slate-800 hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.12]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-3 w-full rounded-md bg-gradient-to-r shadow-inner ${preset.swatchClass}`}
              />
              <span className="text-[10.5px] lg:text-[11px] font-semibold leading-none whitespace-nowrap truncate max-w-full">
                {preset.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Pro mobile editor strip (Lightroom / Instagram style) — zero accidental slider drags while scrolling */}
      <div className="space-y-2.5">
        <div
          role="tablist"
          aria-label="Adjustment channels"
          className="flex gap-1.5 overflow-x-auto pb-1 snap-x snap-mandatory touch-pan-x no-scrollbar"
        >
          {SLIDER_SPECS.map((spec) => {
            const Icon = spec.icon;
            const val = adjustments[spec.key];
            const isActive = spec.key === activeKey;
            const isModified = val !== 0;
            const badgeText = spec.signed ? formatSignedValue(val) : `${val}%`;
            return (
              <button
                key={spec.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveKey(spec.key)}
                className={`snap-start relative flex min-w-[74px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white shadow-md dark:bg-white dark:text-slate-950'
                    : 'border border-slate-200/90 bg-slate-100/90 text-slate-800 hover:bg-white dark:border-white/15 dark:bg-white/[0.07] dark:text-slate-100 dark:hover:bg-white/[0.14]'
                }`}
              >
                <div className="relative flex h-6 w-6 items-center justify-center">
                  <Icon className="h-[17px] w-[17px]" aria-hidden="true" />
                  {isModified && !isActive ? (
                    <span
                      aria-hidden="true"
                      className={`absolute -right-1 -top-1 h-2 w-2 rounded-full ${spec.accentBg}`}
                    />
                  ) : null}
                </div>
                <span className="text-[10.5px] font-semibold leading-none whitespace-nowrap">
                  {spec.label}
                </span>
                <span
                  data-testid={`value-${spec.key}`}
                  className={`font-mono text-[10px] font-bold leading-none tabular-nums ${
                    isActive
                      ? 'text-orange-300 dark:text-rose-600'
                      : isModified
                        ? 'text-rose-600 dark:text-rose-300'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {badgeText}
                </span>
              </button>
            );
          })}
        </div>

        {/* Single focused precision slider for the active adjustment */}
        <div
          data-testid="active-adjust-slider-card"
          className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-slate-100/80 p-3 touch-pan-y dark:border-white/15 dark:bg-white/[0.06]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${activeSpec.accentBg}`}
              />
              <label
                htmlFor={`slider-${activeSpec.key}`}
                className="text-xs font-bold text-slate-950 dark:text-white truncate"
              >
                {activeSpec.label}
              </label>
              <span
                data-testid="active-slider-value"
                className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-950 shadow-xs tabular-nums dark:bg-slate-900 dark:text-white"
              >
                {activeDisplay}
              </span>
            </div>

            <button
              type="button"
              onClick={handleResetActive}
              disabled={activeValue === 0}
              aria-label={`Reset ${activeSpec.label}`}
              className="inline-flex h-[28px] items-center gap-1 rounded-lg border border-slate-300/90 bg-white px-2 text-[11px] font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/20 dark:bg-white/[0.10] dark:text-white cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          <div className="flex items-center gap-2 touch-pan-y">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              disabled={activeValue <= activeSpec.min}
              aria-label={`Decrease ${activeSpec.label}`}
              className="inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-xl border border-slate-300/90 bg-white text-slate-900 transition-colors hover:bg-slate-50 active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-35 dark:border-white/20 dark:bg-white/[0.10] dark:text-white cursor-pointer"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              id={`slider-${activeSpec.key}`}
              type="range"
              min={activeSpec.min}
              max={activeSpec.max}
              step={1}
              value={activeValue}
              onPointerDown={onSliderStart}
              onTouchStart={onSliderStart}
              onPointerUp={onSliderEnd}
              onTouchEnd={onSliderEnd}
              onPointerCancel={onSliderEnd}
              onBlur={onSliderEnd}
              onChange={(e) => onSliderChange(activeSpec.key, Number(e.target.value))}
              className={`photo-slider ${activeSpec.thumbClass} w-full cursor-pointer touch-pan-y`}
              style={{ background: activeSpec.trackBackground }}
            />

            <button
              type="button"
              onClick={() => handleStep(1)}
              disabled={activeValue >= activeSpec.max}
              aria-label={`Increase ${activeSpec.label}`}
              className="inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-xl border border-slate-300/90 bg-white text-slate-900 transition-colors hover:bg-slate-50 active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-35 dark:border-white/20 dark:bg-white/[0.10] dark:text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
