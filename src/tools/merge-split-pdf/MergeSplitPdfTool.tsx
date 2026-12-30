import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Download,
  FilePlus2,
  FileStack,
  FolderArchive,
  GripVertical,
  Layers,
  Loader2,
  RotateCw,
  Scissors,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { formatFileSize, sanitizeFileName } from '../../utils/docMath';
import { triggerBlobDownload } from '../../utils/imageIo';
import { parseMultiRangeGroups, parsePageRanges } from '../../utils/pdfRange';
import {
  destroyPdfDocumentProxy,
  openPdfDocumentProxy,
  renderAllPdfThumbnails,
  renderPdfPageToDataUrl,
} from '../../utils/pdfRender';
import {
  extractPdfPages,
  mergePdfPages,
  splitEveryPageToZip,
  splitPdfByRangeGroups,
} from '../../utils/pdfSuiteEngine';

interface LoadedPdfFile {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

interface PdfPageItem {
  uid: string;
  fileId: string;
  fileName: string;
  fileSize: number;
  pageIndex0: number;
  origPageNum: number;
  thumbUrl: string;
  rotation: number;
}

type ToolTab = 'merge' | 'split';
type SplitMode = 'extract' | 'every' | 'range';

let seq = 1;
function makeId(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now()}-${seq}`;
}

export function MergeSplitPdfTool() {
  const [activeTab, setActiveTab] = useState<ToolTab>('merge');
  const [splitMode, setSplitMode] = useState<SplitMode>('extract');

  const [files, setFiles] = useState<LoadedPdfFile[]>([]);
  const [pages, setPages] = useState<PdfPageItem[]>([]);
  const [splitFileId, setSplitFileId] = useState<string | null>(null);

  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [extractRangeInput, setExtractRangeInput] = useState('');
  const [splitRangeInput, setSplitRangeInput] = useState('');
  const [outputName, setOutputName] = useState('merged-document');

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [previewItem, setPreviewItem] = useState<{
    title: string;
    dataUrl: string;
    rotation: number;
  } | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleUploadPdfs = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selected.length === 0) return;

    const valid = selected.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (valid.length === 0) {
      setErrorMsg('Please select valid PDF files.');
      return;
    }

    setErrorMsg(null);
    setIsLoadingFiles(true);
    setProgressPct(5);
    setProgressLabel('Reading PDF files…');

    try {
      const newFiles: LoadedPdfFile[] = [];
      const newPages: PdfPageItem[] = [];

      for (let i = 0; i < valid.length; i += 1) {
        const f = valid[i];
        const buffer = await f.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const fileId = makeId('pdf');

        setProgressLabel(`Rendering thumbnails for ${f.name}…`);
        const thumbs = await renderAllPdfThumbnails(bytes, 240, (done, total) => {
          const base = (i / valid.length) * 100;
          const span = 100 / valid.length;
          setProgressPct(Math.round(base + (done / Math.max(total, 1)) * span));
        });

        newFiles.push({
          id: fileId,
          name: f.name,
          size: f.size,
          pageCount: thumbs.length,
          bytes,
        });

        thumbs.forEach((t, idx) => {
          newPages.push({
            uid: makeId('pg'),
            fileId,
            fileName: f.name,
            fileSize: f.size,
            pageIndex0: idx,
            origPageNum: t.pageNumber,
            thumbUrl: t.dataUrl,
            rotation: 0,
          });
        });
      }

      setFiles((prev) => {
        const next = [...prev, ...newFiles];
        if (!splitFileId && next[0]) setSplitFileId(next[0].id);
        return next;
      });
      setPages((prev) => [...prev, ...newPages]);

      if (files.length === 0 && newFiles[0]) {
        const base = newFiles[0].name.replace(/\.pdf$/i, '');
        setOutputName(newFiles.length > 1 ? `${base}-merged` : `${base}-edited`);
        if (newFiles[0].pageCount >= 2) {
          setSplitRangeInput(
            newFiles[0].pageCount >= 4
              ? `1-2, 3-${newFiles[0].pageCount}`
              : `1, 2-${newFiles[0].pageCount}`
          );
        } else {
          setSplitRangeInput('1');
        }
      }

      showToast(
        `Added ${newFiles.length} PDF${newFiles.length === 1 ? '' : 's'} (${newPages.length} pages)`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Could not read PDF: ${err.message}`
          : 'Could not read one of the PDF files.'
      );
    } finally {
      setIsLoadingFiles(false);
      setProgressPct(0);
      setProgressLabel('');
    }
  };

  const handleClearAll = () => {
    setFiles([]);
    setPages([]);
    setSplitFileId(null);
    setSelectedUids(new Set());
    setExtractRangeInput('');
    setSplitRangeInput('');
    setErrorMsg(null);
    setPreviewItem(null);
  };

  const handleMoveFile = (fileId: string, dir: -1 | 1) => {
    setFiles((prev) => {
      const idx = prev.findIndex((f) => f.id === fileId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);

      // Reorder pages array grouped by new file order
      setPages((prevPages) => {
        const ordered: PdfPageItem[] = [];
        for (const f of next) {
          ordered.push(...prevPages.filter((p) => p.fileId === f.id));
        }
        return ordered;
      });
      return next;
    });
  };

  const handleRemoveFile = (fileId: string) => {
    setFiles((prev) => {
      const next = prev.filter((f) => f.id !== fileId);
      if (splitFileId === fileId) {
        setSplitFileId(next[0]?.id ?? null);
      }
      return next;
    });
    setPages((prev) => prev.filter((p) => p.fileId !== fileId));
    setSelectedUids((prev) => {
      const removed = new Set(pages.filter((p) => p.fileId === fileId).map((p) => p.uid));
      const next = new Set<string>();
      prev.forEach((uid) => {
        if (!removed.has(uid)) next.add(uid);
      });
      return next;
    });
  };

  const handleMovePage = (index: number, dir: -1 | 1) => {
    setPages((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleRotatePage = (uid: string) => {
    setPages((prev) =>
      prev.map((p) => (p.uid === uid ? { ...p, rotation: (p.rotation + 90) % 360 } : p))
    );
  };

  const handleDeletePage = (uid: string) => {
    setPages((prev) => prev.filter((p) => p.uid !== uid));
    setSelectedUids((prev) => {
      const next = new Set(prev);
      next.delete(uid);
      return next;
    });
  };

  const handlePreviewZoom = async (item: PdfPageItem) => {
    const fileObj = files.find((f) => f.id === item.fileId);
    if (!fileObj) return;
    setIsLoadingPreview(true);
    setPreviewItem({
      title: `${item.fileName} — Page ${item.origPageNum}`,
      dataUrl: item.thumbUrl,
      rotation: item.rotation,
    });
    try {
      const doc = await openPdfDocumentProxy(fileObj.bytes);
      try {
        const hi = await renderPdfPageToDataUrl(doc, item.origPageNum, 1200, 'image/jpeg', 0.9);
        setPreviewItem({
          title: `${item.fileName} — Page ${item.origPageNum}`,
          dataUrl: hi.dataUrl,
          rotation: item.rotation,
        });
      } finally {
        await destroyPdfDocumentProxy(doc);
      }
    } catch {
      // Keep thumbnail fallback
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleDragStart = (idx: number) => setDragIndex(idx);
  const handleDragOver = (idx: number, e: DragEvent) => {
    e.preventDefault();
    if (dragOverIndex !== idx) setDragOverIndex(idx);
  };
  const handleDrop = (targetIdx: number, e: DragEvent) => {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== targetIdx) {
      setPages((prev) => {
        const next = [...prev];
        const [moved] = next.splice(dragIndex, 1);
        next.splice(targetIdx, 0, moved);
        return next;
      });
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleMergeExport = async () => {
    if (pages.length === 0 || isProcessing) return;
    setErrorMsg(null);
    setIsProcessing(true);
    setProgressPct(5);
    setProgressLabel('Preparing merged PDF…');

    try {
      const map = new Map<string, Uint8Array>(files.map((f) => [f.id, f.bytes]));
      const blob = await mergePdfPages(
        map,
        pages.map((p) => ({
          fileId: p.fileId,
          pageIndex0: p.pageIndex0,
          rotation: p.rotation,
        })),
        (pct, label) => {
          setProgressPct(pct);
          setProgressLabel(label);
        }
      );
      const outFile = sanitizeFileName(outputName, 'merged-document', 'pdf');
      triggerBlobDownload(blob, outFile);
      showToast(`Merged ${pages.length} pages (${formatFileSize(blob.size)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to merge PDFs.');
    } finally {
      setIsProcessing(false);
      setProgressPct(0);
      setProgressLabel('');
    }
  };

  const activeSplitFile = files.find((f) => f.id === splitFileId) ?? files[0] ?? null;
  const splitFilePages = activeSplitFile
    ? pages.filter((p) => p.fileId === activeSplitFile.id)
    : [];

  const toggleSelectSplitPage = (uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const handleSplitExport = async () => {
    if (!activeSplitFile || isProcessing) return;
    setErrorMsg(null);
    const base = sanitizeFileName(
      outputName || activeSplitFile.name.replace(/\.pdf$/i, ''),
      'split-document',
      'pdf'
    ).replace(/\.pdf$/i, '');

    const rotations = new Map<number, number>();
    splitFilePages.forEach((p) => {
      if (p.rotation % 360 !== 0) rotations.set(p.origPageNum, p.rotation);
    });

    setIsProcessing(true);
    setProgressPct(10);
    setProgressLabel('Starting split…');

    try {
      if (splitMode === 'extract') {
        let targetNums: number[] = [];
        if (extractRangeInput.trim()) {
          const parsed = parsePageRanges(extractRangeInput, activeSplitFile.pageCount);
          if (parsed.error) {
            setErrorMsg(parsed.error);
            return;
          }
          targetNums = parsed.pages;
        } else {
          targetNums = splitFilePages
            .filter((p) => selectedUids.has(p.uid))
            .map((p) => p.origPageNum);
          if (targetNums.length === 0) {
            setErrorMsg('Tap thumbnails to select pages or type a range (e.g., 1-3, 5).');
            return;
          }
        }

        const blob = await extractPdfPages(activeSplitFile.bytes, targetNums, rotations, (p, l) => {
          setProgressPct(p);
          setProgressLabel(l);
        });
        triggerBlobDownload(blob, `${base}-extracted.pdf`);
        showToast(`Extracted ${targetNums.length} page${targetNums.length === 1 ? '' : 's'}!`);
      } else if (splitMode === 'every') {
        const zipBlob = await splitEveryPageToZip(activeSplitFile.bytes, base, rotations, (p, l) => {
          setProgressPct(p);
          setProgressLabel(l);
        });
        triggerBlobDownload(zipBlob, `${base}-all-pages.zip`);
        showToast(`Saved ${activeSplitFile.pageCount} PDFs inside ZIP!`);
      } else {
        const parsed = parseMultiRangeGroups(splitRangeInput, activeSplitFile.pageCount);
        if (parsed.error) {
          setErrorMsg(parsed.error);
          return;
        }
        const { blob, ext } = await splitPdfByRangeGroups(
          activeSplitFile.bytes,
          parsed.groups,
          base,
          rotations,
          (p, l) => {
            setProgressPct(p);
            setProgressLabel(l);
          }
        );
        triggerBlobDownload(blob, ext === 'zip' ? `${base}-ranges.zip` : `${base}-range.pdf`);
        showToast(
          ext === 'zip'
            ? `Split into ${parsed.groups.length} PDFs inside ZIP!`
            : 'Range PDF downloaded!'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Split failed.');
    } finally {
      setIsProcessing(false);
      setProgressPct(0);
      setProgressLabel('');
    }
  };

  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);

  return (
    <section
      aria-labelledby="merge-split-heading"
      className="mx-auto flex w-full max-w-5xl flex-col gap-5 sm:gap-6"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        onChange={(e) => void handleUploadPdfs(e)}
        className="sr-only"
      />

      {/* Preview Zoom Modal */}
      {previewItem && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="PDF page preview"
              onClick={() => setPreviewItem(null)}
              className="fixed inset-0 z-[120] flex flex-col bg-slate-950/92 p-4 backdrop-blur-sm"
            >
              <div className="mb-3 flex items-center justify-between gap-2 text-white">
                <div className="truncate text-sm font-bold">{previewItem.title}</div>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative flex flex-1 items-center justify-center overflow-auto"
              >
                <img
                  src={previewItem.dataUrl}
                  alt={previewItem.title}
                  style={{ transform: `rotate(${previewItem.rotation}deg)` }}
                  className="max-h-full max-w-full rounded-xl bg-white object-contain shadow-2xl transition-transform"
                />
                {isLoadingPreview ? (
                  <div className="absolute right-3 top-3 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Sharpening…
                  </div>
                ) : null}
              </div>
            </div>,
            document.body
          )
        : null}

      {/* Heading */}
      <div className="flex items-start gap-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/40">
          <Layers className="h-6 w-6" strokeWidth={2.2} aria-hidden="true" />
        </div>
        <div>
          <h1
            id="merge-split-heading"
            className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white"
          >
            Merge &amp; Split PDF
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
            Reorder files or pages, rotate, extract ranges, or split every page into a ZIP — 100% locally in your browser.
          </p>
        </div>
      </div>

      {/* Toast */}
      {toastMsg ? (
        <div
          role="status"
          data-testid="merge-toast"
          className="fixed bottom-4 right-4 z-40 inline-flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          <Check className="h-4 w-4 shrink-0" />
          <span className="truncate">{toastMsg}</span>
        </div>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          data-testid="merge-error"
          className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Main Studio Card */}
      <div className="studio-card rounded-3xl p-4 sm:p-6 space-y-4">
        {/* Top Row: Tabs + Upload + Clear All */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex rounded-2xl border border-slate-200 bg-slate-100/90 p-1 dark:border-white/15 dark:bg-slate-900/70">
            <button
              type="button"
              data-testid="merge-tab-merge"
              aria-pressed={activeTab === 'merge'}
              onClick={() => {
                setActiveTab('merge');
                setErrorMsg(null);
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'merge'
                  ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileStack className="h-3.5 w-3.5" />
              Merge
            </button>
            <button
              type="button"
              data-testid="merge-tab-split"
              aria-pressed={activeTab === 'split'}
              onClick={() => {
                setActiveTab('split');
                setErrorMsg(null);
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'split'
                  ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" />
              Split
            </button>
          </div>

          <div className="flex items-center gap-2">
            {pages.length > 0 ? (
              <>
                <button
                  type="button"
                  data-testid="merge-add-btn"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 text-xs font-bold text-indigo-800 dark:border-indigo-400/40 dark:bg-indigo-500/20 dark:text-indigo-100 cursor-pointer"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  + Add PDF
                </button>
                <button
                  type="button"
                  data-testid="merge-clear-btn"
                  onClick={handleClearAll}
                  className="inline-flex h-9 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-bold text-rose-600 dark:border-rose-500/35 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear All
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Progress Bar */}
        {isLoadingFiles || isProcessing ? (
          <div
            data-testid="merge-progress"
            className="space-y-1.5 rounded-2xl border border-indigo-200 bg-indigo-50/75 px-4 py-3 dark:border-indigo-400/30 dark:bg-indigo-950/40"
          >
            <div className="flex items-center justify-between text-xs font-bold text-indigo-900 dark:text-indigo-100">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {progressLabel || 'Working…'}
              </span>
              <span className="font-mono">{progressPct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-indigo-200/70 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-200"
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Empty State */}
        {pages.length === 0 ? (
          <button
            type="button"
            data-testid="merge-upload-dropzone"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-300/80 bg-gradient-to-br from-indigo-50/70 via-white/80 to-violet-50/70 px-5 py-11 text-center transition-colors hover:border-indigo-400 dark:border-indigo-400/35 dark:from-indigo-950/30 dark:via-slate-900/40 dark:to-violet-950/25 cursor-pointer"
          >
            <div className="mb-3 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-500/35">
              <FilePlus2 className="h-6 w-6" />
            </div>
            <p className="text-base font-bold text-slate-900 dark:text-white">
              Select one or multiple PDF files
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-300">
              Instant page thumbnails, drag or tap to reorder, rotate pages 90°, extract ranges, or split into a ZIP right inside your browser.
            </p>
            <span className="studio-indigo-violet-btn mt-5 inline-flex h-11 items-center gap-2 rounded-2xl px-6 text-sm font-bold text-white">
              <FilePlus2 className="h-4 w-4" />
              Choose PDF Files
            </span>
          </button>
        ) : (
          <div className="space-y-4">
            {/* Summary Metrics + File Reorder List */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                <span>
                  {files.length} file{files.length === 1 ? '' : 's'} · {pages.length} total page
                  {pages.length === 1 ? '' : 's'}
                </span>
                <span className="font-mono text-[11px]">{formatFileSize(totalBytes)}</span>
              </div>

              <div className="flex flex-wrap gap-2">
                {files.map((f, fIdx) => (
                  <div
                    key={f.id}
                    className={`flex max-w-full items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs ${
                      activeTab === 'split' && activeSplitFile?.id === f.id
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-900 dark:border-indigo-400 dark:bg-indigo-500/20 dark:text-indigo-100'
                        : 'border-slate-200 bg-white/90 text-slate-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (activeTab === 'split') setSplitFileId(f.id);
                      }}
                      className="min-w-0 truncate font-semibold max-w-[140px] cursor-pointer"
                      title={f.name}
                    >
                      {f.name}
                    </button>
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {f.pageCount}p · {formatFileSize(f.size)}
                    </span>
                    {activeTab === 'merge' && files.length > 1 ? (
                      <>
                        <button
                          type="button"
                          disabled={fIdx === 0}
                          aria-label={`Move ${f.name} up`}
                          onClick={() => handleMoveFile(f.id, -1)}
                          className="rounded p-0.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={fIdx === files.length - 1}
                          aria-label={`Move ${f.name} down`}
                          onClick={() => handleMoveFile(f.id, 1)}
                          className="rounded p-0.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`Remove ${f.name}`}
                      onClick={() => handleRemoveFile(f.id)}
                      className="rounded p-0.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {activeTab === 'merge' ? (
              /* MERGE MODE */
              <>
                <div
                  data-testid="merge-thumbnail-grid"
                  className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4"
                >
                  {pages.map((item, idx) => (
                    <div
                      key={item.uid}
                      draggable
                      data-testid={`merge-page-card-${idx}`}
                      onDragStart={() => handleDragStart(idx)}
                      onDragOver={(e) => handleDragOver(idx, e)}
                      onDrop={(e) => handleDrop(idx, e)}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`group flex flex-col rounded-2xl border p-2 transition-all ${
                        dragOverIndex === idx && dragIndex !== idx
                          ? 'border-indigo-500 bg-indigo-50/90 ring-2 ring-indigo-400/50 dark:bg-indigo-500/20'
                          : 'border-slate-200 bg-white/95 dark:border-white/15 dark:bg-slate-900/60'
                      }`}
                    >
                      <div className="relative mb-1.5 flex items-center justify-between gap-1 text-[10px]">
                        <span className="inline-flex items-center gap-0.5 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                          <GripVertical className="h-3 w-3 opacity-60" />
                          #{idx + 1}
                        </span>
                        <span
                          className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300 max-w-[92px]"
                          title={item.fileName}
                        >
                          {item.fileName}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handlePreviewZoom(item)}
                        className="relative h-32 w-full overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50 dark:border-white/10 dark:bg-slate-950/60 cursor-pointer"
                      >
                        <img
                          src={item.thumbUrl}
                          alt={`Page ${idx + 1}`}
                          style={{ transform: `rotate(${item.rotation}deg)` }}
                          className="h-full w-full object-contain transition-transform duration-150"
                        />
                        <span className="absolute bottom-1 right-1 rounded-md bg-slate-950/70 p-1 text-white opacity-90">
                          <ZoomIn className="h-3 w-3" />
                        </span>
                        {item.rotation > 0 ? (
                          <span className="absolute left-1 top-1 rounded bg-indigo-600 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                            {item.rotation}°
                          </span>
                        ) : null}
                      </button>

                      {/* Touch Reorder + Rotate + Delete */}
                      <div className="mt-2 grid grid-cols-4 gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          aria-label={`Move page ${idx + 1} left`}
                          onClick={() => handleMovePage(idx, -1)}
                          className="inline-flex h-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-30 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === pages.length - 1}
                          aria-label={`Move page ${idx + 1} right`}
                          onClick={() => handleMovePage(idx, 1)}
                          className="inline-flex h-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-30 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Rotate page ${idx + 1}`}
                          data-testid={`merge-rotate-${idx}`}
                          onClick={() => handleRotatePage(item.uid)}
                          className="inline-flex h-7 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-400/35 dark:bg-indigo-500/20 dark:text-indigo-200 cursor-pointer"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete page ${idx + 1}`}
                          data-testid={`merge-delete-${idx}`}
                          onClick={() => handleDeletePage(item.uid)}
                          className="inline-flex h-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Output & Combine */}
                <div className="flex flex-col gap-2.5 border-t border-slate-200/80 pt-3 sm:flex-row sm:items-center dark:border-white/10">
                  <div className="flex w-full items-center rounded-xl border border-slate-200 bg-white px-3 sm:flex-1 dark:border-white/15 dark:bg-white/[0.06]">
                    <input
                      type="text"
                      aria-label="Output PDF file name"
                      value={outputName}
                      onChange={(e) => setOutputName(e.target.value)}
                      placeholder="merged-document"
                      className="h-11 min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-900 focus:outline-none dark:text-white"
                    />
                    <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                      .pdf
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isProcessing || pages.length === 0}
                    data-testid="merge-export-btn"
                    onClick={() => void handleMergeExport()}
                    className="studio-indigo-violet-btn inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-6 text-sm font-bold text-white cursor-pointer disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    Merge &amp; Download ({pages.length}p)
                  </button>
                </div>
              </>
            ) : (
              /* SPLIT MODE */
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-200 bg-slate-100/90 p-1 dark:border-white/15 dark:bg-slate-900/70">
                  {(
                    [
                      { id: 'extract', label: 'Extract Selected' },
                      { id: 'every', label: 'Every Page (ZIP)' },
                      { id: 'range', label: 'Split by Range' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`split-mode-${opt.id}`}
                      aria-pressed={splitMode === opt.id}
                      onClick={() => {
                        setSplitMode(opt.id);
                        setErrorMsg(null);
                      }}
                      className={`h-9 rounded-xl px-2 text-[11.5px] font-bold transition-all cursor-pointer ${
                        splitMode === opt.id
                          ? 'bg-white text-indigo-800 shadow-sm dark:bg-indigo-500/35 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {splitMode === 'extract' ? (
                  <div className="space-y-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={extractRangeInput}
                        data-testid="split-extract-input"
                        onChange={(e) => setExtractRangeInput(e.target.value)}
                        placeholder={`Tap pages below or type range (e.g., 1-${Math.min(
                          3,
                          activeSplitFile?.pageCount ?? 1
                        )})`}
                        className="h-11 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none sm:flex-1 dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
                      />
                      <span className="shrink-0 font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300">
                        {selectedUids.size} tapped
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
                      {splitFilePages.map((p) => {
                        const checked = selectedUids.has(p.uid);
                        return (
                          <button
                            key={p.uid}
                            type="button"
                            onClick={() => toggleSelectSplitPage(p.uid)}
                            className={`relative rounded-xl border p-1.5 text-left transition-all cursor-pointer ${
                              checked
                                ? 'border-indigo-600 bg-indigo-50 ring-2 ring-indigo-400/50 dark:border-indigo-400 dark:bg-indigo-500/25'
                                : 'border-slate-200 bg-white dark:border-white/15 dark:bg-slate-900/60'
                            }`}
                          >
                            <img
                              src={p.thumbUrl}
                              alt={`Page ${p.origPageNum}`}
                              style={{ transform: `rotate(${p.rotation}deg)` }}
                              className="h-24 w-full rounded-lg bg-slate-50 object-contain"
                            />
                            <div className="mt-1 flex items-center justify-between text-[10.5px] font-bold">
                              <span>Page {p.origPageNum}</span>
                              {checked ? <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300" /> : null}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {splitMode === 'every' ? (
                  <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/70 p-4 text-sm text-indigo-900 dark:border-indigo-400/30 dark:bg-indigo-950/35 dark:text-indigo-100">
                    Exports all <strong>{activeSplitFile?.pageCount ?? 0}</strong> pages from{' '}
                    <strong>{activeSplitFile?.name}</strong> as separate single-page PDFs bundled inside one clean <code>.zip</code> file.
                  </div>
                ) : null}

                {splitMode === 'range' ? (
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                      Comma-separated page ranges (1–{activeSplitFile?.pageCount ?? 1})
                    </label>
                    <input
                      type="text"
                      value={splitRangeInput}
                      data-testid="split-range-input"
                      onChange={(e) => setSplitRangeInput(e.target.value)}
                      placeholder="e.g., 1-2, 3-5, 6"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Each range becomes its own PDF file bundled cleanly into one downloadable ZIP archive.
                    </p>
                  </div>
                ) : null}

                <div className="flex flex-col gap-2.5 border-t border-slate-200/80 pt-3 sm:flex-row sm:items-center dark:border-white/10">
                  <div className="flex w-full items-center rounded-xl border border-slate-200 bg-white px-3 sm:flex-1 dark:border-white/15 dark:bg-white/[0.06]">
                    <input
                      type="text"
                      aria-label="Split output file name"
                      value={outputName}
                      onChange={(e) => setOutputName(e.target.value)}
                      placeholder="split-document"
                      className="h-11 min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-900 focus:outline-none dark:text-white"
                    />
                    <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {splitMode === 'extract' ? '.pdf' : '.zip'}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isProcessing || !activeSplitFile}
                    data-testid="split-export-btn"
                    onClick={() => void handleSplitExport()}
                    className="studio-indigo-violet-btn inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-6 text-sm font-bold text-white cursor-pointer disabled:opacity-50"
                  >
                    {splitMode === 'every' ? (
                      <FolderArchive className="h-4 w-4" />
                    ) : (
                      <Scissors className="h-4 w-4" />
                    )}
                    {splitMode === 'extract'
                      ? 'Extract Selected PDF'
                      : splitMode === 'every'
                        ? 'Split All to ZIP'
                        : 'Split Ranges'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
