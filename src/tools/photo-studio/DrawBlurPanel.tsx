import { Droplets, Grid2x2, Highlighter, PenTool, Trash2, Undo2 } from 'lucide-react';
import type { DrawToolType } from '../../utils/photoEditorState';

const BRUSH_TOOLS: readonly {
  id: DrawToolType;
  label: string;
  icon: typeof PenTool;
  hint: string;
}[] = [
  { id: 'pen', label: 'Pen', icon: PenTool, hint: 'Crisp ink' },
  { id: 'highlighter', label: 'Highlight', icon: Highlighter, hint: 'Marker' },
  { id: 'blur', label: 'Blur', icon: Droplets, hint: 'Privacy' },
  { id: 'pixelate', label: 'Pixelate', icon: Grid2x2, hint: 'Hide ID' },
];

const DRAW_COLOR_SWATCHES = [
  '#FACC15', // highlighter yellow
  '#22C55E', // highlighter green
  '#F43F5E', // rose ink
  '#3B82F6', // royal blue
  '#F97316', // sunset orange
  '#0F172A', // black
  '#FFFFFF', // white
] as const;

interface DrawBlurPanelProps {
  activeTool: DrawToolType;
  color: string;
  brushSize: number; // 0.01..0.14
  strokeCount: number;
  onToolChange: (tool: DrawToolType) => void;
  onColorChange: (color: string) => void;
  onBrushSizeChange: (size: number) => void;
  onUndoStroke: () => void;
  onClearStrokes: () => void;
}

export function DrawBlurPanel({
  activeTool,
  color,
  brushSize,
  strokeCount,
  onToolChange,
  onColorChange,
  onBrushSizeChange,
  onUndoStroke,
  onClearStrokes,
}: DrawBlurPanelProps) {
  const isPrivacyBrush = activeTool === 'blur' || activeTool === 'pixelate';
  const sizePercent = Math.round(((brushSize - 0.01) / (0.14 - 0.01)) * 100);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b border-slate-200/60 pb-2.5 dark:border-white/[0.08]">
        <h2 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">
          Draw & Privacy Blur
        </h2>
        <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
          {strokeCount} {strokeCount === 1 ? 'mark' : 'marks'}
        </span>
      </div>

      {/* Tool picker */}
      <div className="grid grid-cols-2 gap-2">
        {BRUSH_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onToolChange(tool.id)}
              aria-pressed={active}
              className={`flex min-h-[52px] items-center gap-2.5 rounded-2xl px-3 py-2 text-left transition-all active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer ${
                active
                  ? 'bg-gradient-to-br from-orange-500 to-rose-500 text-white shadow-md shadow-rose-500/30'
                  : 'border border-slate-200/85 bg-white/70 text-slate-800 hover:bg-white dark:border-white/12 dark:bg-white/[0.07] dark:text-slate-100 dark:hover:bg-white/[0.14]'
              }`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight truncate">{tool.label}</p>
                <p
                  className={`text-[10.5px] leading-tight ${
                    active ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {tool.hint}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Color swatches (only for Pen / Highlighter) */}
      {!isPrivacyBrush ? (
        <div className="space-y-1.5">
          <span className="block text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">
            Brush color
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {DRAW_COLOR_SWATCHES.map((swatch) => {
              const active = color.toUpperCase() === swatch;
              return (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Set brush color ${swatch}`}
                  onClick={() => onColorChange(swatch)}
                  className={`h-8 w-8 rounded-full border-2 transition-transform active:scale-95 cursor-pointer ${
                    active
                      ? 'scale-110 border-rose-500 ring-2 ring-white dark:ring-slate-900'
                      : 'border-white/90 shadow-sm dark:border-white/25'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              );
            })}
            <label
              title="Custom brush color"
              className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-white/90 shadow-sm transition-transform hover:scale-105 active:scale-95 dark:border-white/30"
              style={{
                background:
                  'conic-gradient(from 0deg, #f43f5e, #f97316, #facc15, #22c55e, #38bdf8, #8b5cf6, #f43f5e)',
              }}
            >
              <span className="sr-only">Custom brush color</span>
              <span
                aria-hidden="true"
                className="pointer-events-none h-2.5 w-2.5 rounded-full border border-white/90 shadow-sm"
                style={{ backgroundColor: color }}
              />
              <input
                type="color"
                value={color}
                onChange={(e) => onColorChange(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>
      ) : (
        <p className="rounded-xl bg-rose-500/[0.10] px-3 py-2.5 text-xs leading-relaxed text-rose-900 dark:bg-rose-500/[0.18] dark:text-rose-200">
          Swipe directly over phone numbers, ID details, or faces to permanently hide them in the exported image.
        </p>
      )}

      {/* Brush size slider */}
      <div className="space-y-1.5 touch-pan-y">
        <div className="flex items-center justify-between">
          <label
            htmlFor="brush-size-slider"
            className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100"
          >
            Brush size
          </label>
          <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums dark:text-slate-200">
            {sizePercent}%
          </span>
        </div>
        <input
          id="brush-size-slider"
          type="range"
          min={1}
          max={14}
          step={0.5}
          value={brushSize * 100}
          onChange={(e) => onBrushSizeChange(Number(e.target.value) / 100)}
          className="photo-slider photo-slider-emerald w-full cursor-pointer touch-pan-y"
          style={{
            background: 'linear-gradient(90deg, #cbd5e1 0%, #34d399 55%, #059669 100%)',
          }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <button
          type="button"
          onClick={onUndoStroke}
          disabled={strokeCount === 0}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200/85 bg-white/75 px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/12 dark:bg-white/[0.07] dark:text-white dark:hover:bg-white/[0.14] cursor-pointer"
        >
          <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Undo Mark</span>
        </button>
        <button
          type="button"
          onClick={onClearStrokes}
          disabled={strokeCount === 0}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200/85 bg-white/75 px-3 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/12 dark:bg-white/[0.07] dark:text-rose-400 dark:hover:bg-rose-500/15 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Clear Marks</span>
        </button>
      </div>
    </div>
  );
}
