import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Equal,
  Info,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { SegmentedControl, type SegmentedOption } from '../../components/SegmentedControl';
import {
  compressImageFile,
  compressPdfFile,
  inspectPdfFile,
  type PdfMetadata,
} from '../../utils/compressorEngine';
import {
  clampTargetKb,
  formatDisplayLabel,
  formatFileSize,
  formatLabelFromMime,
  formatSavedSummary,
  formatToExtension,
  isSupportedCompressorFile,
  isSupportedPdfFile,
  rasterFormatFromMime,
  sanitizeFileName,
  TARGET_KB_PRESETS,
  type CompressorMode,
  type OutputFileFormat,
} from '../../utils/docMath';
import {
  readImageFile,
  triggerBlobDownload,
  type LoadedImageItem,
} from '../../utils/imageIo';

const MODE_OPTIONS: readonly SegmentedOption<CompressorMode>[] = [
  { value: 'quality', label: 'Quality Slider', hint: '10% – 100%' },
  { value: 'target', label: 'Target Size', hint: 'Exact KB' },
];

const IMAGE_OUTPUT_OPTIONS: readonly SegmentedOption<OutputFileFormat>[] = [
  { value: 'jpeg', label: 'JPG' },
  { value: 'png', label: 'PNG' },
  { value: 'webp', label: 'WEBP' },
  { value: 'pdf', label: 'PDF' },
];

const PDF_OUTPUT_OPTIONS: readonly SegmentedOption<OutputFileFormat>[] = [
  { value: 'pdf', label: 'PDF', hint: 'Multi-page' },
];

export function CompressorTool() {
  const [sourceKind, setSourceKind] = useState<'none' | 'image' | 'pdf'>('none');
  const [sourceImage, setSourceImage] = useState<LoadedImageItem | null>(null);
  const [sourcePdf, setSourcePdf] = useState<{ file: File; meta: PdfMetadata } | null>(null);

  const [mode, setMode] = useState<CompressorMode>('quality');
  const [qualityPercent, setQualityPercent] = useState(80);
  const [targetKb, setTargetKb] = useState(200);
  const [targetInput, setTargetInput] = useState('200');
  const [outputFormat, setOutputFormat] = useState<OutputFileFormat>('jpeg');
  const [outputBaseName, setOutputBaseName] = useState('');
  const [previewToggle, setPreviewToggle] = useState<'compressed' | 'original'>('compressed');

  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [compressedPreviewUrl, setCompressedPreviewUrl] = useState<string | null>(null);
  const [outputMeta, setOutputMeta] = useState<{
    dimsLabel: string;
    qualityUsed: number;
    note?: string;
    targetMet: boolean;
  } | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const sourceImageRef = useRef<LoadedImageItem | null>(null);
  sourceImageRef.current = sourceImage;
  const compressedObjectUrlRef = useRef<string | null>(null);
  compressedObjectUrlRef.current = compressedPreviewUrl;

  useEffect(() => {
    return () => {
      if (sourceImageRef.current) {
        URL.revokeObjectURL(sourceImageRef.current.previewUrl);
      }
      if (
        compressedObjectUrlRef.current &&
        compressedObjectUrlRef.current.startsWith('blob:')
      ) {
        URL.revokeObjectURL(compressedObjectUrlRef.current);
      }
    };
  }, []);

  const setSafeCompressedPreview = (nextUrl: string | null) => {
    setCompressedPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) {
        URL.revokeObjectURL(prev);
      }
      return nextUrl;
    });
  };

  useEffect(() => {
    if (sourceKind === 'none') {
      setCompressedBlob(null);
      setSafeCompressedPreview(null);
      setOutputMeta(null);
      return;
    }

    let cancelled = false;
    setIsProcessing(true);
    setErrorMessage(null);

    const timer = window.setTimeout(async () => {
      try {
        if (sourceKind === 'image' && sourceImage) {
          const result = await compressImageFile(sourceImage, {
            mode,
            outputFormat,
            qualityPercent,
            targetKb,
          });
          if (cancelled) return;

          setCompressedBlob(result.blob);
          setOutputMeta({
            dimsLabel: `${result.outputWidth} × ${result.outputHeight} px`,
            qualityUsed: result.qualityUsed,
            note: result.note,
            targetMet: result.targetMet,
          });
          if (outputFormat === 'pdf') {
            setSafeCompressedPreview(null);
          } else {
            setSafeCompressedPreview(URL.createObjectURL(result.blob));
          }
        } else if (sourceKind === 'pdf' && sourcePdf) {
          const result = await compressPdfFile(sourcePdf.file, {
            mode,
            qualityPercent,
            targetKb,
          });
          if (cancelled) return;

          setCompressedBlob(result.blob);
          setOutputMeta({
            dimsLabel: `${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'}`,
            qualityUsed: result.qualityUsed,
            note: result.note,
            targetMet: result.targetMet,
          });
          setSafeCompressedPreview(result.previewDataUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setCompressedBlob(null);
          setOutputMeta(null);
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Compression failed. Please try another file.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsProcessing(false);
        }
      }
    }, sourceKind === 'pdf' ? 220 : 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sourceKind, sourceImage, sourcePdf, mode, qualityPercent, targetKb, outputFormat]);

  const handleFileSelected = async (files: File[]) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setPreviewToggle('compressed');

    const file = files[0];
    if (!file) return;

    if (!isSupportedCompressorFile(file)) {
      setErrorMessage('Please upload a JPG, PNG, WEBP image or a PDF file.');
      return;
    }

    try {
      if (isSupportedPdfFile(file)) {
        const meta = await inspectPdfFile(file);
        if (sourceImageRef.current) {
          URL.revokeObjectURL(sourceImageRef.current.previewUrl);
        }
        setSourceImage(null);
        setSourcePdf({ file, meta });
        setSourceKind('pdf');
        setOutputFormat('pdf');
        setOutputBaseName(`${file.name.replace(/\.[^./\\]+$/, '')}-compressed`);
      } else {
        const loaded = await readImageFile(file);
        if (sourceImageRef.current) {
          URL.revokeObjectURL(sourceImageRef.current.previewUrl);
        }
        setSourcePdf(null);
        setSourceImage(loaded);
        setSourceKind('image');
        setOutputFormat(rasterFormatFromMime(loaded.mimeType, loaded.name));
        setOutputBaseName(`${loaded.name.replace(/\.[^./\\]+$/, '')}-compressed`);
      }
    } catch {
      setErrorMessage('Could not read that file. Please try another valid image or PDF.');
    }
  };

  const handleClear = () => {
    if (sourceImage) {
      URL.revokeObjectURL(sourceImage.previewUrl);
    }
    setSafeCompressedPreview(null);
    setSourceImage(null);
    setSourcePdf(null);
    setSourceKind('none');
    setCompressedBlob(null);
    setOutputMeta(null);
    setOutputBaseName('');
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handlePresetClick = (presetKb: number) => {
    setStatusMessage(null);
    setTargetKb(presetKb);
    setTargetInput(String(presetKb));
  };

  const handleCustomTargetChange = (raw: string) => {
    setStatusMessage(null);
    setTargetInput(raw);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 10) {
      setTargetKb(clampTargetKb(parsed));
    }
  };

  const handleCustomTargetBlur = () => {
    const clamped = clampTargetKb(Number(targetInput));
    setTargetKb(clamped);
    setTargetInput(String(clamped));
  };

  const handleDownload = () => {
    if (!compressedBlob) return;
    const originalName =
      sourceKind === 'pdf'
        ? sourcePdf?.file.name ?? 'document.pdf'
        : sourceImage?.name ?? 'image.jpg';
    const ext = formatToExtension(outputFormat);
    const downloadName = sanitizeFileName(
      outputBaseName || `${originalName}-compressed`,
      'docstudio-compressed',
      ext
    );
    triggerBlobDownload(compressedBlob, downloadName);
    setStatusMessage(
      `Downloaded ${downloadName} (${formatFileSize(compressedBlob.size)}).`
    );
  };

  const originalBytes =
    sourceKind === 'pdf'
      ? sourcePdf?.file.size ?? 0
      : sourceImage?.size ?? 0;
  const originalName =
    sourceKind === 'pdf'
      ? sourcePdf?.file.name ?? ''
      : sourceImage?.name ?? '';
  const originalFormatLabel =
    sourceKind === 'pdf'
      ? 'PDF'
      : sourceImage
        ? formatLabelFromMime(sourceImage.mimeType, sourceImage.name)
        : '';
  const originalMetaLabel =
    sourceKind === 'pdf' && sourcePdf
      ? `${sourcePdf.meta.pageCount} ${sourcePdf.meta.pageCount === 1 ? 'page' : 'pages'}`
      : sourceImage
        ? `${sourceImage.width} × ${sourceImage.height} px`
        : '';

  const savedSummary =
    compressedBlob && originalBytes > 0
      ? formatSavedSummary(originalBytes, compressedBlob.size)
      : null;

  const activePreviewUrl =
    sourceKind === 'pdf'
      ? previewToggle === 'original'
        ? sourcePdf?.meta.firstPagePreviewUrl ?? null
        : compressedPreviewUrl ?? sourcePdf?.meta.firstPagePreviewUrl ?? null
      : previewToggle === 'original'
        ? sourceImage?.previewUrl ?? null
        : compressedPreviewUrl ?? sourceImage?.previewUrl ?? null;

  const outputLabel = formatDisplayLabel(outputFormat);
  const outputExtension = formatToExtension(outputFormat);

  return (
    <section aria-labelledby="compressor-tool-heading" className="space-y-5">
      <div className="space-y-1">
        <h1
          id="compressor-tool-heading"
          className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100"
        >
          High-Res Compressor
        </h1>
        <p className="max-w-2xl text-sm sm:text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
          Shrink JPG, PNG, WEBP, or PDF files by quality percentage or exact target KB.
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

      {sourceKind === 'none' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <Dropzone
              title="Upload an image or PDF"
              subtitle="Supports JPG, PNG, WEBP images and multi-page PDF documents. Everything processes privately on your device."
              buttonLabel="Choose file"
              inputAriaLabel="Upload JPG, PNG, WEBP, or PDF file to compress"
              accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
              onFilesSelected={handleFileSelected}
            />
          </div>
          <div className="studio-card rounded-3xl p-6 lg:col-span-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Smart size control
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Keep sharp high-resolution detail while hitting strict upload limits for portals, forms, or email.
              </p>
            </div>
            <div className="divide-y divide-slate-200/70 border-t border-slate-200/70 dark:divide-white/[0.06] dark:border-white/[0.06] text-sm">
              <div className="flex items-center justify-between py-2.5">
                <span className="font-medium text-slate-900 dark:text-slate-100">Quality slider</span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">10% – 100%</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="font-medium text-slate-900 dark:text-slate-100">Target presets</span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">50 / 100 / 200 / 500 KB</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="font-medium text-slate-900 dark:text-slate-100">Supported files</span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">JPG, PNG, WEBP, PDF</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Left column: Live preview + Before/After switch */}
          <div className="space-y-4 lg:col-span-7">
            <div className="studio-card overflow-hidden rounded-3xl">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-4 py-2.5 dark:border-white/[0.06]">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {sourceKind === 'pdf'
                    ? `Page 1 preview · ${originalMetaLabel}`
                    : outputMeta?.dimsLabel ?? originalMetaLabel}
                </span>

                <div className="flex items-center gap-1 rounded-xl bg-slate-200/70 p-0.5 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setPreviewToggle('original')}
                    aria-pressed={previewToggle === 'original'}
                    className={`min-h-[32px] rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      previewToggle === 'original'
                        ? 'bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    Original
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewToggle('compressed')}
                    aria-pressed={previewToggle === 'compressed'}
                    className={`min-h-[32px] rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      previewToggle === 'compressed'
                        ? 'bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    Compressed
                  </button>
                </div>
              </div>

              <div className="checkerboard flex min-h-[250px] max-h-[420px] w-full items-center justify-center p-4 sm:p-6">
                {activePreviewUrl ? (
                  <img
                    src={activePreviewUrl}
                    alt={`${previewToggle === 'original' ? 'Original' : 'Compressed'} preview of ${originalName}`}
                    className={`max-h-[370px] w-auto rounded-lg object-contain shadow-md ${
                      sourceKind === 'pdf' ? 'ring-1 ring-slate-200 bg-white' : ''
                    }`}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                    <span className="text-xs font-medium">Generating preview...</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 px-4 py-3.5 sm:px-5 dark:border-white/[0.06]">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {originalName}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>{originalFormatLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{originalMetaLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatFileSize(originalBytes)}</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Remove file"
                  className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/90 text-red-600 transition-all hover:border-red-200 hover:bg-red-50 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 dark:border-white/10 dark:bg-slate-900/80 dark:text-red-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
              </div>
            </div>

            <Dropzone
              compact
              title="Compress another file"
              subtitle="Choose a different JPG, PNG, WEBP, or PDF"
              buttonLabel="Choose another"
              inputAriaLabel="Replace file for compression"
              accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
              onFilesSelected={handleFileSelected}
            />
          </div>

          {/* Right column: Mode, Controls, Before/After card, Output format, Download */}
          <div className="studio-card space-y-3.5 rounded-3xl p-4 sm:p-5 lg:col-span-5 lg:sticky lg:top-[68px]">
            <SegmentedControl
              compact
              label="Compression mode"
              options={MODE_OPTIONS}
              value={mode}
              onChange={(nextMode) => {
                setStatusMessage(null);
                setMode(nextMode);
              }}
            />

            {mode === 'quality' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="compressor-quality-slider"
                    className="text-[13px] font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Quality
                  </label>
                  <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums dark:text-blue-300">
                    {qualityPercent}%
                  </span>
                </div>
                <input
                  id="compressor-quality-slider"
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={qualityPercent}
                  onChange={(e) => {
                    setStatusMessage(null);
                    setQualityPercent(Number(e.target.value));
                  }}
                  className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700/80"
                />
                <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>10% · Smallest</span>
                  <span>100% · Sharpest</span>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-4 gap-1.5">
                  {TARGET_KB_PRESETS.map((preset) => {
                    const active = targetKb === preset && Number(targetInput) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handlePresetClick(preset)}
                        aria-pressed={active}
                        className={`min-h-[42px] rounded-xl font-mono text-xs font-semibold tabular-nums transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-sm shadow-blue-600/30'
                            : 'border border-slate-200/90 bg-white/80 text-slate-700 hover:bg-white dark:border-white/10 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        {preset} KB
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center overflow-hidden rounded-xl border border-slate-200/90 bg-white/90 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 dark:border-white/10 dark:bg-slate-950/60">
                  <label htmlFor="custom-target-kb" className="sr-only">
                    Custom target size in KB
                  </label>
                  <input
                    id="custom-target-kb"
                    type="number"
                    min={10}
                    max={50000}
                    value={targetInput}
                    onChange={(e) => handleCustomTargetChange(e.target.value)}
                    onBlur={handleCustomTargetBlur}
                    placeholder="Custom KB"
                    className="min-h-[42px] w-full bg-transparent px-3.5 font-mono text-sm text-slate-900 tabular-nums focus:outline-none dark:text-slate-100"
                  />
                  <span className="select-none pr-3.5 font-mono text-xs font-semibold text-slate-500 whitespace-nowrap shrink-0 dark:text-slate-400">
                    KB max
                  </span>
                </div>
              </div>
            )}

            {/* Before vs After comparison card */}
            <div
              data-testid="compressor-comparison-card"
              className="rounded-2xl border border-slate-200/70 bg-slate-100/75 p-3.5 dark:border-white/[0.06] dark:bg-slate-950/55"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-white/[0.07]">
                <h2 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                  Before vs After
                </h2>
                {isProcessing ? (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Optimizing
                  </span>
                ) : savedSummary ? (
                  <span
                    data-testid="compressor-saved-badge"
                    className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                      savedSummary.direction === 'smaller'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : savedSummary.direction === 'larger'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {savedSummary.direction === 'smaller' ? (
                      <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : savedSummary.direction === 'larger' ? (
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Equal className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {savedSummary.savedPercentText}
                  </span>
                ) : null}
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Original Size</p>
                  <p
                    data-testid="compressor-original-size"
                    className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100"
                  >
                    {formatFileSize(originalBytes)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Compressed Size
                  </p>
                  <p
                    data-testid="compressor-output-size"
                    className="mt-0.5 font-mono text-base font-semibold text-blue-700 tabular-nums dark:text-blue-300"
                  >
                    {compressedBlob ? formatFileSize(compressedBlob.size) : '—'}
                  </p>
                </div>
              </div>

              {outputMeta ? (
                <p className="mt-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.06] font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {`${outputMeta.dimsLabel} · Quality ${outputMeta.qualityUsed}%`}
                </p>
              ) : null}

              {outputMeta?.note ? (
                <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-amber-500/10 px-2.5 py-2 text-[11.5px] leading-snug text-amber-900 dark:text-amber-200">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{outputMeta.note}</span>
                </p>
              ) : null}
            </div>

            <SegmentedControl
              compact
              label="Download format"
              options={sourceKind === 'pdf' ? PDF_OUTPUT_OPTIONS : IMAGE_OUTPUT_OPTIONS}
              value={outputFormat}
              onChange={(fmt) => {
                setStatusMessage(null);
                setOutputFormat(fmt);
              }}
            />

            <button
              type="button"
              onClick={handleDownload}
              disabled={!compressedBlob || isProcessing}
              className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0f172a] ${
                !compressedBlob || isProcessing
                  ? 'cursor-not-allowed bg-slate-200/90 text-slate-500 dark:bg-slate-800/80 dark:text-slate-500'
                  : 'studio-primary-btn text-white cursor-pointer'
              }`}
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
                  <span>Compressing...</span>
                </>
              ) : (
                <>
                  <Download className="h-[18px] w-[18px]" aria-hidden="true" />
                  <span>{`Download ${outputLabel} (.${outputExtension})`}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
