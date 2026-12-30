export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  compact?: boolean;
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  compact = false,
}: SegmentedControlProps<T>) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
        {label}
      </legend>
      <div
        className="grid gap-1 rounded-2xl border border-slate-200/70 bg-slate-100/80 p-1 dark:border-white/[0.06] dark:bg-slate-950/60"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option) => {
          const isSelected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange(option.value)}
              aria-pressed={isSelected}
              className={`flex flex-col items-center justify-center rounded-xl px-2 text-center transition-all duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 cursor-pointer whitespace-nowrap ${
                compact ? 'min-h-[40px] py-1' : 'min-h-[44px] sm:min-h-[42px] py-1.5'
              } ${
                isSelected
                  ? 'bg-white text-slate-950 shadow-sm ring-1 ring-slate-200/80 dark:bg-gradient-to-br dark:from-slate-800 dark:to-slate-900 dark:text-white dark:ring-white/10'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <span className="text-[13px] font-semibold leading-tight">{option.label}</span>
              {option.hint ? (
                <span
                  className={`mt-0.5 text-[10.5px] leading-none font-mono tabular-nums ${
                    isSelected
                      ? 'text-blue-700 dark:text-blue-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {option.hint}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
