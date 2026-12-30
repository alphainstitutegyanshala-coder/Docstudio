import {
  Camera,
  Check,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Timer,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ScanDocMode } from '../../utils/scanEnhancer';

interface TorchTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

interface TorchConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
}

interface PolicyLike {
  allowsFeature?: (feature: string) => boolean;
}

interface DocumentWithPolicy extends Document {
  permissionsPolicy?: PolicyLike;
  featurePolicy?: PolicyLike;
}

interface LiveCameraModalProps {
  open: boolean;
  pageCount: number;
  docMode?: ScanDocMode;
  stepLabel?: string;
  onClose: () => void;
  onCapture: (file: File) => void;
  onOpenPhoneCamera: () => void;
  onOpenGallery: () => void;
}

type CameraStatus = 'starting' | 'ready' | 'review' | 'error';

const CONSTRAINT_ATTEMPTS: MediaStreamConstraints[] = [
  {
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
    audio: false,
  },
  {
    video: {
      facingMode: 'environment',
    },
    audio: false,
  },
  {
    video: true,
    audio: false,
  },
];

async function diagnoseCameraEnvironment(): Promise<{
  policyBlocked: boolean;
  permissionState: string;
  inIframe: boolean;
}> {
  let policyBlocked = false;
  let permissionState = 'unknown';
  let inIframe = false;

  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }

  try {
    const doc = document as DocumentWithPolicy;
    const policy = doc.permissionsPolicy ?? doc.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      if (policy.allowsFeature('camera') === false) {
        policyBlocked = true;
      }
    }
  } catch {
    // Ignore policy query failures
  }

  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const result = await navigator.permissions.query({ name: 'camera' as PermissionName });
      permissionState = result.state;
    }
  } catch {
    // Safari/older browsers throw for 'camera' permission query
  }

  return { policyBlocked, permissionState, inIframe };
}

function describeCameraFailure(
  err: unknown,
  diag: { policyBlocked: boolean; permissionState: string; inIframe: boolean }
): { headline: string; detail: string; reasonCode: string } {
  const errName =
    err && typeof err === 'object' && 'name' in err && typeof err.name === 'string'
      ? err.name
      : 'UnknownError';
  const errMsg = err instanceof Error ? err.message : String(err ?? '');

  if (diag.policyBlocked || errMsg.toLowerCase().includes('permissions policy')) {
    return {
      headline: 'Live camera is blocked by preview frame policy.',
      detail: 'Use Phone Camera or Gallery below to add pages seamlessly.',
      reasonCode: `iframe policy blocked (${errName})`,
    };
  }

  if (errName === 'NotAllowedError' || errName === 'SecurityError' || diag.permissionState === 'denied') {
    return {
      headline: 'Camera access was denied or blocked.',
      detail: 'Allow camera permission in your browser settings, retry, or use Phone Camera below.',
      reasonCode: `${errName} · permission: ${diag.permissionState}`,
    };
  }

  if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
    return {
      headline: 'No camera was detected on this device.',
      detail: 'You can add pages directly using Phone Camera or from your gallery.',
      reasonCode: errName,
    };
  }

  if (errName === 'NotReadableError' || errName === 'TrackStartError') {
    return {
      headline: 'Camera is busy or locked by another app.',
      detail: 'Close other camera apps, then tap Retry Camera or use Phone Camera below.',
      reasonCode: errName,
    };
  }

  if (errName === 'OverconstrainedError') {
    return {
      headline: 'Camera resolution constraints were not supported.',
      detail: 'Tap Retry Camera or switch to Phone Camera below.',
      reasonCode: errName,
    };
  }

  return {
    headline: 'Could not start the live camera preview.',
    detail: 'Retry or add pages using Phone Camera or Gallery below.',
    reasonCode: errMsg ? `${errName}: ${errMsg.slice(0, 90)}` : errName,
  };
}

function getGuideFrameClass(docMode: ScanDocMode): string {
  if (docMode === 'aadhaar' || docMode === 'pan') {
    return 'w-[86%] max-w-md aspect-[85.6/53.98]';
  }
  if (docMode === 'passbook') {
    return 'w-[92%] max-w-lg aspect-[1.85/1]';
  }
  return 'inset-6 sm:inset-10 w-auto h-auto';
}

function getGuideLabel(docMode: ScanDocMode): string {
  if (docMode === 'aadhaar') return 'Align Aadhaar card inside frame';
  if (docMode === 'pan') return 'Align PAN card inside frame';
  if (docMode === 'passbook') return 'Align passbook page horizontally';
  return 'Align document inside frame';
}

export function LiveCameraModal({
  open,
  pageCount,
  docMode = 'a4',
  stepLabel,
  onClose,
  onCapture,
  onOpenPhoneCamera,
  onOpenGallery,
}: LiveCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const attemptIdRef = useRef(0);

  // Persistent flash/torch preference across captures, retries & Front->Back transitions
  const torchDesiredRef = useRef(false);
  const [torchDesired, setTorchDesired] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  // Optional steady-frame auto-capture toggle
  const [autoCapture, setAutoCapture] = useState(false);
  const [autoCountdown, setAutoCountdown] = useState<number | null>(null);
  const [steadyHint, setSteadyHint] = useState<string | null>(null);
  const prevFrameRef = useRef<Uint8Array | null>(null);
  const steadyTicksRef = useRef(0);

  // Review screen state (inspect clarity + zoom + Retake / Keep & Edit)
  const [status, setStatus] = useState<CameraStatus>('starting');
  const [errorInfo, setErrorInfo] = useState<{
    headline: string;
    detail: string;
    reasonCode: string;
    inIframe: boolean;
  } | null>(null);
  const [flashPulse, setFlashPulse] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [reviewZoom, setReviewZoom] = useState(1);

  const revokePendingPreview = useCallback(() => {
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPendingFile(null);
    setReviewZoom(1);
  }, []);

  const stopStream = useCallback((resetDesiredTorch = false) => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // Ignore
      }
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setAutoCountdown(null);
    setSteadyHint(null);
    prevFrameRef.current = null;
    steadyTicksRef.current = 0;

    if (resetDesiredTorch) {
      torchDesiredRef.current = false;
      setTorchDesired(false);
    }
  }, []);

  const startCamera = useCallback(async () => {
    const myAttempt = ++attemptIdRef.current;
    stopStream(false);
    setStatus('starting');
    setErrorInfo(null);

    const diag = await diagnoseCameraEnvironment();
    if (attemptIdRef.current !== myAttempt) return;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('error');
      setErrorInfo({
        headline: 'Live camera API is unavailable in this browser.',
        detail: 'Use Phone Camera or Gallery below to capture your notes.',
        reasonCode: diag.policyBlocked
          ? 'iframe policy blocked'
          : 'mediaDevices.getUserMedia unavailable',
        inIframe: diag.inIframe,
      });
      return;
    }

    let acquired: MediaStream | null = null;
    let lastError: unknown = null;

    for (const constraints of CONSTRAINT_ATTEMPTS) {
      try {
        const candidate = await navigator.mediaDevices.getUserMedia(constraints);
        if (attemptIdRef.current !== myAttempt) {
          candidate.getTracks().forEach((t) => t.stop());
          return;
        }
        acquired = candidate;
        break;
      } catch (err) {
        lastError = err;
        const name =
          err && typeof err === 'object' && 'name' in err && typeof err.name === 'string'
            ? err.name
            : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          break;
        }
      }
    }

    if (!acquired) {
      if (attemptIdRef.current !== myAttempt) return;
      const described = describeCameraFailure(lastError, diag);
      setStatus('error');
      setErrorInfo({
        ...described,
        inIframe: diag.inIframe,
      });
      return;
    }

    streamRef.current = acquired;
    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.srcObject = acquired;
      try {
        await videoEl.play();
      } catch {
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          videoEl.addEventListener('loadedmetadata', done, { once: true });
          window.setTimeout(done, 800);
        });
        try {
          await videoEl.play();
        } catch (playErr) {
          if (attemptIdRef.current !== myAttempt) return;
          stopStream(false);
          const described = describeCameraFailure(playErr, diag);
          setStatus('error');
          setErrorInfo({ ...described, inIframe: diag.inIframe });
          return;
        }
      }
    }

    if (attemptIdRef.current !== myAttempt) {
      stopStream(false);
      return;
    }

    const videoTrack = acquired.getVideoTracks()[0];
    if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
      try {
        const caps = videoTrack.getCapabilities() as TorchTrackCapabilities;
        const supported = Boolean(caps?.torch);
        setTorchSupported(supported);
        // Re-apply persistent flash preference automatically across captures, retries & Front->Back transitions
        if (supported && torchDesiredRef.current) {
          try {
            await videoTrack.applyConstraints({
              advanced: [{ torch: true } as TorchConstraintSet],
            });
            setTorchOn(true);
          } catch {
            setTorchOn(false);
          }
        }
      } catch {
        setTorchSupported(false);
      }
    }

    setStatus('ready');
  }, [stopStream]);

  useEffect(() => {
    if (!open) {
      attemptIdRef.current += 1;
      stopStream(true);
      revokePendingPreview();
      return;
    }

    revokePendingPreview();
    void startCamera();

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);

    return () => {
      attemptIdRef.current += 1;
      window.removeEventListener('keydown', handleKey);
      stopStream(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    torchDesiredRef.current = next;
    setTorchDesired(next);
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as TorchConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
      torchDesiredRef.current = false;
      setTorchDesired(false);
    }
  };

  const handleCaptureFrame = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl || status !== 'ready' || videoEl.videoWidth === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

    setFlashPulse(true);
    window.setTimeout(() => setFlashPulse(false), 160);

    // Stop camera tracks cleanly after capture (torchDesiredRef stays preserved!)
    stopStream(false);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          void startCamera();
          return;
        }
        const file = new File([blob], `scan-page-${pageCount + 1}-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        const previewUrl = URL.createObjectURL(blob);
        setPendingFile(file);
        setPendingPreviewUrl(previewUrl);
        setReviewZoom(1);
        setStatus('review');
      },
      'image/jpeg',
      0.94
    );
  }, [pageCount, startCamera, status, stopStream]);

  // Optional steady-frame Auto-Capture countdown detector
  useEffect(() => {
    if (!open || !autoCapture || status !== 'ready') {
      setAutoCountdown(null);
      setSteadyHint(null);
      prevFrameRef.current = null;
      steadyTicksRef.current = 0;
      return;
    }

    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 48;
    probeCanvas.height = 36;
    const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!probeCtx) return;

    const interval = window.setInterval(() => {
      const videoEl = videoRef.current;
      if (!videoEl || videoEl.videoWidth === 0) return;

      probeCtx.drawImage(videoEl, 0, 0, 48, 36);
      const data = probeCtx.getImageData(0, 0, 48, 36).data;
      const sample = new Uint8Array(48 * 36);
      for (let i = 0; i < sample.length; i += 1) {
        const p = i * 4;
        sample[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
      }

      const prev = prevFrameRef.current;
      prevFrameRef.current = sample;
      if (!prev) {
        setSteadyHint('Hold steady…');
        return;
      }

      let diffSum = 0;
      for (let i = 0; i < sample.length; i += 1) {
        diffSum += Math.abs(sample[i] - prev[i]);
      }
      const meanDiff = diffSum / sample.length;

      // Threshold tuned for subtle handheld stillness without false triggers on movement
      if (meanDiff < 7.5) {
        steadyTicksRef.current += 1;
        if (steadyTicksRef.current >= 11) {
          setAutoCountdown(null);
          setSteadyHint(null);
          steadyTicksRef.current = 0;
          handleCaptureFrame();
        } else if (steadyTicksRef.current >= 2) {
          const remaining = Math.max(1, Math.ceil((11 - steadyTicksRef.current) / 3));
          setAutoCountdown(remaining);
          setSteadyHint('Hold steady…');
        }
      } else {
        steadyTicksRef.current = 0;
        setAutoCountdown(null);
        setSteadyHint('Move slightly less to auto-capture');
      }
    }, 260);

    return () => {
      window.clearInterval(interval);
    };
  }, [autoCapture, handleCaptureFrame, open, status]);

  const handleRetake = () => {
    revokePendingPreview();
    void startCamera();
  };

  const handleKeepAndEdit = () => {
    if (!pendingFile) return;
    const file = pendingFile;
    revokePendingPreview();
    onCapture(file);
  };

  if (!open || typeof document === 'undefined') return null;

  const isGuideCentered = docMode === 'aadhaar' || docMode === 'pan' || docMode === 'passbook';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="In-app document scanner camera"
      data-testid="ocr-live-camera-modal"
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950 text-white"
    >
      {/* Top Bar */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-slate-950/95 px-3 sm:px-4">
        <button
          type="button"
          onClick={onClose}
          data-testid="ocr-camera-close"
          className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2.5 text-xs font-bold text-white cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Close</span>
        </button>

        <div className="min-w-0 text-center">
          <div className="truncate text-sm font-bold leading-tight">
            {stepLabel || 'Document Camera'}
          </div>
          <div className="truncate text-[10.5px] text-slate-400">
            {status === 'review'
              ? 'Zoom to inspect clarity before keeping'
              : pageCount === 0
                ? getGuideLabel(docMode)
                : `${pageCount} page${pageCount === 1 ? '' : 's'} scanned`}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Optional Auto-Capture Toggle */}
          <button
            type="button"
            onClick={() => setAutoCapture((v) => !v)}
            aria-pressed={autoCapture}
            aria-label={autoCapture ? 'Disable auto-capture' : 'Enable auto-capture'}
            data-testid="ocr-camera-auto-toggle"
            className={`inline-flex h-9 items-center gap-1 rounded-xl border px-2 text-[11px] font-bold transition-colors cursor-pointer ${
              autoCapture
                ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
                : 'border-white/15 bg-white/10 text-slate-200'
            }`}
          >
            <Timer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Auto</span>
          </button>

          {/* Persistent Flash / Torch */}
          <button
            type="button"
            onClick={() => void handleToggleTorch()}
            disabled={!torchSupported || status !== 'ready'}
            aria-label={torchOn ? 'Turn off flash' : 'Turn on flash'}
            aria-pressed={torchDesired}
            data-testid="ocr-camera-torch"
            className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer disabled:opacity-35 ${
              torchOn || torchDesired
                ? 'border-amber-400 bg-amber-500/25 text-amber-300'
                : 'border-white/15 bg-white/10 text-white'
            }`}
          >
            {torchOn ? <Flashlight className="h-4 w-4" /> : <FlashlightOff className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`h-full w-full object-contain ${status === 'ready' ? 'opacity-100' : 'opacity-0'}`}
        />

        {/* Mode-matched Framing Guide */}
        {status === 'ready' ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`${
                isGuideCentered ? 'relative' : 'absolute'
              } ${getGuideFrameClass(docMode)} rounded-2xl border border-white/35 shadow-[0_0_0_9999px_rgba(2,6,23,0.32)]`}
            >
              <span className="absolute -left-px -top-px h-7 w-7 rounded-tl-2xl border-l-4 border-t-4 border-fuchsia-400" />
              <span className="absolute -right-px -top-px h-7 w-7 rounded-tr-2xl border-r-4 border-t-4 border-fuchsia-400" />
              <span className="absolute -bottom-px -left-px h-7 w-7 rounded-bl-2xl border-b-4 border-l-4 border-fuchsia-400" />
              <span className="absolute -bottom-px -right-px h-7 w-7 rounded-br-2xl border-b-4 border-r-4 border-fuchsia-400" />

              {autoCapture && autoCountdown !== null ? (
                <div
                  data-testid="ocr-camera-countdown"
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <div className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-emerald-400 bg-slate-950/70 text-4xl font-extrabold text-emerald-300 shadow-2xl">
                    {autoCountdown}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Subtle persistent Torch / Auto-capture status pill */}
            {(autoCapture && steadyHint) || torchDesired ? (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2">
                {torchDesired ? (
                  <span className="rounded-full bg-amber-500/25 border border-amber-400/50 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-200">
                    Flash ON
                  </span>
                ) : null}
                {autoCapture && steadyHint ? (
                  <span className="rounded-full bg-emerald-500/25 border border-emerald-400/50 px-3 py-0.5 text-[10.5px] font-bold text-emerald-200">
                    {steadyHint}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Shutter Flash Feedback */}
        {flashPulse ? (
          <div className="pointer-events-none absolute inset-0 bg-white/55 transition-opacity" />
        ) : null}

        {/* Starting State */}
        {status === 'starting' ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <Camera className="h-10 w-10 text-fuchsia-400 animate-pulse" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-200">Starting live camera…</p>
          </div>
        ) : null}

        {/* Review Screen: Zoom/Inspect Clarity + Retake / Keep & Edit */}
        {status === 'review' && pendingPreviewUrl ? (
          <div
            data-testid="ocr-camera-review"
            className="absolute inset-0 flex flex-col bg-slate-950"
          >
            <div className="flex-1 overflow-auto flex items-center justify-center p-4">
              <img
                src={pendingPreviewUrl}
                alt="Captured scan review"
                style={{
                  transform: `scale(${reviewZoom})`,
                  transformOrigin: 'center center',
                }}
                className="max-h-full max-w-full rounded-xl object-contain transition-transform duration-150 shadow-2xl"
              />
            </div>

            {/* Zoom Bar */}
            <div className="flex items-center justify-center gap-2 pb-2">
              <button
                type="button"
                aria-label="Zoom out"
                disabled={reviewZoom <= 1}
                onClick={() => setReviewZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white disabled:opacity-35 cursor-pointer"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="min-w-[46px] text-center font-mono text-xs font-bold text-slate-200">
                {reviewZoom.toFixed(1)}×
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                disabled={reviewZoom >= 3}
                onClick={() => setReviewZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white disabled:opacity-35 cursor-pointer"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : null}

        {/* Diagnostic Error + 3 Reliable Fallbacks */}
        {status === 'error' && errorInfo ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center overflow-y-auto px-5 py-6 text-center">
            <div className="flex w-full max-w-sm flex-col items-center gap-3.5">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-rose-300">
                <Camera className="h-7 w-7" aria-hidden="true" />
              </div>

              <div className="space-y-1">
                <p className="text-base font-bold text-white">Camera Unavailable</p>
                <p className="text-xs font-medium leading-relaxed text-slate-200">
                  {errorInfo.headline} {errorInfo.detail}
                </p>
                <p
                  data-testid="ocr-camera-reason"
                  className="pt-1 font-mono text-[10.5px] text-slate-400"
                >
                  Reason: {errorInfo.reasonCode}
                </p>
              </div>

              <div className="mt-1 flex w-full flex-col gap-2.5">
                <button
                  type="button"
                  data-testid="ocr-camera-retry"
                  onClick={() => void startCamera()}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 text-sm font-bold text-white hover:bg-white/15 cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4 text-fuchsia-300" aria-hidden="true" />
                  Retry Camera
                </button>

                <button
                  type="button"
                  data-testid="ocr-camera-native"
                  onClick={() => {
                    onClose();
                    onOpenPhoneCamera();
                  }}
                  className="studio-purple-rose-btn inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-white cursor-pointer"
                >
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  Open Phone Camera
                </button>

                <button
                  type="button"
                  data-testid="ocr-camera-gallery-fallback"
                  onClick={() => {
                    onClose();
                    onOpenGallery();
                  }}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-rose-400/35 bg-rose-500/15 px-4 text-sm font-bold text-rose-100 hover:bg-rose-500/25 cursor-pointer"
                >
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  Choose from Gallery
                </button>
              </div>

              {errorInfo.inIframe ? (
                <p
                  data-testid="ocr-camera-iframe-tip"
                  className="pt-1 text-[10.5px] leading-relaxed text-slate-400"
                >
                  Tip: Inside an embedded preview frame, browsers often restrict live camera access.
                  Allow Camera in browser site settings or open the standalone app link in a
                  separate browser tab.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Bottom Action Bar */}
      {status === 'review' ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-slate-950/95 px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            data-testid="ocr-camera-retake"
            onClick={handleRetake}
            className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 text-sm font-bold text-white cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Retake
          </button>

          <button
            type="button"
            data-testid="ocr-camera-keep"
            onClick={handleKeepAndEdit}
            className="studio-purple-rose-btn inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-white cursor-pointer"
          >
            <Check className="h-4.5 w-4.5" aria-hidden="true" />
            Keep &amp; Edit
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center justify-between gap-4 border-t border-white/10 bg-slate-950/95 px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenGallery();
            }}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 text-xs font-bold text-white cursor-pointer"
          >
            <ImagePlus className="h-4 w-4 text-rose-300" aria-hidden="true" />
            Gallery
          </button>

          <button
            type="button"
            disabled={status !== 'ready'}
            aria-label="Capture page"
            data-testid="ocr-camera-shutter"
            onClick={handleCaptureFrame}
            className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-gradient-to-br from-purple-600 to-rose-500 shadow-lg shadow-rose-500/40 active:scale-95 transition-transform disabled:opacity-35 cursor-pointer"
          >
            <span className="h-11 w-11 rounded-full bg-white/95" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 min-w-[78px] items-center justify-center rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white cursor-pointer"
          >
            {pageCount > 0 ? `Done (${pageCount})` : 'Cancel'}
          </button>
        </div>
      )}
    </div>,
    document.body
  );
}
