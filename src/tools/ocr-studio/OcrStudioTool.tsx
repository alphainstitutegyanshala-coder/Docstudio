import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  Check,
  Copy,
  CreditCard,
  Crop,
  Download,
  FileText,
  IdCard,
  ImagePlus,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  ScanLine,
  ScanText,
  Sparkles,
  Trash2,
  UserSquare2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useStudioChrome } from '../../context/StudioChromeContext';
import { formatFileSize, isSupportedImageFile, sanitizeFileName } from '../../utils/docMath';
import { readImageFile, triggerBlobDownload, type LoadedImageItem } from '../../utils/imageIo';
import {
  clearOcrSession,
  loadOcrSession,
  saveOcrSession,
  type StoredOcrPage,
} from '../../utils/ocrSessionStorage';
import {
  OCR_FONT_OPTIONS,
  OCR_LANGUAGE_OPTIONS,
  OCR_TEXT_COLORS,
  countTextStats,
  cropFigureFromImageSource,
  exportOcrDocument,
  getOcrFontCss,
  parseTextWithFigureMarkers,
  sanitizeMathToUnicode,
  type OcrAlign,
  type OcrExportFormat,
  type OcrFigure,
  type OcrFigureAlign,
  type OcrFontId,
  type OcrLanguage,
} from '../../utils/ocrStudio';
import {
  DEFAULT_SCAN_FILTER_SETTINGS,
  FULL_CORNERS,
  computeScanFilterCacheKey,
  enhanceScanImage,
  exportScanPagesToPdfBlob,
  getDefaultCropCornersForMode,
  normalizeRotation,
  type EnhancedScanResult,
  type PdfMargin,
  type PdfPageSize,
  type ScanCornerPoints,
  type ScanDocMode,
  type ScanEnhancePreset,
  type ScanFilterSettings,
  type ScanPageRotation,
  type ScanPageSide,
} from '../../utils/scanEnhancer';
import { CropFigureModal } from './CropFigureModal';
import { LiveCameraModal } from './LiveCameraModal';
import { PerspectiveCropModal } from './PerspectiveCropModal';

type ScannerMode = 'scan' | 'ocr';

interface ScannedPage {
  id: string;
  source: LoadedImageItem;
  corners: ScanCornerPoints;
  rotation: ScanPageRotation;
  side?: ScanPageSide;
  cacheKey?: string;
  cachedResult?: EnhancedScanResult;
}

interface PendingCropTarget {
  pageId: string;
  autoDetectOnOpen: boolean;
  title?: string;
  subtitle?: string;
}

interface ApiFigurePayload {
  id?: string;
  label?: string;
  box_2d?: [number, number, number, number];
}

const EXPORT_FORMATS: readonly {
  id: OcrExportFormat;
  label: string;
  sublabel: string;
}[] = [
  { id: 'pdf', label: 'A4 PDF', sublabel: 'Crisp & compact' },
  { id: 'txt', label: 'TXT', sublabel: 'Plain text' },
  { id: 'png', label: 'PNG', sublabel: 'High-res 200 DPI' },
  { id: 'jpg', label: 'JPG', sublabel: 'Small photo file' },
];

const ALIGN_OPTIONS: readonly { id: OcrAlign; label: string; icon: typeof AlignLeft }[] = [
  { id: 'left', label: 'Left', icon: AlignLeft },
  { id: 'center', label: 'Center', icon: AlignCenter },
  { id: 'justify', label: 'Justify', icon: AlignJustify },
];

const FIG_ALIGN_OPTIONS: readonly { id: OcrFigureAlign; label: string; icon: typeof AlignLeft }[] = [
  { id: 'left', label: 'Left', icon: AlignLeft },
  { id: 'center', label: 'Center', icon: AlignCenter },
  { id: 'right', label: 'Right', icon: AlignRight },
];

const DOC_MODE_OPTIONS: readonly {
  id: ScanDocMode;
  label: string;
  shortLabel: string;
  icon: typeof FileText;
}[] = [
  { id: 'a4', label: 'A4 Document', shortLabel: 'A4 Doc', icon: FileText },
  { id: 'aadhaar', label: 'Aadhaar Card', shortLabel: 'Aadhaar', icon: IdCard },
  { id: 'pan', label: 'PAN Card', shortLabel: 'PAN Card', icon: CreditCard },
  { id: 'passbook', label: 'Passbook', shortLabel: 'Passbook', icon: BookOpen },
  { id: 'passport', label: 'Passport Photo', shortLabel: 'Passport', icon: UserSquare2 },
];

const SCAN_PRESETS: readonly { id: ScanEnhancePreset; label: string; sublabel: string }[] = [
  { id: 'original', label: 'Original', sublabel: 'Natural photo' },
  { id: 'light', label: 'Light Enhance', sublabel: 'Subtle clean' },
  { id: 'magic', label: 'Magic Color', sublabel: 'Crisp & vivid' },
  { id: 'bw', label: 'B&W', sublabel: 'Print ready' },
];

const PDF_PAGE_SIZE_OPTIONS: readonly { id: PdfPageSize; label: string }[] = [
  { id: 'a4', label: 'A4' },
  { id: 'fit', label: 'Fit to Image' },
];

const PDF_MARGIN_OPTIONS: readonly { id: PdfMargin; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'small', label: 'Small' },
  { id: 'normal', label: 'Normal' },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read image file.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function getNextFigureIndex(existing: ReadonlyArray<OcrFigure>): number {
  let maxIdx = 0;
  for (const fig of existing) {
    const m = /^FIG_(\d+)$/i.exec(fig.id);
    if (m) maxIdx = Math.max(maxIdx, Number(m[1]));
  }
  return maxIdx + 1;
}

let pageIdSeq = 1;
function makePageId(): string {
  pageIdSeq += 1;
  return `scan-page-${Date.now()}-${pageIdSeq}`;
}

export function OcrStudioTool() {
  const { onSelectTool } = useStudioChrome();
  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [mode, setMode] = useState<ScannerMode>('scan');
  const [docMode, setDocMode] = useState<ScanDocMode>('a4');
  const [filterSettings, setFilterSettings] = useState<ScanFilterSettings>({
    ...DEFAULT_SCAN_FILTER_SETTINGS,
  });
  const [debouncedFilter, setDebouncedFilter] = useState<ScanFilterSettings>({
    ...DEFAULT_SCAN_FILTER_SETTINGS,
  });
  const [pdfPageSize, setPdfPageSize] = useState<PdfPageSize>('a4');
  const [pdfMargin, setPdfMargin] = useState<PdfMargin>('small');

  const [isEnhancing, setIsEnhancing] = useState(false);
  const [isExportingScanPdf, setIsExportingScanPdf] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [retakePageId, setRetakePageId] = useState<string | null>(null);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [pendingCrop, setPendingCrop] = useState<PendingCropTarget | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // OCR state
  const [language, setLanguage] = useState<OcrLanguage>('auto');
  const [isScanningOcr, setIsScanningOcr] = useState(false);
  const [scanProgressLabel, setScanProgressLabel] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Editable Text & Font Studio state
  const [text, setText] = useState('');
  const [figures, setFigures] = useState<OcrFigure[]>([]);
  const [fontFamily, setFontFamily] = useState<OcrFontId>('sans');
  const [fontSizePt, setFontSizePt] = useState(14);
  const [lineSpacing, setLineSpacing] = useState(1.65);
  const [textColor, setTextColor] = useState('#0f172a');
  const [align, setAlign] = useState<OcrAlign>('left');

  // Export state
  const [fileName, setFileName] = useState('scanned-notes');
  const [exportFormat, setExportFormat] = useState<OcrExportFormat>('pdf');
  const [isExporting, setIsExporting] = useState(false);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const phoneCameraInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const pagesRef = useRef<ScannedPage[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  pagesRef.current = pages;

  // Smooth debounce for slider drags so mobile preview stays responsive
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedFilter(filterSettings);
    }, 110);
    return () => window.clearTimeout(timer);
  }, [filterSettings]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  const persistSessionNow = useCallback(async () => {
    try {
      const storedPages: StoredOcrPage[] = pagesRef.current.map((p) => ({
        id: p.id,
        name: p.source.name,
        mimeType: p.source.mimeType,
        width: p.source.width,
        height: p.source.height,
        size: p.source.size,
        blob: p.source.file,
        corners: p.corners,
        rotation: p.rotation,
        side: p.side,
      }));
      await saveOcrSession({
        version: 1,
        savedAt: Date.now(),
        pages: storedPages,
        activePageId,
        mode,
        docMode,
        scanPreset: filterSettings.preset,
        filterSettings,
        pdfPageSize,
        pdfMargin,
        language,
        text,
        figures,
        fontFamily,
        fontSizePt,
        lineSpacing,
        textColor,
        align,
        fileName,
        exportFormat,
      });
    } catch {
      // Non-fatal persistence failure
    }
  }, [
    activePageId,
    align,
    docMode,
    exportFormat,
    figures,
    fileName,
    filterSettings,
    fontFamily,
    fontSizePt,
    language,
    lineSpacing,
    mode,
    pdfMargin,
    pdfPageSize,
    text,
    textColor,
  ]);

  // Restore saved session on mount (protects against Android Chrome killing tab during native camera photo capture)
  useEffect(() => {
    let cancelled = false;
    loadOcrSession()
      .then(async (session) => {
        if (cancelled || !session) {
          setHydrated(true);
          return;
        }
        const restoredPages: ScannedPage[] = [];
        for (const sp of session.pages) {
          try {
            let file: File | null = null;
            if (sp.blob instanceof Blob) {
              file = new File([sp.blob], sp.name, { type: sp.mimeType || sp.blob.type || 'image/jpeg' });
            } else if (sp.dataUrl) {
              const b = await (await fetch(sp.dataUrl)).blob();
              file = new File([b], sp.name, { type: sp.mimeType || b.type || 'image/jpeg' });
            }
            if (file) {
              const loaded = await readImageFile(file);
              restoredPages.push({
                id: sp.id,
                source: loaded,
                corners: sp.corners ?? FULL_CORNERS,
                rotation: sp.rotation ?? 0,
                side: sp.side,
              });
            }
          } catch {
            // Skip unreadable restored page
          }
        }
        if (cancelled) {
          restoredPages.forEach((p) => URL.revokeObjectURL(p.source.previewUrl));
          return;
        }
        if (restoredPages.length > 0 || session.text.trim() || session.figures.length > 0) {
          setPages(restoredPages);
          setActivePageId(
            session.activePageId && restoredPages.some((p) => p.id === session.activePageId)
              ? session.activePageId
              : restoredPages[0]?.id ?? null
          );
          setMode(session.mode);
          if (session.docMode && session.docMode !== 'passport') {
            setDocMode(session.docMode);
          }
          if (session.filterSettings) {
            setFilterSettings(session.filterSettings);
            setDebouncedFilter(session.filterSettings);
          } else {
            const legacy: ScanFilterSettings = {
              ...DEFAULT_SCAN_FILTER_SETTINGS,
              preset: session.scanPreset || 'magic',
            };
            setFilterSettings(legacy);
            setDebouncedFilter(legacy);
          }
          if (session.pdfPageSize) setPdfPageSize(session.pdfPageSize);
          if (session.pdfMargin) setPdfMargin(session.pdfMargin);
          setLanguage(session.language);
          setText(session.text);
          setFigures(session.figures ?? []);
          setFontFamily(session.fontFamily);
          setFontSizePt(session.fontSizePt);
          setLineSpacing(session.lineSpacing);
          setTextColor(session.textColor);
          setAlign(session.align);
          setFileName(session.fileName || 'scanned-notes');
          setExportFormat(session.exportFormat || 'pdf');
        }
        setHydrated(true);
      })
      .catch(() => {
        if (!cancelled) setHydrated(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced auto-save after hydration
  useEffect(() => {
    if (!hydrated) return;
    if (pages.length === 0 && !text.trim() && figures.length === 0) return;

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      void persistSessionNow();
    }, 180);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [hydrated, pages, text, figures, persistSessionNow]);

  useEffect(() => {
    return () => {
      for (const page of pagesRef.current) {
        if (page.source.previewUrl) {
          URL.revokeObjectURL(page.source.previewUrl);
        }
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const activePage = pages.find((p) => p.id === activePageId) ?? pages[0] ?? null;
  const activeFilterKey = activePage
    ? computeScanFilterCacheKey(debouncedFilter, activePage.corners, activePage.rotation)
    : '';

  // Automatically compute enhanced warped preview for active page whenever filter, crop, or rotation changes
  useEffect(() => {
    if (!activePage || mode !== 'scan') return;
    if (activePage.cacheKey === activeFilterKey && activePage.cachedResult) return;

    let cancelled = false;
    setIsEnhancing(true);
    enhanceScanImage(activePage.source, debouncedFilter, activePage.corners, activePage.rotation)
      .then((result) => {
        if (cancelled) return;
        setPages((prev) =>
          prev.map((p) =>
            p.id === activePage.id
              ? { ...p, cacheKey: activeFilterKey, cachedResult: result }
              : p
          )
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(err instanceof Error ? err.message : 'Could not enhance page.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsEnhancing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeFilterKey, activePage, debouncedFilter, mode]);

  const handleSelectDocMode = (nextMode: ScanDocMode) => {
    if (nextMode === 'passport') {
      if (onSelectTool) {
        onSelectTool('background-studio');
        showToast('Opened Passport Photo Maker');
      } else {
        showToast('Open Background & Passport Maker from Home');
      }
      return;
    }

    setDocMode(nextMode);
    if (nextMode === 'aadhaar') {
      setFileName('aadhaar-card-a4');
      setPdfPageSize('a4');
      showToast('Aadhaar mode: Scan Front → Back onto 1 A4 page');
    } else if (nextMode === 'pan') {
      setFileName('pan-card-a4');
      setPdfPageSize('a4');
      showToast('PAN mode: Real ID size on 1 A4 page');
    } else if (nextMode === 'passbook') {
      setFileName('passbook-scan');
      showToast('Passbook mode: Wide landscape preset');
    } else {
      showToast('A4 Document mode selected');
    }
  };

  const getNextCardSide = (existingCount: number): ScanPageSide | undefined => {
    if (docMode !== 'aadhaar' && docMode !== 'pan') return undefined;
    if (existingCount === 0) return 'front';
    if (existingCount === 1) return 'back';
    return existingCount % 2 === 0 ? 'front' : 'back';
  };

  const getCameraStepLabel = (): string => {
    if (retakePageId) {
      const idx = pages.findIndex((p) => p.id === retakePageId);
      if (idx >= 0) return `Retake Page ${idx + 1}`;
    }
    if (docMode === 'aadhaar') {
      return pages.length === 0 ? 'Step 1: Scan Front Side' : 'Step 2: Scan Back Side';
    }
    if (docMode === 'pan') {
      return pages.length === 0 ? 'Scan PAN Front Side' : 'Scan PAN Back (Optional)';
    }
    if (docMode === 'passbook') return 'Scan Passbook Page';
    return 'Document Camera';
  };

  const addImageFiles = async (
    files: File[],
    options?: { openCropAfter?: boolean; replacePageId?: string | null }
  ) => {
    const validFiles = files.filter((f) => isSupportedImageFile(f));
    if (validFiles.length === 0) {
      setErrorMessage('Please choose JPG, PNG, or WEBP photos of your notes.');
      return;
    }

    setErrorMessage(null);

    // Handle replacing a specific page (Retake flow)
    if (options?.replacePageId) {
      try {
        const loaded = await readImageFile(validFiles[0]);
        const defaultCorners = getDefaultCropCornersForMode(docMode, loaded.width, loaded.height);
        setPages((prev) =>
          prev.map((p) => {
            if (p.id !== options.replacePageId) return p;
            if (p.source.previewUrl) URL.revokeObjectURL(p.source.previewUrl);
            return {
              ...p,
              source: loaded,
              corners: defaultCorners,
              rotation: 0,
              cacheKey: undefined,
              cachedResult: undefined,
            };
          })
        );
        setActivePageId(options.replacePageId);
        setPendingCrop({
          pageId: options.replacePageId,
          autoDetectOnOpen: true,
          title: 'Crop Retaken Page',
        });
        showToast('Page replaced — adjust crop corners');
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Could not load replacement photo.');
      }
      return;
    }

    const created: ScannedPage[] = [];
    const priorCount = pagesRef.current.length;
    for (let i = 0; i < validFiles.length; i += 1) {
      const file = validFiles[i];
      try {
        const loaded = await readImageFile(file);
        const side = getNextCardSide(priorCount + created.length);
        const defaultCorners =
          docMode === 'aadhaar' || docMode === 'pan' || docMode === 'passbook'
            ? getDefaultCropCornersForMode(docMode, loaded.width, loaded.height)
            : FULL_CORNERS;
        created.push({
          id: makePageId(),
          source: loaded,
          corners: defaultCorners,
          rotation: 0,
          side,
        });
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Could not load image.');
      }
    }

    if (created.length === 0) return;

    setPages((prev) => [...prev, ...created]);
    const lastCreated = created[created.length - 1];
    setActivePageId(lastCreated.id);

    if (priorCount === 0 && docMode === 'a4') {
      const base = created[0].source.name.replace(/\.[^./\\]+$/, '');
      if (base) setFileName(`${base}-scan`);
    }

    if (options?.openCropAfter && created.length === 1) {
      const sideTitle =
        lastCreated.side === 'front'
          ? `Crop ${docMode === 'pan' ? 'PAN' : 'Aadhaar'} Front`
          : lastCreated.side === 'back'
            ? `Crop ${docMode === 'pan' ? 'PAN' : 'Aadhaar'} Back`
            : 'Crop & Straighten';
      setPendingCrop({
        pageId: lastCreated.id,
        autoDetectOnOpen: true,
        title: sideTitle,
      });
    }

    showToast(
      created.length === 1
        ? lastCreated.side
          ? `${lastCreated.side === 'front' ? 'Front' : 'Back'} side added`
          : `Page ${priorCount + 1} added`
        : `${created.length} pages added`
    );
  };

  const handleSelectGallery = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0) return;
    const replaceId = retakePageId;
    setRetakePageId(null);
    await addImageFiles(fileList, {
      replacePageId: replaceId,
      openCropAfter: fileList.length === 1 && docMode !== 'a4',
    });
  };

  const handleOpenPhoneCamera = async () => {
    await persistSessionNow();
    phoneCameraInputRef.current?.click();
  };

  const handleCameraKeepAndEdit = (file: File) => {
    const replaceId = retakePageId;
    setRetakePageId(null);
    setCameraOpen(false);
    void addImageFiles([file], {
      replacePageId: replaceId,
      openCropAfter: true,
    });
  };

  const handlePerspectiveCropConfirm = (result: {
    corners: ScanCornerPoints;
    rotation: ScanPageRotation;
  }) => {
    const targetId = pendingCrop?.pageId;
    setPendingCrop(null);
    if (!targetId) return;

    setPages((prev) =>
      prev.map((p) =>
        p.id === targetId
          ? {
              ...p,
              corners: result.corners,
              rotation: result.rotation,
              cacheKey: undefined,
              cachedResult: undefined,
            }
          : p
      )
    );
    showToast('Crop & perspective applied');
  };

  const handleRotatePage = (pageId: string) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === pageId
          ? {
              ...p,
              rotation: normalizeRotation(p.rotation + 90),
              cacheKey: undefined,
              cachedResult: undefined,
            }
          : p
      )
    );
  };

  const handleRetakePage = (pageId: string) => {
    setRetakePageId(pageId);
    setActivePageId(pageId);
    setCameraOpen(true);
  };

  const handleMovePage = (pageId: string, direction: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === pageId);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleDeletePage = (pageId: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === pageId);
      if (target?.source.previewUrl) {
        URL.revokeObjectURL(target.source.previewUrl);
      }
      const next = prev.filter((p) => p.id !== pageId);
      if (activePageId === pageId) {
        setActivePageId(next[0]?.id ?? null);
      }
      return next;
    });
    setErrorMessage(null);
  };

  const handleClearAllPages = () => {
    for (const p of pages) {
      if (p.source.previewUrl) URL.revokeObjectURL(p.source.previewUrl);
    }
    setPages([]);
    setActivePageId(null);
    setFigures([]);
    setText('');
    setErrorMessage(null);
    void clearOcrSession();
  };

  const handleExportScanPdf = async () => {
    if (pages.length === 0 || isExportingScanPdf) return;
    setIsExportingScanPdf(true);
    setErrorMessage(null);

    try {
      const renderedPages: Array<{
        dataUrl: string;
        width: number;
        height: number;
        side?: ScanPageSide;
      }> = [];
      const updatedMap = new Map<string, { key: string; result: EnhancedScanResult }>();

      for (const page of pages) {
        const key = computeScanFilterCacheKey(filterSettings, page.corners, page.rotation);
        let result = page.cacheKey === key ? page.cachedResult : undefined;
        if (!result) {
          result = await enhanceScanImage(page.source, filterSettings, page.corners, page.rotation);
          updatedMap.set(page.id, { key, result });
        }
        renderedPages.push({
          dataUrl: result.dataUrl,
          width: result.width,
          height: result.height,
          side: page.side,
        });
      }

      if (updatedMap.size > 0) {
        setPages((prev) =>
          prev.map((p) => {
            const added = updatedMap.get(p.id);
            return added ? { ...p, cacheKey: added.key, cachedResult: added.result } : p;
          })
        );
      }

      const { blob, pages: count } = await exportScanPagesToPdfBlob(renderedPages, {
        docMode,
        pageSize: pdfPageSize,
        margin: pdfMargin,
      });
      const outputName = sanitizeFileName(fileName, 'scanned-notes', 'pdf');
      triggerBlobDownload(blob, outputName);
      showToast(
        `Scanned PDF saved (${formatFileSize(blob.size)}, ${count} page${count === 1 ? '' : 's'})`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not export scanned PDF.');
    } finally {
      setIsExportingScanPdf(false);
    }
  };

  const requestOcrForPage = async (
    page: ScannedPage
  ): Promise<{ text: string; figures: ApiFigurePayload[] }> => {
    const imageBase64 = await fileToBase64(page.source.file);
    const response = await fetch('/api/ocr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64,
        mimeType: page.source.mimeType,
        language,
      }),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      text?: string;
      figures?: ApiFigurePayload[];
      error?: string;
    };

    if (!response.ok) {
      throw new Error(payload.error || 'Could not scan handwriting. Please try again.');
    }

    return {
      text: sanitizeMathToUnicode((payload.text ?? '').trim()),
      figures: Array.isArray(payload.figures) ? payload.figures : [],
    };
  };

  const handleScanOcr = async (scanAll: boolean) => {
    const targets = scanAll ? pages : activePage ? [activePage] : [];
    if (targets.length === 0 || isScanningOcr) return;

    setErrorMessage(null);
    setIsScanningOcr(true);

    try {
      const results: string[] = [];
      const croppedFigures: OcrFigure[] = [];
      let nextFigIdx = 1;

      for (let i = 0; i < targets.length; i += 1) {
        const page = targets[i];
        setScanProgressLabel(
          targets.length > 1
            ? `Scanning page ${i + 1} of ${targets.length}…`
            : 'Scanning text & diagrams…'
        );
        const extracted = await requestOcrForPage(page);
        let pageText = extracted.text;

        // Crop every detected diagram from original high-res photo with ~3.5% safety padding
        for (const rawFig of extracted.figures) {
          if (!rawFig?.box_2d || rawFig.box_2d.length !== 4) continue;
          const oldId = (rawFig.id ?? '').toUpperCase();
          const newId = `FIG_${nextFigIdx++}`;

          if (oldId && oldId !== newId) {
            const re = new RegExp(`\\[\\[\\s*${oldId}\\s*\\]\\]`, 'gi');
            pageText = pageText.replace(re, `[[${newId}]]`);
          }

          try {
            const cropped = await cropFigureFromImageSource(
              page.source.previewUrl,
              rawFig.box_2d,
              {
                id: newId,
                label: rawFig.label || `Diagram ${nextFigIdx - 1}`,
                sourcePageId: page.id,
                padRatio: 0.045,
              }
            );
            croppedFigures.push(cropped);

            // Ensure marker is present in text so the figure displays immediately
            const markerCheck = new RegExp(`\\[\\[\\s*${newId}\\s*\\]\\]`, 'i');
            if (!markerCheck.test(pageText)) {
              pageText = pageText ? `${pageText}\n\n[[${newId}]]` : `[[${newId}]]`;
            }
          } catch {
            // Skip unreadable crop gracefully
          }
        }

        if (pageText) {
          results.push(
            targets.length > 1 ? `— Page ${i + 1} —\n${pageText}` : pageText
          );
        }
      }

      const combined = results.join('\n\n').trim();
      if (!combined && croppedFigures.length === 0) {
        setErrorMessage(
          'No readable handwriting or diagrams were detected. Try better lighting or a closer shot.'
        );
        return;
      }

      setText(combined);
      setFigures(croppedFigures);
      if (/[\u0900-\u097F]/.test(combined)) {
        setFontFamily('devanagari');
      }

      const figNote =
        croppedFigures.length > 0
          ? ` + ${croppedFigures.length} diagram${croppedFigures.length === 1 ? '' : 's'}`
          : '';
      showToast(
        targets.length > 1
          ? `${targets.length} pages scanned${figNote}!`
          : `Converted cleanly${figNote}!`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to scan handwriting. Please try again.'
      );
    } finally {
      setIsScanningOcr(false);
      setScanProgressLabel('');
    }
  };

  const insertMarkerAtCursor = (figId: string) => {
    const marker = `[[${figId}]]`;
    const textarea = editorRef.current;
    if (!textarea) {
      setText((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${marker}` : marker));
      return;
    }

    const start = textarea.selectionStart ?? text.length;
    const end = textarea.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const padBefore = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
    const padAfter = after.length > 0 && !after.startsWith('\n') ? '\n' : '';
    const next = `${before}${padBefore}${marker}${padAfter}${after}`;
    setText(next);
    showToast(`Inserted ${marker}`);

    window.requestAnimationFrame(() => {
      const pos = before.length + padBefore.length + marker.length + padAfter.length;
      textarea.focus();
      textarea.setSelectionRange(pos, pos);
    });
  };

  const handleManualCropConfirm = async (payload: {
    pageId: string;
    previewUrl: string;
    box2d: [number, number, number, number];
    label: string;
  }) => {
    setCropModalOpen(false);
    try {
      const nextNum = getNextFigureIndex(figures);
      const figId = `FIG_${nextNum}`;
      const cropped = await cropFigureFromImageSource(payload.previewUrl, payload.box2d, {
        id: figId,
        label: payload.label || `Diagram ${nextNum}`,
        sourcePageId: payload.pageId,
        padRatio: 0.01,
      });
      setFigures((prev) => [...prev, cropped]);
      insertMarkerAtCursor(figId);
      showToast(`Added ${cropped.label} (${figId})`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not crop diagram.');
    }
  };

  const handleUpdateFigure = (figId: string, patch: Partial<OcrFigure>) => {
    setFigures((prev) => prev.map((f) => (f.id === figId ? { ...f, ...patch } : f)));
  };

  const handleDeleteFigure = (figId: string) => {
    setFigures((prev) => prev.filter((f) => f.id !== figId));
    setText((prev) =>
      prev
        .replace(new RegExp(`\\n?\\[\\[\\s*${figId}\\s*\\]\\]\\n?`, 'gi'), '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    );
    showToast(`Removed ${figId}`);
  };

  const handleCopyText = async () => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(sanitizeMathToUnicode(text));
      setCopied(true);
      showToast('Copied clean text to clipboard');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMessage('Copy permission blocked by browser. Select and copy text manually.');
    }
  };

  const handleDownloadOcr = async () => {
    if ((!text.trim() && figures.length === 0) || isExporting) return;
    setIsExporting(true);
    setErrorMessage(null);
    try {
      const { blob, ext, pages: pageCount } = await exportOcrDocument(
        text,
        { fontFamily, fontSizePt, lineSpacing, textColor, align },
        exportFormat,
        figures
      );
      const outputName = sanitizeFileName(fileName, 'handwritten-notes', ext);
      triggerBlobDownload(blob, outputName);
      showToast(
        `${ext.toUpperCase()} saved (${formatFileSize(blob.size)}${
          pageCount > 1 && ext === 'pdf' ? `, ${pageCount} pages` : ''
        })`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const stats = countTextStats(text);
  const activeFontCss = getOcrFontCss(fontFamily);
  const previewSrc =
    mode === 'scan' && activePage?.cachedResult
      ? activePage.cachedResult.dataUrl
      : activePage?.source.previewUrl;

  const cropTargetPage = pendingCrop
    ? pages.find((p) => p.id === pendingCrop.pageId) ?? null
    : null;

  const previewSegments = parseTextWithFigureMarkers(
    sanitizeMathToUnicode(text),
    figures
  );

  const isIdCardMode = docMode === 'aadhaar' || docMode === 'pan';
  const hasFilterChanges =
    filterSettings.brightness !== 0 ||
    filterSettings.contrast !== 0 ||
    filterSettings.intensity !== 100;

  return (
    <section
      aria-labelledby="ocr-studio-heading"
      className="mx-auto flex w-full max-w-5xl flex-col gap-5 sm:gap-6"
    >
      {/* Hidden gallery input (multi-page) */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => void handleSelectGallery(e)}
        className="sr-only"
      />
      {/* Hidden native phone camera fallback (Android reload-safe via IndexedDB) */}
      <input
        ref={phoneCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handleSelectGallery(e)}
        className="sr-only"
      />

      {/* In-App Live Camera Modal (with persistent torch, framing guide, auto-capture, review/retake) */}
      <LiveCameraModal
        open={cameraOpen}
        pageCount={pages.length}
        docMode={docMode}
        stepLabel={getCameraStepLabel()}
        onClose={() => {
          setCameraOpen(false);
          setRetakePageId(null);
        }}
        onCapture={handleCameraKeepAndEdit}
        onOpenPhoneCamera={() => void handleOpenPhoneCamera()}
        onOpenGallery={() => galleryInputRef.current?.click()}
      />

      {/* 4-Corner Perspective Crop Modal */}
      <PerspectiveCropModal
        open={Boolean(cropTargetPage)}
        imageSrc={cropTargetPage?.source.previewUrl ?? null}
        imageWidth={cropTargetPage?.source.width ?? 1000}
        imageHeight={cropTargetPage?.source.height ?? 1000}
        docMode={docMode}
        initialCorners={cropTargetPage?.corners}
        initialRotation={cropTargetPage?.rotation ?? 0}
        title={pendingCrop?.title || 'Crop & Straighten'}
        autoDetectOnOpen={Boolean(pendingCrop?.autoDetectOnOpen)}
        onCancel={() => setPendingCrop(null)}
        onConfirm={handlePerspectiveCropConfirm}
      />

      {/* Manual Crop Figure Modal */}
      <CropFigureModal
        open={cropModalOpen}
        pages={pages.map((p, idx) => ({
          id: p.id,
          label: `Page ${idx + 1}`,
          previewUrl: p.cachedResult?.dataUrl || p.source.previewUrl,
        }))}
        initialPageId={activePage?.id ?? null}
        suggestedLabel={`Diagram ${getNextFigureIndex(figures)}`}
        onClose={() => setCropModalOpen(false)}
        onConfirm={(payload) => void handleManualCropConfirm(payload)}
      />

      {/* Heading */}
      <div className="flex items-start gap-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 via-fuchsia-500 to-rose-500 text-white shadow-lg shadow-rose-500/35">
          <ScanText className="h-6 w-6" strokeWidth={2.2} aria-hidden="true" />
        </div>
        <div>
          <h1
            id="ocr-studio-heading"
            className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white"
          >
            Handwriting & Copy Scanner
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
            Capture multi-page notes with live camera: export shadow-free PDFs or convert Hindi, English, math & diagrams into clean editable A4 notes.
          </p>
        </div>
      </div>

      {/* Toast */}
      {toastMessage ? (
        <div
          role="status"
          data-testid="ocr-toast"
          className="fixed bottom-4 right-4 z-40 inline-flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{toastMessage}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          data-testid="ocr-error"
          className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200"
        >
          {errorMessage}
        </div>
      ) : null}

      {/* STEP 1: Multi-Page Capture & Mode Switcher */}
      <div className="studio-card rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            1. Scan Pages {pages.length > 0 ? `(${pages.length})` : ''}
          </h2>

          {/* Mode Toggle: Enhanced Scan vs AI Editable Text */}
          <div className="inline-flex rounded-2xl border border-slate-200 bg-slate-100/90 p-1 dark:border-white/15 dark:bg-slate-900/70">
            <button
              type="button"
              data-testid="ocr-mode-scan"
              aria-pressed={mode === 'scan'}
              onClick={() => setMode('scan')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-all cursor-pointer ${
                mode === 'scan'
                  ? 'bg-gradient-to-r from-purple-600 to-rose-500 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
              Enhanced Scan
            </button>
            <button
              type="button"
              data-testid="ocr-mode-ocr"
              aria-pressed={mode === 'ocr'}
              onClick={() => setMode('ocr')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-all cursor-pointer ${
                mode === 'ocr'
                  ? 'bg-gradient-to-r from-purple-600 to-rose-500 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              AI Editable Text
            </button>
          </div>
        </div>

        {/* Document Mode Selector Pills */}
        <div
          role="group"
          aria-label="Document scan mode"
          data-testid="ocr-doc-mode-strip"
          className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 sm:gap-2"
        >
          {DOC_MODE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = docMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`ocr-doc-mode-${opt.id}`}
                aria-pressed={active}
                onClick={() => handleSelectDocMode(opt.id)}
                className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-2 text-[11.5px] font-bold transition-all cursor-pointer ${
                  active
                    ? 'border-fuchsia-500 bg-gradient-to-r from-purple-600 to-rose-500 text-white shadow-sm shadow-fuchsia-500/25'
                    : opt.id === 'passport'
                      ? 'border-sky-300/80 bg-sky-50/80 text-sky-800 hover:bg-sky-100 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{opt.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Guided Front -> Back Banner for Aadhaar & PAN */}
        {isIdCardMode ? (
          <div
            data-testid="ocr-id-guide-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-fuchsia-300/75 bg-fuchsia-50/80 px-3.5 py-2.5 text-xs dark:border-fuchsia-400/35 dark:bg-fuchsia-500/15"
          >
            <div className="flex items-center gap-2 font-bold text-fuchsia-900 dark:text-rose-100">
              <IdCard className="h-4 w-4 shrink-0 text-fuchsia-600 dark:text-rose-300" />
              <span>
                {docMode === 'aadhaar'
                  ? pages.length === 0
                    ? 'Step 1 of 2: Scan Front Side of Aadhaar Card'
                    : pages.length === 1
                      ? 'Step 2 of 2: Scan Back Side of Aadhaar Card'
                      : 'Front & Back ready — stacked at real ID size on 1 A4 PDF page'
                  : pages.length === 0
                    ? 'Step 1: Scan Front Side of PAN Card'
                    : pages.length === 1
                      ? 'Front captured — optionally scan Back Side, or export now'
                      : 'Front & Back ready — stacked at real ID size on 1 A4 PDF page'}
              </span>
            </div>
            <span className="font-mono text-[10.5px] font-semibold text-fuchsia-700 dark:text-rose-200">
              85.6 × 54 mm
            </span>
          </div>
        ) : null}

        {pages.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-fuchsia-300/80 bg-gradient-to-br from-purple-50/70 via-white/70 to-rose-50/70 px-5 py-9 text-center dark:border-fuchsia-400/35 dark:from-purple-950/30 dark:via-slate-900/40 dark:to-rose-950/25">
            <div className="mb-3 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-rose-500 text-white shadow-lg shadow-fuchsia-500/30">
              <Camera className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-base font-bold text-slate-900 dark:text-white">
              {docMode === 'aadhaar'
                ? 'Step 1: Scan Front Side of Aadhaar'
                : docMode === 'pan'
                  ? 'Scan Front Side of PAN Card'
                  : docMode === 'passbook'
                    ? 'Scan Bank Passbook Page'
                    : 'Capture or upload notebook pages'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-300">
              {docMode === 'aadhaar' || docMode === 'pan'
                ? 'Review clarity, auto-crop corners cleanly, and place Front + Back at real card proportions on a single A4 PDF page.'
                : docMode === 'passbook'
                  ? 'Wide landscape frame keeps account numbers and transaction lines crisp and flat on A4.'
                  : 'Review every shot, flatten tilted corners with 4-corner perspective crop, adjust filters gently, and export compact PDFs.'}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                data-testid="ocr-camera-btn"
                onClick={() => {
                  setRetakePageId(null);
                  setCameraOpen(true);
                }}
                className="studio-purple-rose-btn inline-flex h-11 items-center gap-2 rounded-2xl px-5 text-sm font-bold text-white cursor-pointer"
              >
                <Camera className="h-4.5 w-4.5" aria-hidden="true" />
                {docMode === 'aadhaar' || docMode === 'pan'
                  ? 'Scan Front Side'
                  : 'Open Live Camera'}
              </button>
              <button
                type="button"
                data-testid="ocr-upload-btn"
                onClick={() => {
                  setRetakePageId(null);
                  galleryInputRef.current?.click();
                }}
                className="inline-flex h-11 items-center gap-2 rounded-2xl border border-slate-300/90 bg-white px-5 text-sm font-bold text-slate-800 shadow-sm hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <ImagePlus className="h-4.5 w-4.5 text-rose-500" aria-hidden="true" />
                Choose from Gallery
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Active Page Preview + Controls */}
            <div className="flex flex-col gap-4 sm:flex-row">
              <div className="flex w-full sm:w-60 shrink-0 flex-col gap-2">
                <div className="relative h-60 sm:h-64 w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-white/15 dark:bg-slate-900">
                  {previewSrc ? (
                    <img
                      src={previewSrc}
                      alt={`Scanned page ${pages.findIndex((p) => p.id === activePage?.id) + 1} preview`}
                      className="h-full w-full object-contain"
                    />
                  ) : null}

                  {isEnhancing && mode === 'scan' ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-slate-950/45 text-white">
                      <Loader2 className="h-6 w-6 animate-spin text-fuchsia-300" aria-hidden="true" />
                      <span className="text-[11px] font-bold">Updating preview…</span>
                    </div>
                  ) : null}

                  {isScanningOcr ? (
                    <div
                      data-testid="ocr-scanning-overlay"
                      className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/65 text-white"
                    >
                      <Loader2 className="h-7 w-7 animate-spin text-rose-300" aria-hidden="true" />
                      <span className="text-xs font-bold">{scanProgressLabel || 'Scanning…'}</span>
                    </div>
                  ) : null}

                  {activePage ? (
                    <span className="absolute left-2 top-2 rounded-lg bg-slate-950/75 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                      {activePage.side
                        ? `${activePage.side === 'front' ? 'Front' : 'Back'} · `
                        : ''}
                      Page {pages.findIndex((p) => p.id === activePage.id) + 1} / {pages.length}
                    </span>
                  ) : null}
                </div>

                {/* Quick Active Page Edit Bar */}
                {activePage ? (
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      data-testid="ocr-active-crop-btn"
                      onClick={() =>
                        setPendingCrop({
                          pageId: activePage.id,
                          autoDetectOnOpen: false,
                          title: 'Crop & Straighten',
                        })
                      }
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-xl border border-fuchsia-300/80 bg-fuchsia-50 px-2 text-[11px] font-bold text-fuchsia-800 dark:border-fuchsia-400/40 dark:bg-fuchsia-500/15 dark:text-rose-100 cursor-pointer"
                    >
                      <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                      Crop
                    </button>
                    <button
                      type="button"
                      data-testid="ocr-active-rotate-btn"
                      onClick={() => handleRotatePage(activePage.id)}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-[11px] font-bold text-slate-700 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-100 cursor-pointer"
                    >
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Rotate
                    </button>
                    <button
                      type="button"
                      data-testid="ocr-active-retake-btn"
                      onClick={() => handleRetakePage(activePage.id)}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-[11px] font-bold text-slate-700 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-100 cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                      Retake
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-1 flex-col justify-between gap-3.5 min-w-0">
                {mode === 'scan' ? (
                  <>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Filter &amp; Enhance
                        </span>
                        {hasFilterChanges || filterSettings.preset !== 'magic' ? (
                          <button
                            type="button"
                            data-testid="ocr-filter-reset"
                            onClick={() => setFilterSettings({ ...DEFAULT_SCAN_FILTER_SETTINGS })}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-bold text-fuchsia-700 hover:bg-fuchsia-50 dark:text-rose-200 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            Reset
                          </button>
                        ) : null}
                      </div>

                      {/* 4 Filter Presets */}
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {SCAN_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            data-testid={`ocr-scan-preset-${preset.id}`}
                            aria-pressed={filterSettings.preset === preset.id}
                            onClick={() =>
                              setFilterSettings((s) => ({
                                ...s,
                                preset: preset.id,
                              }))
                            }
                            className={`rounded-xl border px-2 py-1.5 text-center transition-all cursor-pointer ${
                              filterSettings.preset === preset.id
                                ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900 ring-1 ring-fuchsia-400/50 dark:border-rose-400 dark:bg-fuchsia-500/20 dark:text-rose-100'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200'
                            }`}
                          >
                            <div className="text-[11px] font-bold leading-tight">{preset.label}</div>
                            <div className="text-[9.5px] opacity-75">{preset.sublabel}</div>
                          </button>
                        ))}
                      </div>

                      {/* Fine-tuning Sliders: Brightness, Contrast, Intensity */}
                      <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-3 dark:border-white/10 dark:bg-slate-900/45 sm:grid-cols-3 sm:gap-3">
                        <label className="block space-y-1">
                          <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                            <span>Brightness</span>
                            <span className="font-mono text-slate-900 dark:text-white">
                              {filterSettings.brightness > 0 ? '+' : ''}
                              {filterSettings.brightness}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-50}
                            max={50}
                            step={1}
                            value={filterSettings.brightness}
                            data-testid="ocr-slider-brightness"
                            onChange={(e) =>
                              setFilterSettings((s) => ({
                                ...s,
                                brightness: Number(e.target.value),
                              }))
                            }
                            className="studio-slider w-full bg-slate-200 dark:bg-white/15"
                          />
                        </label>

                        <label className="block space-y-1">
                          <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                            <span>Contrast</span>
                            <span className="font-mono text-slate-900 dark:text-white">
                              {filterSettings.contrast > 0 ? '+' : ''}
                              {filterSettings.contrast}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-50}
                            max={50}
                            step={1}
                            value={filterSettings.contrast}
                            data-testid="ocr-slider-contrast"
                            onChange={(e) =>
                              setFilterSettings((s) => ({
                                ...s,
                                contrast: Number(e.target.value),
                              }))
                            }
                            className="studio-slider w-full bg-slate-200 dark:bg-white/15"
                          />
                        </label>

                        <label
                          className={`block space-y-1 ${
                            filterSettings.preset === 'original' ? 'opacity-45' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                            <span>Intensity</span>
                            <span className="font-mono text-slate-900 dark:text-white">
                              {filterSettings.intensity}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            disabled={filterSettings.preset === 'original'}
                            value={filterSettings.intensity}
                            data-testid="ocr-slider-intensity"
                            onChange={(e) =>
                              setFilterSettings((s) => ({
                                ...s,
                                intensity: Number(e.target.value),
                              }))
                            }
                            className="studio-slider w-full bg-slate-200 dark:bg-white/15 disabled:cursor-not-allowed"
                          />
                        </label>
                      </div>
                    </div>

                    {/* PDF Export Settings: Page Size + Margin + File Name */}
                    <div className="space-y-2.5">
                      {!isIdCardMode ? (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Page Size
                            </span>
                            <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 dark:border-white/12 dark:bg-slate-900/60">
                              {PDF_PAGE_SIZE_OPTIONS.map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  data-testid={`ocr-pdf-size-${opt.id}`}
                                  aria-pressed={pdfPageSize === opt.id}
                                  onClick={() => setPdfPageSize(opt.id)}
                                  className={`h-7 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer ${
                                    pdfPageSize === opt.id
                                      ? 'bg-white text-fuchsia-800 shadow-sm dark:bg-fuchsia-500/30 dark:text-white'
                                      : 'text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div>
                            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Margin
                            </span>
                            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 dark:border-white/12 dark:bg-slate-900/60">
                              {PDF_MARGIN_OPTIONS.map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  data-testid={`ocr-pdf-margin-${opt.id}`}
                                  aria-pressed={pdfMargin === opt.id}
                                  onClick={() => setPdfMargin(opt.id)}
                                  className={`h-7 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer ${
                                    pdfMargin === opt.id
                                      ? 'bg-white text-fuchsia-800 shadow-sm dark:bg-fuchsia-500/30 dark:text-white'
                                      : 'text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3 dark:border-white/15 dark:bg-white/[0.06]">
                        <input
                          type="text"
                          aria-label="Scanned PDF file name"
                          value={fileName}
                          onChange={(e) => setFileName(e.target.value)}
                          className="h-10 flex-1 bg-transparent text-sm font-medium text-slate-900 focus:outline-none dark:text-white"
                          placeholder="scanned-notes"
                        />
                        <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                          .pdf
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isExportingScanPdf}
                          data-testid="ocr-export-scan-pdf"
                          onClick={() => void handleExportScanPdf()}
                          className="studio-purple-rose-btn inline-flex h-11 flex-1 min-w-[175px] items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-4 text-sm font-bold text-white cursor-pointer disabled:opacity-60"
                        >
                          {isExportingScanPdf ? (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                          ) : (
                            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          {isExportingScanPdf
                            ? 'Building PDF…'
                            : isIdCardMode
                              ? `Export ${docMode === 'aadhaar' ? 'Aadhaar' : 'PAN'} A4 PDF`
                              : `Export ${pages.length > 1 ? `${pages.length} Pages` : 'Page'} (${
                                  pdfPageSize === 'fit' ? 'Fit' : 'A4'
                                })`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMode('ocr')}
                          className="inline-flex h-11 items-center gap-1.5 rounded-2xl border border-fuchsia-300 bg-fuchsia-50 px-3.5 text-xs font-bold text-fuchsia-800 dark:border-rose-400/40 dark:bg-fuchsia-500/15 dark:text-rose-100 cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Extract Text
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-2.5">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Note Language Hint
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {OCR_LANGUAGE_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={language === opt.id}
                            onClick={() => setLanguage(opt.id)}
                            className={`h-8 rounded-xl border px-2.5 text-[11px] font-bold transition-all cursor-pointer ${
                              language === opt.id
                                ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-800 dark:border-rose-400 dark:bg-fuchsia-500/20 dark:text-rose-100'
                                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Extracts Hindi, English, clean Unicode math (E = σ / ε₀, r &lt; R) AND auto-crops drawn diagrams inline using <span className="font-mono text-[11px]">[[FIG_1]]</span> markers.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={isScanningOcr}
                        data-testid="ocr-scan-btn"
                        onClick={() => void handleScanOcr(false)}
                        className="studio-purple-rose-btn inline-flex h-11 items-center gap-2 rounded-2xl px-5 text-sm font-bold text-white cursor-pointer disabled:opacity-60"
                      >
                        {isScanningOcr ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                        )}
                        {isScanningOcr
                          ? scanProgressLabel || 'Scanning…'
                          : pages.length > 1
                            ? 'Scan Current Page (AI)'
                            : 'Scan Handwriting (AI)'}
                      </button>

                      {pages.length > 1 ? (
                        <button
                          type="button"
                          disabled={isScanningOcr}
                          data-testid="ocr-scan-all-btn"
                          onClick={() => void handleScanOcr(true)}
                          className="inline-flex h-11 items-center gap-2 rounded-2xl border border-fuchsia-300 bg-fuchsia-50 px-4 text-xs font-bold text-fuchsia-800 dark:border-rose-400/40 dark:bg-fuchsia-500/15 dark:text-rose-100 cursor-pointer disabled:opacity-50"
                        >
                          <ScanText className="h-4 w-4" />
                          Scan All {pages.length} Pages
                        </button>
                      ) : null}
                    </div>
                  </>
                )}

                {/* Add Page / Scan Back Side / Clear actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70 dark:border-white/10">
                  <button
                    type="button"
                    data-testid="ocr-camera-btn"
                    onClick={() => {
                      setRetakePageId(null);
                      setCameraOpen(true);
                    }}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold cursor-pointer ${
                      isIdCardMode && pages.length === 1
                        ? 'border-fuchsia-400 bg-fuchsia-50 text-fuchsia-800 dark:border-fuchsia-400/50 dark:bg-fuchsia-500/20 dark:text-rose-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-100'
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5 text-rose-500" />
                    {isIdCardMode && pages.length === 1 ? '+ Scan Back Side' : '+ Camera Page'}
                  </button>
                  <button
                    type="button"
                    data-testid="ocr-add-page-btn"
                    onClick={() => {
                      setRetakePageId(null);
                      galleryInputRef.current?.click();
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-100 cursor-pointer"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-purple-500" />
                    {isIdCardMode && pages.length === 1 ? '+ Upload Back' : '+ Gallery Page'}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAllPages}
                    className="ml-auto inline-flex h-9 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-600 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                </div>
              </div>
            </div>

            {/* Multi-Page Reorderable Strip with Rotate, Edit/Crop, Retake, Reorder, Delete */}
            <div data-testid="ocr-page-strip" className="flex gap-2.5 overflow-x-auto pb-1 pt-1">
              {pages.map((page, idx) => {
                const isActive = page.id === activePage?.id;
                const thumbSrc =
                  mode === 'scan' && page.cachedResult
                    ? page.cachedResult.dataUrl
                    : page.source.previewUrl;
                return (
                  <div
                    key={page.id}
                    data-testid={`ocr-page-card-${idx}`}
                    className={`shrink-0 w-[132px] rounded-xl border p-1.5 transition-all ${
                      isActive
                        ? 'border-fuchsia-500 bg-fuchsia-50/90 ring-2 ring-fuchsia-400/35 dark:border-rose-400 dark:bg-fuchsia-500/20'
                        : 'border-slate-200 bg-white dark:border-white/15 dark:bg-white/[0.05]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActivePageId(page.id)}
                      className="relative block h-20 w-full overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-900 cursor-pointer"
                    >
                      <img
                        src={thumbSrc}
                        alt={`Page ${idx + 1}`}
                        className="h-full w-full object-contain"
                      />
                      <span className="absolute left-1 top-1 rounded bg-slate-950/80 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                        {page.side ? (page.side === 'front' ? 'Front' : 'Back') : `P${idx + 1}`}
                      </span>
                      {page.rotation > 0 ? (
                        <span className="absolute right-1 top-1 rounded bg-slate-950/75 px-1 py-0.5 font-mono text-[8.5px] font-bold text-amber-300">
                          {page.rotation}°
                        </span>
                      ) : null}
                    </button>

                    {/* Row 1: Rotate, Edit/Crop, Retake */}
                    <div className="mt-1.5 grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        title="Rotate 90°"
                        aria-label={`Rotate page ${idx + 1} 90 degrees`}
                        data-testid={`ocr-page-rotate-${idx}`}
                        onClick={() => handleRotatePage(page.id)}
                        className="inline-flex h-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                      >
                        <RotateCw className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Edit / Crop corners"
                        aria-label={`Edit or crop page ${idx + 1}`}
                        data-testid={`ocr-page-crop-${idx}`}
                        onClick={() =>
                          setPendingCrop({
                            pageId: page.id,
                            autoDetectOnOpen: false,
                            title: `Crop Page ${idx + 1}`,
                          })
                        }
                        className="inline-flex h-6 items-center justify-center rounded-md border border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-400/35 dark:bg-fuchsia-500/20 dark:text-rose-100 cursor-pointer"
                      >
                        <Crop className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Retake page"
                        aria-label={`Retake page ${idx + 1}`}
                        data-testid={`ocr-page-retake-${idx}`}
                        onClick={() => handleRetakePage(page.id)}
                        className="inline-flex h-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 dark:border-white/15 dark:bg-white/10 dark:text-rose-200 cursor-pointer"
                      >
                        <Camera className="h-3 w-3" />
                      </button>
                    </div>

                    {/* Row 2: Reorder Left / Right / Delete */}
                    <div className="mt-1 grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={`Move page ${idx + 1} earlier`}
                        onClick={() => handleMovePage(page.id, -1)}
                        className="inline-flex h-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 disabled:opacity-30 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                      >
                        <ArrowLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        aria-label={`Move page ${idx + 1} later`}
                        onClick={() => handleMovePage(page.id, 1)}
                        className="inline-flex h-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 disabled:opacity-30 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                      >
                        <ArrowRight className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove page ${idx + 1}`}
                        data-testid={`ocr-page-delete-${idx}`}
                        onClick={() => handleDeletePage(page.id)}
                        className="inline-flex h-6 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* STEP 2: Editable Text & Font Studio */}
      <div className="studio-card rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              2. Editable Text & Font Studio
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {stats.words} words • {stats.chars} chars • {figures.length} figure{figures.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pages.length === 0}
              data-testid="ocr-crop-figure-btn"
              onClick={() => setCropModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-45 dark:border-indigo-400/40 dark:bg-indigo-500/15 dark:text-indigo-100 cursor-pointer"
            >
              <Crop className="h-3.5 w-3.5" aria-hidden="true" />
              + Crop Figure
            </button>
            <button
              type="button"
              disabled={!text.trim()}
              data-testid="ocr-copy-btn"
              onClick={() => void handleCopyText()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-fuchsia-300 bg-fuchsia-50 px-3.5 text-xs font-bold text-fuchsia-800 hover:bg-fuchsia-100 disabled:opacity-45 dark:border-rose-400/40 dark:bg-fuchsia-500/15 dark:text-rose-100 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied!' : 'Copy Text'}
            </button>
          </div>
        </div>

        {/* Editable textarea */}
        <textarea
          ref={editorRef}
          rows={6}
          value={text}
          data-testid="ocr-editor-textarea"
          onChange={(e) => setText(e.target.value)}
          placeholder="Your scanned Hindi, English, clean Unicode math & [[FIG_1]] diagram markers will appear here — or type/paste anything directly to style & export as A4 PDF…"
          className="w-full resize-y rounded-2xl border border-slate-200 bg-white/90 px-4 py-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-fuchsia-500 focus:outline-none focus:ring-2 focus:ring-fuchsia-400/25 dark:border-white/15 dark:bg-slate-950/60 dark:text-white dark:placeholder:text-slate-500"
        />

        {/* Attached Figures Strip with per-figure Size / Align / Filter / Insert / Delete */}
        {figures.length > 0 ? (
          <div data-testid="ocr-figures-strip" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Attached Figures & Diagrams ({figures.length})
              </span>
              <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Shown inline at each [[FIG_X]] marker
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {figures.map((fig) => {
                const figSrc = fig.filter === 'clean-ink' ? fig.cleanDataUrl : fig.origDataUrl;
                return (
                  <div
                    key={fig.id}
                    data-testid={`ocr-figure-card-${fig.id}`}
                    className="rounded-2xl border border-slate-200 bg-white/85 p-3 shadow-sm dark:border-white/15 dark:bg-slate-900/65 space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                        <img
                          src={figSrc}
                          alt={fig.label}
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="rounded-md bg-fuchsia-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-fuchsia-800 dark:bg-fuchsia-500/25 dark:text-rose-100">
                            {fig.id}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="Insert marker at cursor"
                              onClick={() => insertMarkerAtCursor(fig.id)}
                              className="inline-flex h-6 items-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 text-[10px] font-bold text-indigo-700 dark:border-indigo-400/35 dark:bg-indigo-500/20 dark:text-indigo-200 cursor-pointer"
                            >
                              Insert
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${fig.id}`}
                              onClick={() => handleDeleteFigure(fig.id)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={fig.label}
                          aria-label={`Label for ${fig.id}`}
                          onChange={(e) => handleUpdateFigure(fig.id, { label: e.target.value })}
                          className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-800 focus:border-fuchsia-400 focus:outline-none dark:border-white/15 dark:bg-slate-950/60 dark:text-white"
                        />
                      </div>
                    </div>

                    {/* Size slider */}
                    <div className="flex items-center gap-2">
                      <span className="w-10 text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
                        Size
                      </span>
                      <input
                        type="range"
                        min={25}
                        max={100}
                        step={1}
                        value={fig.sizePct}
                        aria-label={`Size for ${fig.id}`}
                        onChange={(e) =>
                          handleUpdateFigure(fig.id, { sizePct: Number(e.target.value) })
                        }
                        className="studio-slider flex-1 bg-slate-200 dark:bg-white/15"
                      />
                      <span className="w-9 text-right font-mono text-[10.5px] font-bold text-slate-800 dark:text-white">
                        {fig.sizePct}%
                      </span>
                    </div>

                    {/* Alignment + Clean Ink Filter */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-white/15 dark:bg-slate-950/60">
                        {FIG_ALIGN_OPTIONS.map(({ id, label, icon: Icon }) => (
                          <button
                            key={id}
                            type="button"
                            aria-label={`Align ${fig.id} ${label}`}
                            aria-pressed={fig.align === id}
                            onClick={() => handleUpdateFigure(fig.id, { align: id })}
                            className={`inline-flex h-6 w-7 items-center justify-center rounded-md cursor-pointer ${
                              fig.align === id
                                ? 'bg-white text-fuchsia-700 shadow-sm dark:bg-fuchsia-500/30 dark:text-white'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        data-testid={`ocr-figure-filter-${fig.id}`}
                        aria-pressed={fig.filter === 'clean-ink'}
                        onClick={() =>
                          handleUpdateFigure(fig.id, {
                            filter: fig.filter === 'clean-ink' ? 'original' : 'clean-ink',
                          })
                        }
                        className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[10.5px] font-bold cursor-pointer ${
                          fig.filter === 'clean-ink'
                            ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-400/45 dark:bg-emerald-500/20 dark:text-emerald-200'
                            : 'border-slate-200 bg-white text-slate-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200'
                        }`}
                      >
                        {fig.filter === 'clean-ink' ? 'Clean Ink (White BG)' : 'Original Crop'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Font Family Strip */}
        <div>
          <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Font Family
          </span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {OCR_FONT_OPTIONS.map((f) => {
              const active = fontFamily === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  data-testid={`ocr-font-${f.id}`}
                  aria-pressed={active}
                  onClick={() => setFontFamily(f.id)}
                  className={`rounded-xl border px-2.5 py-2 text-center transition-all cursor-pointer ${
                    active
                      ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900 ring-1 ring-fuchsia-400/50 dark:border-rose-400 dark:bg-fuchsia-500/20 dark:text-rose-100'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200'
                  }`}
                >
                  <div
                    className="text-lg font-bold leading-tight"
                    style={{ fontFamily: f.cssFamily }}
                  >
                    {f.sample}
                  </div>
                  <div className="mt-0.5 text-[10.5px] font-semibold">{f.shortLabel}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font Size, Line Spacing & Alignment */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Font Size</span>
              <span className="font-mono text-slate-900 dark:text-white">{fontSizePt} pt</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease font size"
                onClick={() => setFontSizePt((s) => Math.max(10, s - 1))}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 dark:border-white/15 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="range"
                min={10}
                max={28}
                step={1}
                value={fontSizePt}
                onChange={(e) => setFontSizePt(Number(e.target.value))}
                className="studio-slider flex-1 bg-slate-200 dark:bg-white/15"
              />
              <button
                type="button"
                aria-label="Increase font size"
                onClick={() => setFontSizePt((s) => Math.min(28, s + 1))}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 dark:border-white/15 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Line Spacing</span>
              <span className="font-mono text-slate-900 dark:text-white">{lineSpacing.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={1.2}
              max={2.2}
              step={0.1}
              value={lineSpacing}
              onChange={(e) => setLineSpacing(Number(e.target.value))}
              className="studio-slider mt-3 w-full bg-slate-200 dark:bg-white/15"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Alignment
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {ALIGN_OPTIONS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={`Align ${label}`}
                  aria-pressed={align === id}
                  onClick={() => setAlign(id)}
                  className={`inline-flex h-9 items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    align === id
                      ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-800 dark:border-rose-400 dark:bg-fuchsia-500/20 dark:text-rose-100'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Text Color Swatches */}
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Text Color
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {OCR_TEXT_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={c.label}
                onClick={() => setTextColor(c.hex)}
                className={`h-7 w-7 rounded-full border-2 transition-transform cursor-pointer ${
                  textColor.toLowerCase() === c.hex.toLowerCase()
                    ? 'scale-110 border-slate-900 ring-2 ring-fuchsia-400/50 dark:border-white'
                    : 'border-slate-300 dark:border-white/25'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
            <label className="inline-flex h-7 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-200 cursor-pointer">
              <input
                type="color"
                value={textColor}
                onChange={(e) => setTextColor(e.target.value)}
                className="h-4 w-4 cursor-pointer rounded-full border-0 bg-transparent p-0"
              />
              Custom
            </label>
          </div>
        </div>

        {/* Live Styled Paper Preview (renders inline [[FIG_X]] diagrams cleanly!) */}
        <div className="rounded-2xl border border-slate-200/80 bg-slate-200/65 p-4 dark:border-white/10 dark:bg-slate-950/55">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            <span>Styled Paper Preview</span>
            <span>{OCR_FONT_OPTIONS.find((f) => f.id === fontFamily)?.label}</span>
          </div>
          <div
            data-testid="ocr-styled-preview"
            className="min-h-[140px] rounded-xl bg-white p-5 sm:p-7 shadow-md ring-1 ring-slate-200/90 space-y-2"
            style={{
              fontFamily: activeFontCss,
              fontSize: `${fontSizePt}px`,
              lineHeight: lineSpacing,
              color: textColor,
              textAlign: align,
            }}
          >
            {!text.trim() && figures.length === 0 ? (
              <span>
                Your styled transcription and cropped diagrams will preview inline on crisp white A4 paper right here.
              </span>
            ) : (
              previewSegments.map((seg, idx) => {
                if (seg.type === 'text') {
                  const display = seg.text.replace(/^\n+|\n+$/g, '');
                  if (!display) return null;
                  return (
                    <div key={idx} className="whitespace-pre-wrap break-words">
                      {display}
                    </div>
                  );
                }

                if (!seg.figure) {
                  return (
                    <div
                      key={idx}
                      className="my-1 inline-flex rounded-md border border-dashed border-slate-300 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-500"
                    >
                      [{seg.markerId}]
                    </div>
                  );
                }

                const figSrc =
                  seg.figure.filter === 'clean-ink'
                    ? seg.figure.cleanDataUrl
                    : seg.figure.origDataUrl;
                const alignClass =
                  seg.figure.align === 'center'
                    ? 'mx-auto text-center'
                    : seg.figure.align === 'right'
                      ? 'ml-auto text-right'
                      : 'mr-auto text-left';

                return (
                  <figure
                    key={idx}
                    className={`my-2 ${alignClass}`}
                    style={{ width: `${seg.figure.sizePct}%`, maxWidth: '100%' }}
                  >
                    <img
                      src={figSrc}
                      alt={seg.figure.label}
                      className="w-full rounded border border-slate-200/80 bg-white object-contain"
                    />
                    {seg.figure.label ? (
                      <figcaption className="mt-1 text-[0.75em] italic text-slate-500">
                        {seg.figure.label}
                      </figcaption>
                    ) : null}
                  </figure>
                );
              })
            )}
          </div>
        </div>

        {/* Multi-Format Export */}
        <div className="space-y-3 pt-1 border-t border-slate-200/80 dark:border-white/10">
          <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3 dark:border-white/15 dark:bg-white/[0.06]">
            <input
              type="text"
              aria-label="Output file name"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className="h-11 flex-1 bg-transparent text-sm font-medium text-slate-900 focus:outline-none dark:text-white"
              placeholder="handwritten-notes"
            />
            <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
              .{exportFormat}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {EXPORT_FORMATS.map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                data-testid={`ocr-fmt-${fmt.id}`}
                aria-pressed={exportFormat === fmt.id}
                onClick={() => setExportFormat(fmt.id)}
                className={`rounded-xl border px-2.5 py-2 text-center transition-all cursor-pointer ${
                  exportFormat === fmt.id
                    ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900 ring-1 ring-fuchsia-400/50 dark:border-rose-400 dark:bg-fuchsia-500/20 dark:text-rose-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200'
                }`}
              >
                <div className="text-xs font-bold">{fmt.label}</div>
                <div className="text-[10px] opacity-75">{fmt.sublabel}</div>
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={(!text.trim() && figures.length === 0) || isExporting}
            data-testid="ocr-download-btn"
            onClick={() => void handleDownloadOcr()}
            className="studio-purple-rose-btn inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-4.5 w-4.5" aria-hidden="true" />
            {isExporting
              ? 'Generating file…'
              : `Download ${exportFormat === 'pdf' ? 'A4 PDF' : exportFormat.toUpperCase()}`}
          </button>
        </div>
      </div>
    </section>
  );
}
