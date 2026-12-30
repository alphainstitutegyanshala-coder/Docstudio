import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Loader2,
  Trash2,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { SegmentedControl, type SegmentedOption } from '../../components/SegmentedControl';
import {
  formatFileSize,
  formatLabelFromMime,
  isSupportedImageFile,
  MARGIN_PRESETS_MM,
  reorderItem,
  sanitizeFileName,
  type PageMarginPreset,
  type PageOrientation,
  type PdfQualityMode,
} from '../../utils/docMath';
import {
  generateA4PdfBlob,
  readImageFile,
  triggerBlobDownload,
  type LoadedImageItem,
} from '../../utils/imageIo';
import { A4Preview } from './A4Preview';

const ORIENTATION_OPTIONS: readonly SegmentedOption<PageOrientation>[] = [
  { value: 'portrait', label: 'Portrait', hint: '210 × 297' },
  { value: 'landscape', label: 'Landscape', hint: '297 × 210' },
];

const MARGIN_OPTIONS: readonly SegmentedOption<PageMarginPreset>[] = [
  { value: 'none', label: 'None', hint: '0 mm' },
  { value: 'small', label: 'Small', hint: '10 mm' },
  { value: 'medium', label: 'Medium', hint: '20 mm' },
];

const QUALITY_OPTIONS: readonly SegmentedOption<PdfQualityMode>[] = [
  { value: 'original', label: 'Original', hint: 'Lossless / Full HD' },
  { value: 'balanced', label: 'Balanced', hint: 'Smaller file' },
];

export function PdfTool() {
  const [images, setImages] = useState<LoadedImageItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<PageOrientation>('portrait');
  const [marginPreset, setMarginPreset] = useState<PageMarginPreset>('small');
  const [qualityMode, setQualityMode] = useState<PdfQualityMode>('original');
  const [fileName, setFileName] = useState('docstudio-document');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const imagesRef = useRef<LoadedImageItem[]>([]);
  imagesRef.current = images;

  useEffect(() => {
    return () => {
      for (const item of imagesRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const handleFilesSelected = async (files: File[]) => {
    setErrorMessage(null);
    setStatusMessage(null);

    const validFiles = files.filter((file) => isSupportedImageFile(file));
    const skippedCount = files.length - validFiles.length;

    if (validFiles.length === 0) {
      setErrorMessage('Please choose JPG, PNG, or WEBP image files.');
      return;
    }

    const loaded: LoadedImageItem[] = [];
    let failedCount = 0;

    for (const file of validFiles) {
      try {
        const item = await readImageFile(file);
        loaded.push(item);
      } catch {
        failedCount += 1;
      }
    }

    if (loaded.length > 0) {
      setImages((prev) => {
        const next = [...prev, ...loaded];
        if (!selectedId && next.length > 0) {
          setSelectedId(next[0].id);
        }
        return next;
      });
    }

    if (skippedCount > 0 || failedCount > 0) {
      const parts: string[] = [];
      if (skippedCount > 0) {
        parts.push(`${skippedCount} unsupported ${skippedCount === 1 ? 'file' : 'files'} skipped`);
      }
      if (failedCount > 0) {
        parts.push(`${failedCount} unreadable ${failedCount === 1 ? 'image' : 'images'} skipped`);
      }
      setErrorMessage(`${parts.join(' · ')}. Only valid image files were added.`);
    }
  };

  const handleMove = (index: number, direction: 'up' | 'down') => {
    setStatusMessage(null);
    setImages((prev) => reorderItem(prev, index, direction));
  };

  const handleDelete = (id: string) => {
    setStatusMessage(null);
    setImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      const next = prev.filter((item) => item.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleClearAll = () => {
    for (const item of images) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setImages([]);
    setSelectedId(null);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleGeneratePdf = async () => {
    if (images.length === 0 || isGenerating) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setIsGenerating(true);

    try {
      const blob = await generateA4PdfBlob(
        images,
        orientation,
        marginPreset,
        qualityMode
      );
      const outputName = sanitizeFileName(fileName, 'docstudio-document', 'pdf');
      triggerBlobDownload(blob, outputName);
      setStatusMessage(
        `Downloaded ${outputName} (${images.length} ${images.length === 1 ? 'page' : 'pages'} · ${qualityMode === 'original' ? 'Original Lossless' : 'Balanced'} · ${formatFileSize(blob.size)}).`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not generate PDF. Please try again.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const activeIndex = Math.max(
    0,
    images.findIndex((item) => item.id === selectedId)
  );
  const previewImage = images.length > 0 ? images[activeIndex] ?? images[0] : null;
  const totalInputBytes = images.reduce((acc, item) => acc + item.size, 0);

  return (
    <section aria-labelledby="pdf-tool-heading" className="space-y-5">
      <div className="space-y-1">
        <h1
          id="pdf-tool-heading"
          className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100"
        >
          JPG to A4 PDF
        </h1>
        <p className="max-w-2xl text-sm sm:text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
          Combine full-resolution images into one crisp, proportionally fitted A4 PDF.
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

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left column: Picker & reorderable page list */}
        <div className="space-y-4 lg:col-span-7">
          {images.length === 0 ? (
            <Dropzone
              title="Select images from your device"
              subtitle="Choose JPG, PNG, or WEBP photos from your gallery. Original resolution stays intact."
              buttonLabel="Choose images"
              inputAriaLabel="Select JPG, PNG, or WEBP images for PDF"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              onFilesSelected={handleFilesSelected}
            />
          ) : (
            <>
              <Dropzone
                compact
                title={`${images.length} ${images.length === 1 ? 'image' : 'images'} ready`}
                subtitle={`${formatFileSize(totalInputBytes)} total · Tap any row to preview`}
                buttonLabel="Add more"
                inputAriaLabel="Add more images"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                onFilesSelected={handleFilesSelected}
              />

              <div className="studio-card overflow-hidden rounded-2xl">
                <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-4 py-3 dark:border-white/[0.06]">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Page order
                  </h2>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="inline-flex min-h-[36px] items-center rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-red-300 cursor-pointer whitespace-nowrap"
                  >
                    Clear all
                  </button>
                </div>

                <ul className="divide-y divide-slate-200/60 dark:divide-white/[0.06]" data-testid="pdf-image-list">
                  {images.map((item, index) => {
                    const isFirst = index === 0;
                    const isLast = index === images.length - 1;
                    const isSelected = previewImage?.id === item.id;
                    return (
                      <li
                        key={item.id}
                        className={`flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:gap-4 sm:p-3.5 transition-colors ${
                          isSelected
                            ? 'bg-blue-500/[0.07] dark:bg-blue-500/[0.12]'
                            : 'hover:bg-slate-500/[0.04] dark:hover:bg-white/[0.03]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          aria-label={`Preview page ${index + 1}: ${item.name}`}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-xl cursor-pointer"
                        >
                          <div className="relative h-[60px] w-[48px] shrink-0 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200/90 dark:bg-slate-800 dark:ring-white/10">
                            <img
                              src={item.previewUrl}
                              alt={`Thumbnail of ${item.name}`}
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute bottom-0.5 right-0.5 rounded bg-slate-900/85 px-1 py-0.5 font-mono text-[10px] font-semibold leading-none text-white tabular-nums">
                              {index + 1}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {item.name}
                            </p>
                            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              <span>{formatLabelFromMime(item.mimeType, item.name)}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {item.width} × {item.height}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatFileSize(item.size)}</span>
                            </p>
                          </div>
                        </button>

                        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:shrink-0 sm:items-center sm:gap-1">
                          <button
                            type="button"
                            onClick={() => handleMove(index, 'up')}
                            disabled={isFirst}
                            aria-label={`Move ${item.name} up`}
                            className="inline-flex h-[44px] w-full sm:w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 text-xs font-semibold text-slate-700 transition-all hover:bg-white disabled:cursor-not-allowed disabled:opacity-35 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-white/10 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <ArrowUp className="h-[17px] w-[17px]" aria-hidden="true" />
                            <span className="sm:hidden">Up</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMove(index, 'down')}
                            disabled={isLast}
                            aria-label={`Move ${item.name} down`}
                            className="inline-flex h-[44px] w-full sm:w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 text-xs font-semibold text-slate-700 transition-all hover:bg-white disabled:cursor-not-allowed disabled:opacity-35 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-white/10 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <ArrowDown className="h-[17px] w-[17px]" aria-hidden="true" />
                            <span className="sm:hidden">Down</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            aria-label={`Delete ${item.name}`}
                            className="inline-flex h-[44px] w-full sm:w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 text-xs font-semibold text-red-600 transition-all hover:border-red-200 hover:bg-red-50 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 dark:border-white/10 dark:bg-slate-900/80 dark:text-red-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="h-[17px] w-[17px]" aria-hidden="true" />
                            <span className="sm:hidden">Remove</span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}
        </div>

        {/* Right column: Live A4 Preview + Layout Options + PDF Quality + Download */}
        <div className="studio-card space-y-3.5 rounded-3xl p-4 sm:p-5 lg:col-span-5 lg:sticky lg:top-[68px]">
          <A4Preview
            image={previewImage}
            pageNumber={activeIndex + 1}
            totalPages={images.length}
            orientation={orientation}
            marginPreset={marginPreset}
          />

          <SegmentedControl
            compact
            label="Page orientation"
            options={ORIENTATION_OPTIONS}
            value={orientation}
            onChange={setOrientation}
          />

          <SegmentedControl
            compact
            label="Margins"
            options={MARGIN_OPTIONS}
            value={marginPreset}
            onChange={setMarginPreset}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="pdf-output-filename"
              className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200"
            >
              Output file name
            </label>
            <div className="flex items-center overflow-hidden rounded-xl border border-slate-200/90 bg-white/90 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 dark:border-white/10 dark:bg-slate-950/60">
              <input
                id="pdf-output-filename"
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder="docstudio-document"
                className="min-h-[42px] w-full bg-transparent px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
              />
              <span className="select-none pr-3.5 font-mono text-xs font-medium text-slate-500 dark:text-slate-400">
                .pdf
              </span>
            </div>
          </div>

          <SegmentedControl
            compact
            label="PDF quality"
            options={QUALITY_OPTIONS}
            value={qualityMode}
            onChange={setQualityMode}
          />

          <div className="space-y-1.5 pt-0.5">
            <button
              type="button"
              onClick={handleGeneratePdf}
              disabled={images.length === 0 || isGenerating}
              className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0f172a] ${
                images.length === 0 || isGenerating
                  ? 'cursor-not-allowed bg-slate-200/90 text-slate-500 dark:bg-slate-800/80 dark:text-slate-500'
                  : 'studio-primary-btn text-white cursor-pointer'
              }`}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
                  <span>Creating PDF...</span>
                </>
              ) : (
                <>
                  <Download className="h-[18px] w-[18px]" aria-hidden="true" />
                  <span>
                    {images.length > 0
                      ? `Download PDF (${images.length} ${images.length === 1 ? 'page' : 'pages'})`
                      : 'Download PDF'}
                  </span>
                </>
              )}
            </button>
            <p className="text-center text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {`A4 ${orientation === 'portrait' ? 'Portrait' : 'Landscape'} · ${MARGIN_PRESETS_MM[marginPreset]} mm · ${qualityMode === 'original' ? 'Original bytes (lossless)' : 'Balanced quality'}`}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
