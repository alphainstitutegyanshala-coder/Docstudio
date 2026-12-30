import { ArrowLeft, Heart, Layers, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import type { ThemeMode } from '../hooks/useTheme';
import { SupportUpiModal } from './SupportUpiModal';

interface AppHeaderProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  showBackButton: boolean;
  onBackToStudio: () => void;
}

export function AppHeader({
  theme,
  onToggleTheme,
  showBackButton,
  onBackToStudio,
}: AppHeaderProps) {
  const isDark = theme === 'dark';
  const [supportOpen, setSupportOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-30 h-[58px] w-full border-b border-white/75 dark:border-white/[0.12]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-white/88 backdrop-blur-xl dark:bg-[#080A1C]/90"
        />
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-2 px-3.5 sm:gap-4 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            {showBackButton ? (
              <button
                type="button"
                onClick={onBackToStudio}
                className="inline-flex h-[38px] sm:h-[42px] items-center justify-center gap-1.5 sm:gap-2 rounded-2xl border border-white/80 bg-white/75 px-3 sm:px-3.5 text-xs sm:text-sm font-semibold text-slate-900 shadow-sm transition-all duration-150 hover:bg-white active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-white/15 dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.14] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="h-[16px] w-[16px] sm:h-[17px] sm:w-[17px]" aria-hidden="true" />
                <span>Back</span>
                <span className="hidden sm:inline">to Studio</span>
              </button>
            ) : (
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-[18px] sm:text-[20px] font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 rounded-xl px-1 -ml-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:text-white"
              >
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-violet-600 to-fuchsia-500 text-white shadow-md shadow-violet-600/35"
                >
                  <Layers className="h-[16px] w-[16px]" strokeWidth={2.4} />
                </span>
                <span>DocStudio</span>
              </a>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="header-support-btn"
              onClick={() => setSupportOpen(true)}
              aria-label="Support us via UPI"
              className="inline-flex h-[38px] sm:h-[42px] items-center justify-center gap-1.5 rounded-full border border-rose-200/90 bg-white/80 px-2.5 sm:px-3.5 text-xs sm:text-sm font-semibold text-rose-700 shadow-sm transition-all duration-150 hover:bg-rose-50 hover:border-rose-300 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:border-rose-400/30 dark:bg-rose-500/[0.14] dark:text-rose-200 dark:hover:bg-rose-500/[0.22] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Heart className="h-[14px] w-[14px] sm:h-[15px] sm:w-[15px] fill-rose-500 text-rose-500 dark:fill-rose-400 dark:text-rose-400" aria-hidden="true" />
              <span>Support us</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={isDark}
              className="inline-flex h-[38px] w-[38px] sm:h-[42px] sm:w-auto sm:min-w-[44px] items-center justify-center gap-2 rounded-2xl border border-white/80 bg-white/75 sm:px-3.5 text-sm font-semibold text-slate-800 shadow-sm transition-all duration-150 hover:bg-white active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-100 dark:hover:bg-white/[0.14] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? (
                <>
                  <Sun className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px] text-amber-300" aria-hidden="true" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px] text-violet-600" aria-hidden="true" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <SupportUpiModal open={supportOpen} onClose={() => setSupportOpen(false)} />
    </>
  );
}
