import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

interface BottomSheetProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  testId?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Mobile slide-up bottom sheet drawer (centered floating panel on desktop).
 * Dismisses on backdrop click or Escape key.
 */
export function BottomSheet({
  isOpen,
  title,
  subtitle,
  testId,
  onClose,
  children,
}: BottomSheetProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={testId}
    >
      <button
        type="button"
        aria-label={`Close ${title}`}
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px] cursor-pointer"
      />

      <div className="relative z-10 flex max-h-[78dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200/80 bg-white/98 text-slate-900 shadow-[0_-16px_48px_rgba(15,23,42,0.28)] dark:border-white/15 dark:bg-[#131731]/98 dark:text-white sm:max-w-lg sm:rounded-3xl sm:shadow-2xl">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-slate-300 dark:bg-white/25" />
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-2.5 dark:border-white/10 sm:px-5 sm:py-3.5">
          <div className="min-w-0">
            <h2 className="truncate font-display text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              {title}
            </h2>
            {subtitle ? (
              <p className="truncate text-[11.5px] text-slate-500 dark:text-slate-300">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-200 dark:hover:bg-white/[0.14] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-5">
          {children}
        </div>
      </div>
    </div>
  );
}
