import { Plus, Trash2 } from 'lucide-react';
import {
  OVERLAY_FONTS,
  type OverlayFontId,
  type TextOverlay,
} from '../../utils/photoEditorState';

const TEXT_COLOR_SWATCHES = [
  '#FFFFFF',
  '#0F172A',
  '#F43F5E',
  '#F97316',
  '#FACC15',
  '#10B981',
  '#38BDF8',
  '#8B5CF6',
] as const;

interface TextWatermarkPanelProps {
  overlays: readonly TextOverlay[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onUpdateStart: () => void;
  onUpdateEnd: () => void;
  onUpdate: (id: string, patch: Partial<TextOverlay>, commit?: boolean) => void;
  onDelete: (id: string) => void;
}

export function TextWatermarkPanel({
  overlays,
  selectedId,
  onSelect,
  onAdd,
  onUpdateStart,
  onUpdateEnd,
  onUpdate,
  onDelete,
}: TextWatermarkPanelProps) {
  const selected = overlays.find((o) => o.id === selectedId) ?? overlays[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5 dark:border-white/[0.08]">
        <h2 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">
          Text & Watermark
        </h2>
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-rose-500 px-3 text-xs font-semibold text-white shadow-sm shadow-rose-500/30 transition-all hover:brightness-105 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add Text</span>
        </button>
      </div>

      {overlays.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300/90 bg-white/40 px-4 py-6 text-center dark:border-white/15 dark:bg-white/[0.04]">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            No text or watermark yet
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Tap Add Text to place a label or subtle watermark, then drag it anywhere on the photo.
          </p>
        </div>
      ) : (
        <>
          {/* Layer selector */}
          <div className="flex flex-wrap gap-1.5">
            {overlays.map((o, idx) => {
              const active = selected?.id === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onSelect(o.id)}
                  aria-pressed={active}
                  className={`max-w-[160px] truncate rounded-xl px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-br from-orange-500/20 to-pink-500/25 text-slate-950 ring-1 ring-rose-500/80 dark:text-white dark:ring-rose-400'
                      : 'bg-white/60 text-slate-700 hover:bg-white dark:bg-white/[0.06] dark:text-slate-200'
                  }`}
                >
                  {o.text.trim() || `Text ${idx + 1}`}
                </button>
              );
            })}
          </div>

          {selected ? (
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="overlay-text-input"
                    className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100"
                  >
                    Text content
                  </label>
                  <button
                    type="button"
                    onClick={() => onDelete(selected.id)}
                    aria-label="Delete selected text"
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
                <textarea
                  id="overlay-text-input"
                  rows={2}
                  value={selected.text}
                  onFocus={onUpdateStart}
                  onBlur={onUpdateEnd}
                  onChange={(e) => onUpdate(selected.id, { text: e.target.value }, false)}
                  placeholder="Enter watermark or label..."
                  className="w-full rounded-xl border border-slate-200/90 bg-white/80 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20 dark:border-white/15 dark:bg-slate-950/60 dark:text-white"
                />
              </div>

              {/* Font family */}
              <fieldset className="space-y-1.5">
                <legend className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">
                  Font style
                </legend>
                <div className="grid grid-cols-4 gap-1.5">
                  {OVERLAY_FONTS.map((font) => {
                    const active = selected.fontFamily === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() =>
                          onUpdate(
                            selected.id,
                            {
                              fontFamily: font.id as OverlayFontId,
                              bold: font.id === 'display',
                            },
                            true
                          )
                        }
                        aria-pressed={active}
                        className={`min-h-[38px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-gradient-to-br from-orange-500 to-rose-500 text-white shadow-sm'
                            : 'border border-slate-200/80 bg-white/70 text-slate-800 hover:bg-white dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-100'
                        }`}
                      >
                        {font.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Color swatches + picker */}
              <div className="space-y-1.5">
                <span className="block text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">
                  Color
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {TEXT_COLOR_SWATCHES.map((swatch) => {
                    const active = selected.color.toUpperCase() === swatch;
                    return (
                      <button
                        key={swatch}
                        type="button"
                        aria-label={`Set text color ${swatch}`}
                        onClick={() => onUpdate(selected.id, { color: swatch }, true)}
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
                    title="Custom text color"
                    className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-white/90 shadow-sm transition-transform hover:scale-105 active:scale-95 dark:border-white/30"
                    style={{
                      background:
                        'conic-gradient(from 0deg, #f43f5e, #f97316, #facc15, #22c55e, #38bdf8, #8b5cf6, #f43f5e)',
                    }}
                  >
                    <span className="sr-only">Custom text color</span>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none h-2.5 w-2.5 rounded-full border border-white/90 shadow-sm"
                      style={{ backgroundColor: selected.color }}
                    />
                    <input
                      type="color"
                      value={selected.color}
                      onFocus={onUpdateStart}
                      onBlur={onUpdateEnd}
                      onChange={(e) => onUpdate(selected.id, { color: e.target.value }, false)}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </label>
                </div>
              </div>

              {/* Size & Opacity sliders */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="overlay-size-slider"
                    className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100"
                  >
                    Size
                  </label>
                  <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                    {selected.size}%
                  </span>
                </div>
                <input
                  id="overlay-size-slider"
                  type="range"
                  min={2}
                  max={22}
                  step={1}
                  value={selected.size}
                  onPointerDown={onUpdateStart}
                  onPointerUp={onUpdateEnd}
                  onPointerCancel={onUpdateEnd}
                  onBlur={onUpdateEnd}
                  onChange={(e) =>
                    onUpdate(selected.id, { size: Number(e.target.value) }, false)
                  }
                  className="photo-slider photo-slider-pink w-full cursor-pointer touch-pan-y"
                  style={{
                    background: 'linear-gradient(90deg, #e2e8f0 0%, #f472b6 55%, #ec4899 100%)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="overlay-opacity-slider"
                    className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100"
                  >
                    Opacity
                  </label>
                  <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                    {Math.round(selected.opacity * 100)}%
                  </span>
                </div>
                <input
                  id="overlay-opacity-slider"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={Math.round(selected.opacity * 100)}
                  onPointerDown={onUpdateStart}
                  onPointerUp={onUpdateEnd}
                  onPointerCancel={onUpdateEnd}
                  onBlur={onUpdateEnd}
                  onChange={(e) =>
                    onUpdate(
                      selected.id,
                      { opacity: Number(e.target.value) / 100 },
                      false
                    )
                  }
                  className="photo-slider photo-slider-violet w-full cursor-pointer touch-pan-y"
                  style={{
                    background: 'linear-gradient(90deg, rgba(139,92,246,0.18) 0%, #8b5cf6 100%)',
                  }}
                />
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400">
                Drag text directly on the photo preview to reposition it.
              </p>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
