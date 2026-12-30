import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Equal,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { SegmentedControl, type SegmentedOption } from '../../components/SegmentedControl';
import {
  calculateSizeDelta,
  formatDisplayLabel,
  formatFileSize,
  formatLabelFromMime,
  formatToExtension,
  getOppositeImageFormat,
  isSupportedImageFile,
  sanitizeFileName,
  type OutputFileFormat,
} from '../../utils/docMath';
import {
  convertFileFormat,
  readImageFile,
  triggerBlobDownload,
  type LoadedImageItem,
} from '../../utils/imageIo';

const FORMAT_OPTIONS: readonly SegmentedOption<OutputFileFormat>[] = [
  { value: 'jpeg', label: 'JPG', hint: 'Compact' },
  { value: 'png', label: 'PNG', hint: 'Lossless' },
  { value: 'webp', label: 'WEBP', hint: 'Modern' },
  { value: 'pdf', label: 'PDF', hint: 'A4 page' },
];

export function ConverterTool() {
  const [sourceImage, setSourceImage] = useState<LoadedImageItem | null>(null);
  const [targetFormat, setTargetFormat] = useState<OutputFileFormat>('png');
  const [encodeQuality, setEncodeQuality] = useState(92);
  const [outputBaseName, setOutputBaseName] = useState('');
  const [convertedBlob, setConvertedBlob] = useState<Blob | null>(null);
  const [convertedPreviewUrl, setConvertedPreviewUrl] = useState<string | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const sourceRef = useRef<LoadedImageItem | null>(null);
  sourceRef.current = sourceImage;
  const convertedUrlRef = useRef<string | null>(null);
  convertedUrlRef.current = convertedPreviewUrl;

  useEffect(() => {
    return () => {
      if (sourceRef.current) {
        URL.revokeObjectURL(sourceRef.current.previewUrl);
      }
      if (convertedUrlRef.current) {
        URL.revokeObjectURL(convertedUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!sourceImage) {
      setConvertedBlob(null);
      setConvertedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    let cancelled = false;
    setIsConverting(true);
    setErrorMessage(null);

    const timer = window.setTimeout(async () => {
      try {
        const blob = await convertFileFormat(
          sourceImage,
          targetFormat,
          encodeQuality / 100
        );
        if (cancelled) {
          return;
        }
        setConvertedBlob(blob);
        if (targetFormat === 'pdf') {
          setConvertedPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return null;
          });
        } else {
          const nextUrl = URL.createObjectURL(blob);
          setConvertedPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
        }
      } catch (err) {
        if (!cancelled) {
          setConvertedBlob(null);
          setErrorMessage(
            err instanceof Error ? err.message : 'Conversion failed. Please try another image.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsConverting(false);
        }
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sourceImage, targetFormat, encodeQuality]);

  const handleFileSelected = async (files: File[]) => {
    setErrorMessage(null);
    setStatusMessage(null);

    const file = files[0];
    if (!file) {
      return;
    }
    if (!isSupportedImageFile(file)) {
      setErrorMessage('Please upload a JPG, PNG, or WEBP image file.');
      return;
    }

    try {
      const loaded = await readImageFile(file);
      if (sourceRef.current) {
        URL.revokeObjectURL(sourceRef.current.previewUrl);
      }
      setSourceImage(loaded);
      setTargetFormat(getOppositeImageFormat(loaded.mimeType, loaded.name));
      setOutputBaseName(loaded.name.replace(/\.[^./\\]+$/, ''));
    } catch {
      setErrorMessage('Could not read that image file. Please try another JPG, PNG, or WEBP.');
    }
  };

  const handleClear = () => {
    if (sourceImage) {
      URL.revokeObjectURL(sourceImage.previewUrl);
    }
    if (convertedPreviewUrl) {
      URL.revokeObjectURL(convertedPreviewUrl);
    }
    setSourceImage(null);
    setConvertedBlob(null);
    setConvertedPreviewUrl(null);
    setOutputBaseName('');
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleDownload = () => {
    if (!convertedBlob || !sourceImage) {
      return;
    }
    const ext = formatToExtension(targetFormat);
    const downloadName = sanitizeFileName(
      outputBaseName || sourceImage.name,
      'converted-file',
      ext
    );
    triggerBlobDownload(convertedBlob, downloadName);
    setStatusMessage(`Downloaded ${downloadName} (${formatFileSize(convertedBlob.size)}).`);
  };

  const originalFormat = sourceImage
    ? formatLabelFromMime(sourceImage.mimeType, sourceImage.name)
    : null;
  const outputExtension = formatToExtension(targetFormat);
  const outputLabel = formatDisplayLabel(targetFormat);
  const supportsQualitySlider = targetFormat === 'jpeg' || targetFormat === 'webp';
  const sizeDelta =
    sourceImage && convertedBlob
      ? calculateSizeDelta(sourceImage.size, convertedBlob.size)
      : null;

  return (
    <section aria-labelledby="converter-tool-heading" className="space-y-5">
      <div className="space-y-1">
        <h1
          id="converter-tool-heading"
          className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100"
        >
          Image Converter
        </h1>
        <p className="max-w-2xl text-sm sm:text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
          Convert any image to JPG, PNG, WEBP, or a lossless A4 PDF in your browser.
        </p>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-red-200/90 bg-red-50/90 px-4 py-3 text-sm text-red-800 backdrop-blur-md dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          <p className="leading-snug">{errorMessage}</p>
        </div>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-emerald-200/90 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-900 backdrop-blur-md dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <CheckCircle2 className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          <p className="leading-snug">{statusMessage}</p>
        </div>
      ) : null}

      {!sourceImage ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <Dropzone
              title="Upload a JPG, PNG, or WEBP image"
              subtitle="Pick any image from your device. Convert cleanly to JPG, PNG, WEBP, or A4 PDF."
              buttonLabel="Choose image"
              inputAriaLabel="Upload JPG, PNG, or WEBP image to convert"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              onFilesSelected={handleFileSelected}
            />
          </div>
          <div className="studio-card rounded-3xl p-6 lg:col-span-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Multi-format export
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Every conversion runs locally on your device with instant size comparison before you download.
              </p>
            </div>
            <div className="divide-y divide-slate-200/70 border-t border-slate-200/70 dark:divide-white/[0.06] dark:border-white/[0.06] text-sm">
              <div className="flex items-center justify-between py-2.5">
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">JPG</span>
                <span className="text-slate-600 dark:text-slate-400">Adjustable quality · White fill</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">PNG</span>
                <span className="text-slate-600 dark:text-slate-400">Lossless · Keeps transparency</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">WEBP</span>
                <span className="text-slate-600 dark:text-slate-400">Crisp detail · Compact web size</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">PDF</span>
                <span className="text-slate-600 dark:text-slate-400">Original bytes on A4 sheet</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Left column: Image preview + metadata */}
          <div className="space-y-4 lg:col-span-7">
            <div className="studio-card overflow-hidden rounded-3xl">
              <div className="checkerboard flex min-h-[250px] max-h-[430px] w-full items-center justify-center p-4 sm:p-6">
                {targetFormat === 'pdf' ? (
                  <div
                    className="relative flex w-full items-center justify-center overflow-hidden rounded-[6px] bg-white shadow-[0_12px_32px_rgba(15,23,42,0.16)] ring-1 ring-slate-200/90"
                    style={{
                      maxWidth: sourceImage.width > sourceImage.height ? '340px' : '240px',
                      aspectRatio:
                        sourceImage.width > sourceImage.height ? '297 / 210' : '210 / 297',
                    }}
                  >
                    <img
                      src={sourceImage.previewUrl}
                      alt={`A4 PDF preview of ${sourceImage.name}`}
                      className="h-full w-full object-contain"
                    />
                  </div>
                ) : (
                  <img
                    src={convertedPreviewUrl ?? sourceImage.previewUrl}
                    alt={`Preview of ${sourceImage.name}`}
                    className="max-h-[380px] w-auto rounded-lg object-contain shadow-md"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 px-4 py-3.5 sm:px-5 dark:border-white/[0.06]">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {sourceImage.name}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>{originalFormat}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {sourceImage.width} × {sourceImage.height} px
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatFileSize(sourceImage.size)}</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Remove image"
                  className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/90 text-red-600 transition-all hover:border-red-200 hover:bg-red-50 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 dark:border-white/10 dark:bg-slate-900/80 dark:text-red-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
              </div>
            </div>

            <Dropzone
              compact
              title="Replace image"
              subtitle="Choose a different JPG, PNG, or WEBP file"
              buttonLabel="Choose another"
              inputAriaLabel="Replace image for conversion"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              onFilesSelected={handleFileSelected}
            />
          </div>

          {/* Right column: Format options, size comparison, download */}
          <div className="studio-card space-y-4 rounded-3xl p-4 sm:p-5 lg:col-span-5 lg:sticky lg:top-[68px]">
            <SegmentedControl
              compact
              label="Output format"
              options={FORMAT_OPTIONS}
              value={targetFormat}
              onChange={(fmt) => {
                setStatusMessage(null);
                setTargetFormat(fmt);
              }}
            />

            {supportsQualitySlider ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="converter-quality-slider"
                    className="text-[13px] font-semibold text-slate-800 dark:text-slate-200"
                  >
                    {outputLabel} quality
                  </label>
                  <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums dark:text-blue-300">
                    {encodeQuality}%
                  </span>
                </div>
                <input
                  id="converter-quality-slider"
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={encodeQuality}
                  onChange={(e) => {
                    setStatusMessage(null);
                    setEncodeQuality(Number(e.target.value));
                  }}
                  className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700/80"
                />
                <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Smaller file</span>
                  <span>Maximum clarity</span>
                </div>
                {targetFormat === 'jpeg' && originalFormat !== 'JPG' ? (
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Transparent areas are filled with crisp white when exporting to JPG.
                  </p>
                ) : null}
              </div>
            ) : targetFormat === 'pdf' ? (
              <p className="rounded-xl bg-blue-500/[0.08] px-3.5 py-2.5 text-xs leading-relaxed text-blue-900 dark:bg-blue-500/[0.14] dark:text-blue-200">
                Fitted onto an A4 {sourceImage.width > sourceImage.height ? 'Landscape' : 'Portrait'} page at full original dimensions using crisp high-quality JPEG encoding (compact size).
              </p>
            ) : null}

            {/* Original vs Converted comparison */}
            <div className="rounded-2xl border border-slate-200/70 bg-slate-100/75 p-4 dark:border-white/[0.06] dark:bg-slate-950/55">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/[0.07]">
                <h2 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                  File size comparison
                </h2>
                {isConverting ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Updating
                  </span>
                ) : null}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Original ({originalFormat})
                  </p>
                  <p
                    data-testid="original-file-size"
                    className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100"
                  >
                    {formatFileSize(sourceImage.size)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Converted ({outputLabel})
                  </p>
                  <p
                    data-testid="converted-file-size"
                    className="mt-0.5 font-mono text-lg font-semibold text-blue-700 tabular-nums dark:text-blue-300"
                  >
                    {convertedBlob ? formatFileSize(convertedBlob.size) : '—'}
                  </p>
                </div>
              </div>

              {sizeDelta ? (
                <div
                  data-testid="size-delta"
                  className={`mt-2.5 flex items-center gap-1.5 pt-2.5 border-t border-slate-200/80 dark:border-white/[0.07] text-xs font-semibold font-mono tabular-nums ${
                    sizeDelta.direction === 'smaller'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : sizeDelta.direction === 'larger'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {sizeDelta.direction === 'smaller' ? (
                    <ArrowDownRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : sizeDelta.direction === 'larger' ? (
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Equal className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{sizeDelta.label}</span>
                  {sizeDelta.byteDiff !== 0 ? (
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      ({sizeDelta.byteDiff < 0 ? '-' : '+'}
                      {formatFileSize(Math.abs(sizeDelta.byteDiff))})
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="converter-output-filename"
                className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200"
              >
                Output file name
              </label>
              <div className="flex items-center overflow-hidden rounded-xl border border-slate-200/90 bg-white/90 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 dark:border-white/10 dark:bg-slate-950/60">
                <input
                  id="converter-output-filename"
                  type="text"
                  value={outputBaseName}
                  onChange={(e) => setOutputBaseName(e.target.value)}
                  placeholder="converted-file"
                  className="min-h-[42px] w-full bg-transparent px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
                />
                <span className="select-none pr-3.5 font-mono text-xs font-medium text-slate-500 dark:text-slate-400">
                  .{outputExtension}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownload}
              disabled={!convertedBlob || isConverting}
              className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0f172a] ${
                !convertedBlob || isConverting
                  ? 'cursor-not-allowed bg-slate-200/90 text-slate-500 dark:bg-slate-800/80 dark:text-slate-500'
                  : 'studio-primary-btn text-white cursor-pointer'
              }`}
            >
              {isConverting ? (
                <>
                  <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
                  <span>Converting...</span>
                </>
              ) : (
                <>
                  <Download className="h-[18px] w-[18px]" aria-hidden="true" />
                  <span>Download {outputLabel}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
