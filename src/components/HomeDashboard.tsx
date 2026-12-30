import { ArrowRight } from 'lucide-react';
import type { ToolDefinition, ToolId } from '../tools/types';

interface HomeDashboardProps {
  tools: readonly ToolDefinition[];
  onSelectTool: (id: ToolId) => void;
}

export function HomeDashboard({ tools, onSelectTool }: HomeDashboardProps) {
  return (
    <section
      aria-labelledby="studio-home-heading"
      className="mx-auto flex w-full max-w-5xl flex-col gap-4 sm:gap-6 py-1 sm:py-2"
    >
      <div className="space-y-1.5 sm:space-y-2 text-center sm:text-left">
        <h1
          id="studio-home-heading"
          className="font-display text-[26px] sm:text-[38px] font-extrabold leading-[1.12] tracking-tight text-slate-900 dark:text-white"
          style={{ textWrap: 'balance' }}
        >
          Your creative{' '}
          <span className="bg-gradient-to-r from-blue-600 via-violet-600 to-rose-500 bg-clip-text text-transparent dark:from-cyan-300 dark:via-violet-300 dark:to-pink-300">
            document studio
          </span>
        </h1>
        <p className="mx-auto sm:mx-0 max-w-2xl text-[13px] sm:text-[15px] leading-snug sm:leading-relaxed text-slate-700 dark:text-slate-200/90">
          Compact A4 PDFs, format converter, high-res compressor, photo & passport studio, A4 writer, and handwriting scanner.
        </p>
      </div>

      {/* Compact vibrant 2-column grid on BOTH mobile and desktop */}
      <div
        data-testid="home-tool-grid"
        className="grid grid-cols-2 gap-3 sm:gap-4"
      >
        {tools.map((tool, index) => {
          const Icon = tool.icon;
          const isOddTrailing = tools.length % 2 === 1 && index === tools.length - 1;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              className={`tool-card-tint ${tool.cardSurfaceClass} ${tool.cardHoverClass} group relative flex flex-col justify-between overflow-hidden rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 text-left transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#060714] cursor-pointer ${
                isOddTrailing
                  ? 'col-span-2 min-h-[104px] flex-row items-center gap-3.5 sm:min-h-[118px] sm:gap-5'
                  : 'min-h-[140px] sm:min-h-[154px]'
              }`}
            >
              {/* Soft internal glow orb */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute -right-10 -top-10 h-28 w-28 sm:h-36 sm:w-36 rounded-full opacity-28 blur-2xl transition-opacity duration-200 group-hover:opacity-45 dark:opacity-35 dark:group-hover:opacity-55 bg-gradient-to-br ${tool.gradientClass}`}
              />

              {isOddTrailing ? (
                <>
                  <div className="relative flex items-center gap-3.5 sm:gap-4 min-w-0">
                    <div
                      className={`flex h-11 w-11 sm:h-13 sm:w-13 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-gradient-to-br text-white shadow-lg transition-transform duration-200 group-hover:scale-105 ${tool.gradientClass} ${tool.iconShadowClass}`}
                    >
                      <Icon className="h-[21px] w-[21px] sm:h-[24px] sm:w-[24px]" strokeWidth={2.2} aria-hidden="true" />
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <h2 className="font-display text-[15px] sm:text-[20px] font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white">
                        {tool.label}
                      </h2>
                      <p className="text-[11.5px] sm:text-[13.5px] leading-snug text-slate-700 dark:text-slate-200/90 line-clamp-2">
                        {tool.description}
                      </p>
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className="relative inline-flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-slate-800 shadow-sm transition-all duration-200 group-hover:translate-x-0.5 group-hover:bg-white dark:bg-white/[0.12] dark:text-white dark:group-hover:bg-white/[0.22]"
                  >
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </>
              ) : (
                <>
                  <div className="relative flex items-start justify-between gap-2">
                    <div
                      className={`flex h-10 w-10 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-gradient-to-br text-white shadow-lg transition-transform duration-200 group-hover:scale-105 ${tool.gradientClass} ${tool.iconShadowClass}`}
                    >
                      <Icon className="h-5 w-5 sm:h-[23px] sm:w-[23px]" strokeWidth={2.2} aria-hidden="true" />
                    </div>

                    <span
                      aria-hidden="true"
                      className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full bg-white/80 text-slate-800 shadow-sm transition-all duration-200 group-hover:translate-x-0.5 group-hover:bg-white dark:bg-white/[0.12] dark:text-white dark:group-hover:bg-white/[0.22]"
                    >
                      <ArrowRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </span>
                  </div>

                  <div className="relative mt-3 sm:mt-4 space-y-0.5 sm:space-y-1">
                    <h2 className="font-display text-[14.5px] sm:text-[18.5px] font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white">
                      {tool.label}
                    </h2>
                    <p className="text-[11px] sm:text-[13px] leading-snug text-slate-700 dark:text-slate-200/90 line-clamp-2 sm:line-clamp-none">
                      {tool.description}
                    </p>
                  </div>
                </>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
