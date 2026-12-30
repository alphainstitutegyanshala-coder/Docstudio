import { Check, Copy, ExternalLink, Heart, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const PAYEE_NAME = 'KRISHN GOPAL GUPTA';
const UPI_ID = '6392094478@axl';
const PRESET_AMOUNTS = [10, 29, 50] as const;

type AmountChoice = null | 10 | 29 | 50 | 'custom';

function buildUpiIntentUrl(amount: number | null): string {
  const base = `upi://pay?pa=${UPI_ID}&pn=${encodeURIComponent(PAYEE_NAME)}&cu=INR`;
  if (amount !== null && Number.isFinite(amount) && amount > 0) {
    const cleanAmount = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
    return `${base}&am=${cleanAmount}`;
  }
  return base;
}

interface SupportUpiModalProps {
  open: boolean;
  onClose: () => void;
}

export function SupportUpiModal({ open, onClose }: SupportUpiModalProps) {
  const [choice, setChoice] = useState<AmountChoice>(null);
  const [customValue, setCustomValue] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const activeAmount = useMemo<number | null>(() => {
    if (choice === 'custom') {
      const parsed = Number(customValue.trim());
      return Number.isFinite(parsed) && parsed > 0 ? Math.min(100000, parsed) : null;
    }
    return choice;
  }, [choice, customValue]);

  const upiLink = useMemo(() => buildUpiIntentUrl(activeAmount), [activeAmount]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    QRCode.toDataURL(upiLink, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#111326',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [open, upiLink]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyUpi = async () => {
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(UPI_ID);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = UPI_ID;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-modal-title"
      data-testid="support-upi-modal"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/65"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[360px] max-h-[92dvh] overflow-y-auto rounded-3xl border border-white/80 bg-white p-5 shadow-2xl dark:border-white/15 dark:bg-[#10142C] text-slate-900 dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close support dialog"
          data-testid="support-modal-close"
          className="absolute right-3.5 top-3.5 inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/20 cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Header */}
        <div className="pr-8 flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-600 text-white shadow-md shadow-rose-500/30">
            <Heart className="h-4.5 w-4.5 fill-white" aria-hidden="true" />
          </span>
          <div>
            <h2
              id="support-modal-title"
              className="font-display text-base font-bold leading-tight text-slate-900 dark:text-white"
            >
              Support DocStudio
            </h2>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-300">
              Help keep all tools free &amp; fast
            </p>
          </div>
        </div>

        {/* Crisp White QR Card */}
        <div className="mt-4 flex flex-col items-center rounded-2xl border border-slate-200/90 bg-white p-4 shadow-md">
          <div className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-violet-700">
            <span className="h-2 w-2 rounded-full bg-violet-600" aria-hidden="true" />
            PhonePe · GPay · Paytm
          </div>

          <div className="flex h-[188px] w-[188px] items-center justify-center rounded-xl bg-white p-1.5 ring-1 ring-slate-200/80">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`UPI QR code for ${PAYEE_NAME} (${UPI_ID})`}
                data-testid="support-qr-image"
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="h-full w-full animate-pulse rounded-lg bg-slate-100" />
            )}
          </div>

          <p className="mt-2.5 text-center text-[11.5px] font-semibold text-slate-600">
            Scan with PhonePe / GPay / Paytm
          </p>
        </div>

        {/* Payee Details + Copy UPI ID */}
        <div className="mt-3.5 rounded-2xl border border-slate-200/85 bg-slate-50/90 px-3.5 py-2.5 dark:border-white/12 dark:bg-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Payee Name
              </div>
              <div
                data-testid="support-payee-name"
                className="truncate text-xs font-extrabold tracking-tight text-slate-900 dark:text-white"
              >
                {PAYEE_NAME}
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2 dark:border-white/10">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                UPI ID
              </div>
              <div
                data-testid="support-upi-id"
                className="truncate font-mono text-xs font-bold text-violet-700 dark:text-violet-300"
              >
                {UPI_ID}
              </div>
            </div>
            <button
              type="button"
              data-testid="support-copy-upi-btn"
              onClick={() => void handleCopyUpi()}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-bold transition-all cursor-pointer ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'border border-violet-300 bg-violet-50 text-violet-800 hover:bg-violet-100 dark:border-violet-400/40 dark:bg-violet-500/20 dark:text-violet-100 dark:hover:bg-violet-500/30'
              }`}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy UPI ID</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Optional Quick Amount Pills */}
        <div className="mt-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quick Amount (Optional)
            </span>
            {activeAmount !== null ? (
              <span className="font-mono text-[11px] font-bold text-rose-600 dark:text-rose-300">
                ₹{activeAmount}
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {PRESET_AMOUNTS.map((amt) => {
              const selected = choice === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  data-testid={`support-amt-${amt}`}
                  aria-pressed={selected}
                  onClick={() => setChoice((prev) => (prev === amt ? null : amt))}
                  className={`h-9 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    selected
                      ? 'border-rose-500 bg-gradient-to-r from-rose-500 to-fuchsia-600 text-white shadow-sm shadow-rose-500/25'
                      : 'border-slate-200 bg-white text-slate-800 hover:border-rose-300 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-100'
                  }`}
                >
                  ₹{amt}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="support-amt-custom"
              aria-pressed={choice === 'custom'}
              onClick={() => setChoice((prev) => (prev === 'custom' ? null : 'custom'))}
              className={`h-9 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                choice === 'custom'
                  ? 'border-rose-500 bg-gradient-to-r from-rose-500 to-fuchsia-600 text-white shadow-sm shadow-rose-500/25'
                  : 'border-slate-200 bg-white text-slate-800 hover:border-rose-300 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-100'
              }`}
            >
              Custom
            </button>
          </div>

          {choice === 'custom' ? (
            <div className="flex items-center rounded-xl border border-rose-300 bg-white px-3 dark:border-rose-400/45 dark:bg-slate-950/60">
              <span className="text-sm font-bold text-slate-500 dark:text-slate-400">₹</span>
              <input
                type="number"
                inputMode="decimal"
                min={1}
                max={100000}
                step="any"
                value={customValue}
                data-testid="support-custom-amount-input"
                onChange={(e) => setCustomValue(e.target.value)}
                placeholder="Enter amount"
                className="h-9 flex-1 bg-transparent pl-1.5 text-sm font-bold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none dark:text-white"
              />
            </div>
          ) : null}
        </div>

        {/* Direct UPI Intent Button */}
        <a
          href={upiLink}
          data-testid="support-pay-upi-link"
          className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-500 to-rose-500 px-4 text-sm font-bold text-white shadow-lg shadow-rose-500/30 transition-transform hover:brightness-105 active:scale-[0.98]"
        >
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          <span>
            {activeAmount !== null ? `Pay ₹${activeAmount} with UPI App` : 'Pay with UPI App'}
          </span>
        </a>
      </div>
    </div>,
    document.body
  );
}
