import { type PointerEvent, type WheelEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Brush,
  Check,
  CheckCircle2,
  Crop,
  Download,
  Eye,
  ImagePlus,
  Loader2,
  Minus,
  Moon,
  Plus,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { SegmentedControl, type SegmentedOption } from '../../components/SegmentedControl';
import { useStudioChrome } from '../../context/StudioChromeContext';
import {
  formatDisplayLabel,
  formatFileSize,
  formatLabelFromMime,
  formatToExtension,
  isSupportedImageFile,
  sanitizeFileName,
  type OutputFileFormat,
} from '../../utils/docMath';
import {
  canvasToBlob,
  exportCanvasToA4PdfBlob,
  loadImageElement,
  readImageFile,
  triggerBlobDownload,
  type LoadedImageItem,
} from '../../utils/imageIo';
import {
  clampNormalized,
  cloneEditorState,
  computeAspectCrop,
  createHistory,
  createInitialEditorState,
  CROP_ASPECT_PRESETS,
  DEFAULT_TRANSFORM,
  FULL_CROP,
  generateEditorId,
  getRotatedDimensions,
  isFullCrop,
  pushHistory,
  redoHistory,
  remapPointThroughCrop,
  rotateQuarter,
  undoHistory,
  type CropAspectPresetId,
  type CropRect,
  type DrawStroke,
  type DrawToolType,
  type EditorSubTab,
  type HistoryStack,
  type PhotoEditorState,
  type TextOverlay,
} from '../../utils/photoEditorState';
import {
  DEFAULT_ADJUSTMENTS,
  PHOTO_PRESETS,
  type PhotoAdjustments,
  type PhotoPreset,
} from '../../utils/photoGrading';
import {
  bakeTransformAndCropCanvas,
  renderEditedPhotoCanvas,
} from '../../utils/photoRenderPipeline';
import {
  clampPan,
  clampZoom,
  computePinchZoom,
  formatZoomPercent,
  INITIAL_ZOOM_PAN,
  MAX_ZOOM,
  MIN_ZOOM,
  pointerDistance,
  stepZoom,
  type ZoomPanState,
} from '../../utils/zoomPan';
import { AdjustPanel } from './AdjustPanel';
import { CropOverlay } from './CropOverlay';
import { CropRotatePanel } from './CropRotatePanel';
import { DrawBlurPanel } from './DrawBlurPanel';
import { TextWatermarkPanel } from './TextWatermarkPanel';

const SUB_TABS: readonly {
  id: EditorSubTab;
  label: string;
  icon: typeof SlidersHorizontal;
}[] = [
  { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal },
  { id: 'crop', label: 'Crop & Rotate', icon: Crop },
  { id: 'text', label: 'Text & Mark', icon: Type },
  { id: 'draw', label: 'Draw & Blur', icon: Brush },
];

const EXPORT_FORMAT_OPTIONS: readonly SegmentedOption<OutputFileFormat>[] = [
  { value: 'jpeg', label: 'JPG', hint: 'Full res' },
  { value: 'png', label: 'PNG', hint: 'Lossless' },
  { value: 'webp', label: 'WEBP', hint: 'Crisp' },
  { value: 'pdf', label: 'PDF', hint: 'A4 page' },
];

const BASE_INITIAL_STATE_JSON = JSON.stringify(createInitialEditorState());

/**
 * Unified snapshot stored in Undo/Redo history so cropping truly slices the active image
 * while remaining 100% undoable and redoable one step at a time.
 */
interface PhotoStudioSnapshot {
  state: PhotoEditorState;
  baseImg: HTMLImageElement;
  width: number;
  height: number;
}

function cloneSnapshot(snap: PhotoStudioSnapshot): PhotoStudioSnapshot {
  return {
    state: cloneEditorState(snap.state),
    baseImg: snap.baseImg,
    width: snap.width,
    height: snap.height,
  };
}

function isTransformDirty(state: PhotoEditorState): boolean {
  const t = state.transform;
  return (
    t.rotation !== 0 ||
    t.straighten !== 0 ||
    t.flipX ||
    t.flipY ||
    !isFullCrop(t.crop)
  );
}

export function PhotoStudioTool() {
  const { theme, activeToolId, onToggleTheme, onBackToStudio, setHideGlobalHeader } =
    useStudioChrome();
  const isDark = theme === 'dark';

  const [sourceImage, setSourceImage] = useState<LoadedImageItem | null>(null);
  const [originalImg, setOriginalImg] = useState<HTMLImageElement | null>(null);

  // Unified Undo/Redo history holding both editor parameters AND active base image (for true Crop slicing)
  const [history, setHistory] = useState<HistoryStack<PhotoStudioSnapshot> | null>(null);

  const [subTab, setSubTab] = useState<EditorSubTab>('adjust');
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);

  // Brush tool local UI controls
  const [drawTool, setDrawTool] = useState<DrawToolType>('highlighter');
  const [drawColor, setDrawColor] = useState('#FACC15');
  const [brushSize, setBrushSize] = useState(0.045);

  // Zoom & Pan state (100%..400%)
  const [zoomPan, setZoomPan] = useState<ZoomPanState>(INITIAL_ZOOM_PAN);

  const [outputFormat, setOutputFormat] = useState<OutputFileFormat>('jpeg');
  const [outputBaseName, setOutputBaseName] = useState('');
  const [isComparing, setIsComparing] = useState(false);
  const [isApplyingCrop, setIsApplyingCrop] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const sourceRef = useRef<LoadedImageItem | null>(null);
  sourceRef.current = sourceImage;

  const toastTimerRef = useRef<number | null>(null);
  const activeStrokeIdRef = useRef<string | null>(null);
  const draggingOverlayIdRef = useRef<string | null>(null);
  const overlayDragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  // Gesture baseline for true 1-step Undo on continuous drags (sliders, brush, text drag, crop drag)
  const gestureStartRef = useRef<PhotoStudioSnapshot | null>(null);
  // Per-tab baseline for Cancel (✕) button
  const tabEntryRef = useRef<PhotoStudioSnapshot | null>(null);
  // Latest snapshot ref for async/pointer callbacks
  const historyRef = useRef<HistoryStack<PhotoStudioSnapshot> | null>(null);
  historyRef.current = history;

  // Multi-touch pinch & single-pointer pan tracking
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    distance: number;
    zoom: number;
    pan: { x: number; y: number };
    midX: number;
    midY: number;
  } | null>(null);
  const panStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPan: { x: number; y: number };
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  // Replace the global tall header with our single slim 44px bar whenever a photo is open in Photo Studio
  useEffect(() => {
    if (activeToolId === 'photo-studio') {
      setHideGlobalHeader(Boolean(sourceImage));
    }
  }, [activeToolId, sourceImage, setHideGlobalHeader]);

  const currentSnap = history?.present ?? null;
  const activeState = currentSnap?.state ?? createInitialEditorState();
  const decodedImg = currentSnap?.baseImg ?? null;

  const isAtOriginal =
    !currentSnap ||
    (currentSnap.baseImg === originalImg &&
      JSON.stringify(currentSnap.state) === BASE_INITIAL_STATE_JSON);
  const canUndo = Boolean(history && history.past.length > 0);
  const canRedo = Boolean(history && history.future.length > 0);
  const isTabDirty =
    Boolean(
      currentSnap &&
        tabEntryRef.current &&
        (currentSnap.baseImg !== tabEntryRef.current.baseImg ||
          JSON.stringify(currentSnap.state) !== JSON.stringify(tabEntryRef.current.state))
    ) ||
    (subTab === 'crop' && currentSnap !== null && isTransformDirty(currentSnap.state));

  const showToast = (message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2200);
  };

  useEffect(() => {
    return () => {
      if (sourceRef.current) {
        URL.revokeObjectURL(sourceRef.current.previewUrl);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Re-render live preview canvas cleanly whenever snapshot, compare, or tab change
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    const renderImg = isComparing ? originalImg : decodedImg;
    if (!canvas || !renderImg || !currentSnap) {
      return;
    }

    const renderState = isComparing ? createInitialEditorState() : currentSnap.state;
    const applyCrop = isComparing ? true : subTab !== 'crop';

    const rafId = window.requestAnimationFrame(() => {
      const rendered = renderEditedPhotoCanvas(renderImg, renderState, {
        maxDimension: 1200,
        applyCrop,
        fillWhiteBackground: outputFormat === 'jpeg',
      });
      canvas.width = rendered.width;
      canvas.height = rendered.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(rendered, 0, 0);
      }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [decodedImg, originalImg, currentSnap, isComparing, subTab, outputFormat]);

  // --- True 1-Step History Helpers ---
  /** Live-updates the current snapshot during a continuous drag without creating extra undo steps. */
  const updateLiveSnapshot = (
    updater: (prev: PhotoStudioSnapshot) => PhotoStudioSnapshot
  ) => {
    setStatusMessage(null);
    setHistory((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        present: updater(cloneSnapshot(prev.present)),
      };
    });
  };

  /** Commits a discrete edit as exactly ONE undoable step. */
  const commitStep = (
    updater: (prev: PhotoStudioSnapshot) => PhotoStudioSnapshot
  ) => {
    setStatusMessage(null);
    setHistory((prev) => {
      if (!prev) return prev;
      const next = updater(cloneSnapshot(prev.present));
      if (
        next.baseImg === prev.present.baseImg &&
        JSON.stringify(next.state) === JSON.stringify(prev.present.state)
      ) {
        return prev;
      }
      return pushHistory(prev, next, 30);
    });
  };

  /** Starts a continuous gesture (slider drag, text drag, brush stroke, crop handle drag). */
  const beginGesture = () => {
    const h = historyRef.current;
    if (!h || gestureStartRef.current) return;
    gestureStartRef.current = cloneSnapshot(h.present);
  };

  /** Finishes a continuous gesture, pushing strictly ONE history step if anything changed. */
  const endGesture = () => {
    const startSnap = gestureStartRef.current;
    gestureStartRef.current = null;
    if (!startSnap) return;
    setHistory((prev) => {
      if (!prev) return prev;
      const changed =
        prev.present.baseImg !== startSnap.baseImg ||
        JSON.stringify(prev.present.state) !== JSON.stringify(startSnap.state);
      if (!changed) return prev;
      const past = [...prev.past, startSnap];
      return {
        past: past.length > 30 ? past.slice(past.length - 30) : past,
        present: prev.present,
        future: [],
      };
    });
  };

  // --- Zoom & Pan helpers ---
  const computeClampedPan = (pan: { x: number; y: number }, zoom: number) => {
    const stageRect = stageRef.current?.getBoundingClientRect();
    const canvasRect = previewCanvasRef.current?.getBoundingClientRect();
    const currentZ = Math.max(1, zoomPan.zoom);
    const contentW = canvasRect ? canvasRect.width / currentZ : 0;
    const contentH = canvasRect ? canvasRect.height / currentZ : 0;
    return clampPan(
      pan,
      zoom,
      stageRect?.width ?? 0,
      stageRect?.height ?? 0,
      contentW,
      contentH
    );
  };

  const resetZoomPan = () => {
    setZoomPan(INITIAL_ZOOM_PAN);
  };

  const handleZoomStep = (direction: 'in' | 'out') => {
    setZoomPan((prev) => {
      const nextZoom = stepZoom(prev.zoom, direction);
      if (nextZoom <= 1) return INITIAL_ZOOM_PAN;
      return {
        zoom: nextZoom,
        pan: computeClampedPan(prev.pan, nextZoom),
      };
    });
  };

  const handleStageWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!decodedImg) return;
    if (!e.ctrlKey && !e.metaKey && zoomPan.zoom <= 1) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setZoomPan((prev) => {
      const nextZoom = clampZoom(prev.zoom * factor);
      if (nextZoom <= 1) return INITIAL_ZOOM_PAN;
      return {
        zoom: nextZoom,
        pan: computeClampedPan(prev.pan, nextZoom),
      };
    });
  };

  // --- Sub-tab switch, Apply (real Crop slicing!), Cancel, Reset All, Undo, Redo ---
  const handleSelectSubTab = (nextTab: EditorSubTab) => {
    if (nextTab === subTab) return;
    setIsComparing(false);
    const h = historyRef.current;
    if (h) {
      tabEntryRef.current = cloneSnapshot(h.present);
    }
    setSubTab(nextTab);
  };

  const handleApplyTab = async () => {
    if (!currentSnap || !history) return;
    setIsComparing(false);
    setStatusMessage(null);

    // Real Crop & Transform Slicing: bake crop box + rotation + straighten + flip directly into active image!
    if (subTab === 'crop') {
      if (!isTransformDirty(currentSnap.state)) {
        tabEntryRef.current = cloneSnapshot(currentSnap);
        setSubTab('adjust');
        showToast('Done');
        return;
      }

      setIsApplyingCrop(true);
      try {
        const cropBox = currentSnap.state.transform.crop;
        const slicedCanvas = bakeTransformAndCropCanvas(
          currentSnap.baseImg,
          currentSnap.state.transform,
          false
        );
        const dataUrl = slicedCanvas.toDataURL('image/png');
        const nextImg = await loadImageElement(dataUrl);

        // Remap overlays and strokes so they stay positioned accurately inside the sliced frame
        const remappedOverlays = currentSnap.state.textOverlays.map((o) => {
          const p = remapPointThroughCrop({ x: o.x, y: o.y }, cropBox);
          return { ...o, x: p.x, y: p.y };
        });
        const remappedStrokes = currentSnap.state.strokes.map((s) => ({
          ...s,
          points: s.points.map((p) => remapPointThroughCrop(p, cropBox)),
        }));

        const nextSnapshot: PhotoStudioSnapshot = {
          baseImg: nextImg,
          width: slicedCanvas.width,
          height: slicedCanvas.height,
          state: {
            ...cloneEditorState(currentSnap.state),
            transform: { ...DEFAULT_TRANSFORM, crop: { ...FULL_CROP } },
            textOverlays: remappedOverlays,
            strokes: remappedStrokes,
          },
        };

        // Revert pre-crop drag snapshot if user dragged crop/straighten, push clean 1-step crop onto Undo stack
        const baseForHistory = tabEntryRef.current ?? currentSnap;
        setHistory((prev) => {
          if (!prev) return prev;
          const past = [...prev.past, cloneSnapshot(baseForHistory)];
          return {
            past: past.length > 30 ? past.slice(past.length - 30) : past,
            present: nextSnapshot,
            future: [],
          };
        });
        tabEntryRef.current = cloneSnapshot(nextSnapshot);
        resetZoomPan();
        setSubTab('adjust');
        showToast(`Cropped to ${slicedCanvas.width} × ${slicedCanvas.height} px`);
      } catch {
        setErrorMessage('Could not apply crop to this image.');
      } finally {
        setIsApplyingCrop(false);
      }
      return;
    }

    tabEntryRef.current = cloneSnapshot(currentSnap);
    showToast('Applied');
  };

  const handleCancelTab = () => {
    setIsComparing(false);
    setStatusMessage(null);
    const baseline = tabEntryRef.current;
    if (!baseline) return;

    setHistory((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        present: cloneSnapshot(baseline),
      };
    });
    if (
      selectedOverlayId &&
      !baseline.state.textOverlays.some((o) => o.id === selectedOverlayId)
    ) {
      setSelectedOverlayId(baseline.state.textOverlays[0]?.id ?? null);
    }
    showToast('Changes discarded');
  };

  const handleResetAll = () => {
    if (!originalImg || !sourceImage || !currentSnap || isAtOriginal) return;
    setIsComparing(false);
    setStatusMessage(null);
    setErrorMessage(null);

    const freshSnapshot: PhotoStudioSnapshot = {
      state: createInitialEditorState(),
      baseImg: originalImg,
      width: sourceImage.width,
      height: sourceImage.height,
    };

    setHistory((prev) => (prev ? pushHistory(prev, freshSnapshot, 30) : prev));
    tabEntryRef.current = cloneSnapshot(freshSnapshot);
    setSelectedOverlayId(null);
    resetZoomPan();
    showToast('Reset to original');
  };

  const handleUndo = () => {
    setIsComparing(false);
    setStatusMessage(null);
    setHistory((prev) => {
      if (!prev || prev.past.length === 0) return prev;
      const next = undoHistory(prev);
      tabEntryRef.current = cloneSnapshot(next.present);
      return next;
    });
  };

  const handleRedo = () => {
    setIsComparing(false);
    setStatusMessage(null);
    setHistory((prev) => {
      if (!prev || prev.future.length === 0) return prev;
      const next = redoHistory(prev);
      tabEntryRef.current = cloneSnapshot(next.present);
      return next;
    });
  };

  const handleFileSelected = async (files: File[]) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setToastMessage(null);
    setIsComparing(false);

    const file = files[0];
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      setErrorMessage('Please upload a JPG, PNG, or WEBP photo.');
      return;
    }

    try {
      const loaded = await readImageFile(file);
      const imgEl = await loadImageElement(loaded.previewUrl);
      if (sourceRef.current) {
        URL.revokeObjectURL(sourceRef.current.previewUrl);
      }
      const initialSnap: PhotoStudioSnapshot = {
        state: createInitialEditorState(),
        baseImg: imgEl,
        width: loaded.width,
        height: loaded.height,
      };
      setSourceImage(loaded);
      setOriginalImg(imgEl);
      setHistory(createHistory(initialSnap));
      tabEntryRef.current = cloneSnapshot(initialSnap);
      setSelectedOverlayId(null);
      setSubTab('adjust');
      resetZoomPan();
      setOutputBaseName(`${loaded.name.replace(/\.[^./\\]+$/, '')}-studio`);
    } catch {
      setErrorMessage('Could not open that photo. Please try another JPG, PNG, or WEBP.');
    }
  };

  const handleClear = () => {
    if (sourceImage) {
      URL.revokeObjectURL(sourceImage.previewUrl);
    }
    setSourceImage(null);
    setOriginalImg(null);
    setHistory(null);
    tabEntryRef.current = null;
    setSelectedOverlayId(null);
    setOutputBaseName('');
    setIsComparing(false);
    resetZoomPan();
    setErrorMessage(null);
    setStatusMessage(null);
    setToastMessage(null);
    setHideGlobalHeader(false);
  };

  // --- Adjust Tab Handlers (true 1-step Undo) ---
  const handleApplyPreset = (preset: PhotoPreset) => {
    setIsComparing(false);
    commitStep((snap) => ({
      ...snap,
      state: { ...snap.state, adjustments: { ...preset.adjustments } },
    }));
  };

  const handleSliderChange = (
    key: keyof Omit<PhotoAdjustments, 'grayscale'>,
    value: number
  ) => {
    updateLiveSnapshot((snap) => ({
      ...snap,
      state: {
        ...snap.state,
        adjustments: {
          ...snap.state.adjustments,
          [key]: value,
          grayscale: key === 'saturation' && value > -100 ? false : snap.state.adjustments.grayscale,
        },
      },
    }));
  };

  const handleResetAdjustments = () => {
    setIsComparing(false);
    commitStep((snap) => ({
      ...snap,
      state: { ...snap.state, adjustments: { ...DEFAULT_ADJUSTMENTS } },
    }));
  };

  // --- Crop & Rotate Handlers ---
  const rotDims = currentSnap
    ? getRotatedDimensions(currentSnap.width, currentSnap.height, currentSnap.state.transform.rotation)
    : { width: 1, height: 1 };

  const activeAspectPreset =
    CROP_ASPECT_PRESETS.find((p) => p.id === activeState.transform.aspectPreset) ??
    CROP_ASPECT_PRESETS[0];

  const handleSelectAspect = (presetId: CropAspectPresetId) => {
    const preset = CROP_ASPECT_PRESETS.find((p) => p.id === presetId);
    const nextCrop = computeAspectCrop(rotDims.width, rotDims.height, preset?.ratio ?? null);
    commitStep((snap) => ({
      ...snap,
      state: {
        ...snap.state,
        transform: { ...snap.state.transform, aspectPreset: presetId, crop: nextCrop },
      },
    }));
  };

  const handleRotate = (direction: 'left' | 'right') => {
    commitStep((snap) => {
      const nextRot = rotateQuarter(snap.state.transform.rotation, direction);
      const nextDims = getRotatedDimensions(snap.width, snap.height, nextRot);
      const preset = CROP_ASPECT_PRESETS.find(
        (p) => p.id === snap.state.transform.aspectPreset
      );
      return {
        ...snap,
        state: {
          ...snap.state,
          transform: {
            ...snap.state.transform,
            rotation: nextRot,
            crop: preset?.ratio
              ? computeAspectCrop(nextDims.width, nextDims.height, preset.ratio)
              : { ...FULL_CROP },
          },
        },
      };
    });
  };

  const handleStraightenChange = (deg: number) => {
    updateLiveSnapshot((snap) => ({
      ...snap,
      state: {
        ...snap.state,
        transform: { ...snap.state.transform, straighten: deg },
      },
    }));
  };

  const handleFlip = (axis: 'x' | 'y') => {
    commitStep((snap) => ({
      ...snap,
      state: {
        ...snap.state,
        transform: {
          ...snap.state.transform,
          flipX: axis === 'x' ? !snap.state.transform.flipX : snap.state.transform.flipX,
          flipY: axis === 'y' ? !snap.state.transform.flipY : snap.state.transform.flipY,
        },
      },
    }));
  };

  const handleCropChange = (nextCrop: CropRect) => {
    updateLiveSnapshot((snap) => ({
      ...snap,
      state: {
        ...snap.state,
        transform: { ...snap.state.transform, crop: nextCrop },
      },
    }));
  };

  const handleResetTransform = () => {
    commitStep((snap) => ({
      ...snap,
      state: {
        ...snap.state,
        transform: { ...DEFAULT_TRANSFORM, crop: { ...FULL_CROP } },
      },
    }));
  };

  // --- Text & Watermark Handlers ---
  const handleAddText = () => {
    const newId = generateEditorId('txt');
    const newOverlay: TextOverlay = {
      id: newId,
      text: 'DocStudio',
      x: 0.5,
      y: 0.5,
      fontFamily: 'sans',
      size: 7,
      color: '#FFFFFF',
      opacity: 0.9,
      bold: true,
    };
    setSelectedOverlayId(newId);
    commitStep((snap) => ({
      ...snap,
      state: {
        ...snap.state,
        textOverlays: [...snap.state.textOverlays, newOverlay],
      },
    }));
  };

  const handleUpdateOverlay = (
    id: string,
    patch: Partial<TextOverlay>,
    commit = false
  ) => {
    const fn = (snap: PhotoStudioSnapshot): PhotoStudioSnapshot => ({
      ...snap,
      state: {
        ...snap.state,
        textOverlays: snap.state.textOverlays.map((o) =>
          o.id === id ? { ...o, ...patch } : o
        ),
      },
    });
    if (commit) {
      commitStep(fn);
    } else {
      updateLiveSnapshot(fn);
    }
  };

  const handleDeleteOverlay = (id: string) => {
    commitStep((snap) => {
      const next = snap.state.textOverlays.filter((o) => o.id !== id);
      if (selectedOverlayId === id) {
        setSelectedOverlayId(next[0]?.id ?? null);
      }
      return {
        ...snap,
        state: { ...snap.state, textOverlays: next },
      };
    });
  };

  // --- Draw & Privacy Blur Handlers ---
  const handleUndoStroke = () => {
    if (activeState.strokes.length === 0) return;
    commitStep((snap) => ({
      ...snap,
      state: { ...snap.state, strokes: snap.state.strokes.slice(0, -1) },
    }));
  };

  const handleClearStrokes = () => {
    if (activeState.strokes.length === 0) return;
    commitStep((snap) => ({
      ...snap,
      state: { ...snap.state, strokes: [] },
    }));
  };

  // --- Stage Pinch-to-Zoom, Pan & Double-Tap Handlers ---
  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-testid="zoom-pill"]')) {
      return;
    }

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2) {
      if (activeStrokeIdRef.current && gestureStartRef.current) {
        const revert = gestureStartRef.current;
        gestureStartRef.current = null;
        setHistory((prev) => (prev ? { ...prev, present: revert } : prev));
      }
      activeStrokeIdRef.current = null;
      draggingOverlayIdRef.current = null;
      panStartRef.current = null;

      const pts = Array.from(activePointersRef.current.values());
      pinchStartRef.current = {
        distance: pointerDistance(pts[0], pts[1]),
        zoom: zoomPan.zoom,
        pan: { ...zoomPan.pan },
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
      };
      return;
    }

    if (subTab !== 'draw' && e.pointerType !== 'mouse') {
      const now = Date.now();
      const prevTap = lastTapRef.current;
      if (
        prevTap &&
        now - prevTap.time < 300 &&
        Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 28
      ) {
        lastTapRef.current = null;
        resetZoomPan();
        return;
      }
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
    }

    const isInteractiveTool =
      (subTab === 'draw' && !isComparing) ||
      (subTab === 'text' && activeState.textOverlays.length > 0 && !isComparing);
    const hitCropHandle = Boolean((e.target as HTMLElement).closest('[data-testid="crop-overlay"]'));

    if (zoomPan.zoom > 1 && !isInteractiveTool && !hitCropHandle) {
      e.currentTarget.setPointerCapture(e.pointerId);
      panStartRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPan: { ...zoomPan.pan },
      };
    }
  };

  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      e.preventDefault();
      const pts = Array.from(activePointersRef.current.values());
      const dist = pointerDistance(pts[0], pts[1]);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const pinch = pinchStartRef.current;
      const nextZoom = computePinchZoom(pinch.zoom, pinch.distance, dist);
      if (nextZoom <= 1) {
        setZoomPan(INITIAL_ZOOM_PAN);
      } else {
        const nextPan = computeClampedPan(
          {
            x: pinch.pan.x + (midX - pinch.midX),
            y: pinch.pan.y + (midY - pinch.midY),
          },
          nextZoom
        );
        setZoomPan({ zoom: nextZoom, pan: nextPan });
      }
      return;
    }

    if (panStartRef.current && panStartRef.current.pointerId === e.pointerId) {
      e.preventDefault();
      const panStart = panStartRef.current;
      const nextPan = computeClampedPan(
        {
          x: panStart.startPan.x + (e.clientX - panStart.startX),
          y: panStart.startPan.y + (e.clientY - panStart.startY),
        },
        zoomPan.zoom
      );
      setZoomPan((prev) => ({ ...prev, pan: nextPan }));
    }
  };

  const handleStagePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (panStartRef.current?.pointerId === e.pointerId) {
      panStartRef.current = null;
    }
  };

  const handleStageDoubleClick = () => {
    if (subTab === 'draw') return;
    if (zoomPan.zoom > 1) {
      resetZoomPan();
    }
  };

  // --- Canvas Direct Pointer Handlers (Draw/Blur & Text Dragging) ---
  const getNormalizedCanvasPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: clampNormalized((e.clientX - rect.left) / Math.max(1, rect.width)),
      y: clampNormalized((e.clientY - rect.top) / Math.max(1, rect.height)),
    };
  };

  const handleCanvasPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (isComparing) return;
    if (activePointersRef.current.size >= 1) return;

    if (subTab === 'draw') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      beginGesture();
      const pt = getNormalizedCanvasPoint(e);
      const strokeId = generateEditorId('stk');
      const newStroke: DrawStroke = {
        id: strokeId,
        tool: drawTool,
        color: drawColor,
        size: brushSize,
        opacity: drawTool === 'highlighter' ? 0.42 : 1,
        points: [pt],
      };
      activeStrokeIdRef.current = strokeId;
      updateLiveSnapshot((snap) => ({
        ...snap,
        state: { ...snap.state, strokes: [...snap.state.strokes, newStroke] },
      }));
    } else if (subTab === 'text' && activeState.textOverlays.length > 0) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      beginGesture();
      const pt = getNormalizedCanvasPoint(e);
      let target =
        activeState.textOverlays.find((o) => o.id === selectedOverlayId) ??
        activeState.textOverlays[0];
      let bestDist = Infinity;
      for (const o of activeState.textOverlays) {
        const d = Math.hypot(o.x - pt.x, o.y - pt.y);
        if (d < bestDist && d < 0.28) {
          bestDist = d;
          target = o;
        }
      }
      setSelectedOverlayId(target.id);
      draggingOverlayIdRef.current = target.id;
      overlayDragOffsetRef.current = { dx: target.x - pt.x, dy: target.y - pt.y };
    }
  };

  const handleCanvasPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.size >= 2) return;

    if (activeStrokeIdRef.current) {
      e.preventDefault();
      const pt = getNormalizedCanvasPoint(e);
      const strokeId = activeStrokeIdRef.current;
      updateLiveSnapshot((snap) => ({
        ...snap,
        state: {
          ...snap.state,
          strokes: snap.state.strokes.map((s) => {
            if (s.id !== strokeId) return s;
            const last = s.points[s.points.length - 1];
            if (last && Math.hypot(last.x - pt.x, last.y - pt.y) < 0.004) {
              return s;
            }
            return { ...s, points: [...s.points, pt] };
          }),
        },
      }));
    } else if (draggingOverlayIdRef.current) {
      e.preventDefault();
      const pt = getNormalizedCanvasPoint(e);
      const id = draggingOverlayIdRef.current;
      const offset = overlayDragOffsetRef.current;
      updateLiveSnapshot((snap) => ({
        ...snap,
        state: {
          ...snap.state,
          textOverlays: snap.state.textOverlays.map((o) =>
            o.id === id
              ? {
                  ...o,
                  x: clampNormalized(pt.x + offset.dx),
                  y: clampNormalized(pt.y + offset.dy),
                }
              : o
          ),
        },
      }));
    }
  };

  const handleCanvasPointerUp = () => {
    if (activeStrokeIdRef.current || draggingOverlayIdRef.current) {
      activeStrokeIdRef.current = null;
      draggingOverlayIdRef.current = null;
      endGesture();
    }
  };

  // --- Full-Resolution Export ---
  const handleExport = async () => {
    if (!sourceImage || !decodedImg || !currentSnap || isExporting) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setIsExporting(true);

    try {
      const isJpegLike = outputFormat === 'jpeg' || outputFormat === 'pdf';
      const fullCanvas = renderEditedPhotoCanvas(decodedImg, currentSnap.state, {
        applyCrop: true,
        fillWhiteBackground: isJpegLike,
      });

      const ext = formatToExtension(outputFormat);
      const downloadName = sanitizeFileName(
        outputBaseName || `${sourceImage.name}-studio`,
        'docstudio-photo',
        ext
      );

      let outBlob: Blob;
      if (outputFormat === 'pdf') {
        const orientation =
          fullCanvas.width > fullCanvas.height ? 'landscape' : 'portrait';
        outBlob = exportCanvasToA4PdfBlob(fullCanvas, {
          orientation,
          marginPreset: 'none',
          jpegQuality: 0.93,
        });
      } else {
        outBlob = await canvasToBlob(
          fullCanvas,
          outputFormat,
          outputFormat === 'png' ? undefined : 0.95
        );
      }

      triggerBlobDownload(outBlob, downloadName);
      setStatusMessage(
        `Downloaded ${downloadName} (${fullCanvas.width} × ${fullCanvas.height} px · ${formatFileSize(outBlob.size)}).`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Export failed. Please try again.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const outputLabel = formatDisplayLabel(outputFormat);
  const outputExt = formatToExtension(outputFormat);
  const outputWidthPx = Math.max(1, Math.round(rotDims.width * activeState.transform.crop.width));
  const outputHeightPx = Math.max(1, Math.round(rotDims.height * activeState.transform.crop.height));
  const isZoomed = zoomPan.zoom > 1;
  const zoomPercentLabel = formatZoomPercent(zoomPan.zoom);

  return (
    <section aria-labelledby="photo-studio-heading" className={sourceImage ? '' : 'space-y-5'}>
      {!sourceImage ? (
        <>
          <div className="space-y-1">
            <h1
              id="photo-studio-heading"
              className="font-display text-2xl sm:text-[30px] font-bold tracking-tight text-slate-950 dark:text-white"
            >
              Photo Studio{' '}
              <span className="bg-gradient-to-r from-orange-500 via-rose-500 to-pink-500 bg-clip-text text-transparent">
                & Pro Editor
              </span>
            </h1>
            <p className="max-w-2xl text-sm sm:text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
              Color-grade, crop, add text or watermarks, highlight documents, and blur sensitive details at full resolution.
            </p>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900 dark:border-red-900/70 dark:bg-red-950/90 dark:text-red-100"
            >
              <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <p className="leading-snug">{errorMessage}</p>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <Dropzone
                title="Upload a photo or document to edit"
                subtitle="Choose any JPG, PNG, or WEBP image. Every edit exports at 100% full resolution."
                buttonLabel="Choose photo"
                inputAriaLabel="Upload JPG, PNG, or WEBP photo for Photo Studio"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                onFilesSelected={handleFileSelected}
              />
            </div>
            <div className="studio-card rounded-3xl p-6 lg:col-span-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Pro mobile editing suite
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                  Everything from Passport 35×45mm cropping to privacy blur brushes, zoom & pan inspection, true 1-step Undo/Redo, and crisp B&W scans.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {PHOTO_PRESETS.map((preset) => (
                  <div
                    key={preset.id}
                    className="flex items-center gap-2.5 rounded-2xl bg-slate-100/90 px-3 py-2.5 dark:bg-white/[0.08]"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-6 w-6 shrink-0 rounded-lg bg-gradient-to-br shadow-sm ${preset.swatchClass}`}
                    />
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {preset.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : (
        /* Strict 100dvh fixed split layout: ONE slim 44px top bar + 52% pinned preview + scrollable bottom controls */
        <div
          data-testid="photo-studio-fullscreen"
          className="fixed inset-0 z-30 flex h-dvh w-full flex-col overflow-hidden"
        >
          {/* Hidden quick-replace input */}
          <input
            ref={replaceInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            aria-label="Replace photo quickly"
            className="hidden"
            onChange={(e) => {
              const files = e.target.files ? Array.from(e.target.files) : [];
              if (files.length > 0) void handleFileSelected(files);
              e.target.value = '';
            }}
          />

          {/* SINGLE slim compact 44px merged top bar */}
          <header
            data-testid="photo-slim-topbar"
            className="flex h-[44px] w-full shrink-0 items-center justify-between gap-1.5 border-b border-slate-200/80 bg-white/95 px-2 sm:px-4 dark:border-white/[0.12] dark:bg-[#090d1f]/96"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={onBackToStudio}
                aria-label="Back to Studio"
                className="inline-flex h-[32px] items-center gap-1 rounded-lg border border-slate-300/90 bg-white px-2 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-50 active:scale-[0.96] dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Back to Studio</span>
                <span className="sm:hidden">Back</span>
              </button>

              <span
                data-testid="photo-compare-state"
                className="hidden md:inline font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums truncate pl-1"
              >
                {isComparing ? 'Before · Original' : `${outputWidthPx} × ${outputHeightPx} px`}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                aria-label="Undo edit"
                title="Undo"
                className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <Undo2 className="h-[15px] w-[15px]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                aria-label="Redo edit"
                title="Redo"
                className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <Redo2 className="h-[15px] w-[15px]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onPointerDown={() => setIsComparing(true)}
                onPointerUp={() => setIsComparing(false)}
                onPointerLeave={() => setIsComparing(false)}
                onPointerCancel={() => setIsComparing(false)}
                aria-pressed={isComparing}
                aria-label="Hold to Compare"
                title="Hold to Compare"
                className={`inline-flex h-[32px] select-none items-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors cursor-pointer ${
                  isComparing
                    ? 'bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-sm'
                    : 'border border-slate-300/90 bg-white text-slate-900 hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-white'
                }`}
              >
                <Eye className="h-[15px] w-[15px] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Compare</span>
              </button>
              <button
                type="button"
                onClick={() => replaceInputRef.current?.click()}
                aria-label="Replace photo"
                title="Replace photo"
                className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-slate-900 transition-colors hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <ImagePlus className="h-[15px] w-[15px]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                aria-label="Remove photo"
                title="Remove photo"
                className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-rose-600 transition-colors hover:bg-rose-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-amber-300 cursor-pointer"
              >
                {isDark ? (
                  <Sun className="h-[15px] w-[15px]" aria-hidden="true" />
                ) : (
                  <Moon className="h-[15px] w-[15px] text-violet-600" aria-hidden="true" />
                )}
              </button>
            </div>
          </header>

          {/* Main 52% pinned preview / 48% scrollable controls on mobile; side-by-side split on desktop */}
          <div className="flex flex-1 min-h-0 flex-col lg:grid lg:grid-cols-12 lg:gap-0">
            {/* Pinned live photo preview: EXACT 52% height on mobile, full pinned height on desktop */}
            <div
              data-testid="photo-preview-pane"
              className="flex h-[52%] w-full shrink-0 flex-col border-b border-slate-200/80 bg-white/75 dark:border-white/[0.12] dark:bg-[#070a18]/85 lg:col-span-7 lg:h-full lg:border-b-0 lg:border-r"
            >
              <div
                ref={stageRef}
                data-testid="photo-zoom-stage"
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onPointerCancel={handleStagePointerUp}
                onDoubleClick={handleStageDoubleClick}
                onWheel={handleStageWheel}
                className={`checkerboard relative flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden p-2.5 sm:p-4 lg:p-6 ${
                  isZoomed && subTab !== 'draw' ? 'cursor-grab active:cursor-grabbing touch-none' : 'touch-pan-y'
                }`}
              >
                {/* Live dimension badge on mobile/tablet */}
                <span
                  data-testid="photo-dims-badge"
                  className="pointer-events-none absolute left-2.5 top-2 z-20 rounded-full bg-slate-900/75 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-white tabular-nums md:hidden"
                >
                  {isComparing ? 'Original' : `${outputWidthPx} × ${outputHeightPx}`}
                </span>

                {/* Feedback toast */}
                {toastMessage ? (
                  <div
                    role="status"
                    data-testid="photo-toast"
                    className="pointer-events-none absolute bottom-2.5 left-2.5 z-30 max-w-[calc(100%-148px)]"
                  >
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/80 bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white shadow-lg dark:border-emerald-400/40 dark:bg-emerald-500">
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{toastMessage}</span>
                    </span>
                  </div>
                ) : null}

                {/* Zoom & Pan wrapper */}
                <div
                  data-testid="photo-zoom-layer"
                  className="relative inline-flex max-h-full max-w-full items-center justify-center rounded-xl shadow-lg"
                  style={
                    zoomPan.zoom === 1 && zoomPan.pan.x === 0 && zoomPan.pan.y === 0
                      ? undefined
                      : {
                          transform: `translate3d(${zoomPan.pan.x}px, ${zoomPan.pan.y}px, 0) scale(${zoomPan.zoom})`,
                          transformOrigin: 'center center',
                        }
                  }
                >
                  <canvas
                    ref={previewCanvasRef}
                    data-testid="photo-studio-canvas"
                    aria-label="Live Photo Studio editor canvas"
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerUp}
                    className={`block max-h-[calc((100dvh-44px)*0.52-24px)] max-w-full h-auto w-auto rounded-xl lg:max-h-[calc(100dvh-100px)] ${
                      subTab === 'draw' && !isComparing
                        ? 'cursor-crosshair touch-none'
                        : subTab === 'text' && activeState.textOverlays.length > 0 && !isComparing
                          ? 'cursor-move touch-none'
                          : ''
                    }`}
                  />

                  {subTab === 'crop' && !isComparing ? (
                    <CropOverlay
                      crop={activeState.transform.crop}
                      aspectRatio={activeAspectPreset.ratio}
                      frameWidth={rotDims.width}
                      frameHeight={rotDims.height}
                      onDragStart={beginGesture}
                      onChange={handleCropChange}
                      onDragEnd={endGesture}
                    />
                  ) : null}
                </div>

                {/* Compact floating zoom pill */}
                <div
                  data-testid="zoom-pill"
                  role="group"
                  aria-label="Zoom controls"
                  className="absolute right-2.5 bottom-2 z-20 inline-flex items-center gap-0.5 rounded-full border border-slate-300/90 bg-white/95 p-0.5 shadow-md dark:border-white/20 dark:bg-[#0e142d]/95"
                >
                  <button
                    type="button"
                    onClick={() => handleZoomStep('out')}
                    disabled={zoomPan.zoom <= MIN_ZOOM}
                    aria-label="Zoom out"
                    className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full text-slate-900 hover:bg-slate-100 disabled:opacity-35 dark:text-white dark:hover:bg-white/15 cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={resetZoomPan}
                    data-testid="zoom-level"
                    aria-label="Reset zoom to 100%"
                    className="inline-flex h-[28px] min-w-[44px] items-center justify-center rounded-full px-1 font-mono text-[11px] font-bold text-slate-950 hover:bg-slate-100 tabular-nums dark:text-white dark:hover:bg-white/15 cursor-pointer"
                  >
                    {zoomPercentLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoomStep('in')}
                    disabled={zoomPan.zoom >= MAX_ZOOM}
                    aria-label="Zoom in"
                    className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full text-slate-900 hover:bg-slate-100 disabled:opacity-35 dark:text-white dark:hover:bg-white/15 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Independently scrollable bottom controls panel */}
            <div
              data-testid="photo-controls-pane"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-white/60 px-3 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] dark:bg-[#060918]/75 lg:col-span-5 lg:h-full lg:p-4"
            >
              <div className="studio-card space-y-3.5 rounded-2xl p-3.5 sm:p-4 lg:space-y-4 lg:rounded-3xl">
                {/* Sub-tab navigation strip */}
                <nav
                  aria-label="Photo Studio tools"
                  className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-200/75 p-1 dark:bg-white/[0.08]"
                >
                  {SUB_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active = subTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleSelectSubTab(tab.id)}
                        aria-pressed={active}
                        className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[9.5px] tracking-[-0.015em] sm:text-[11px] sm:tracking-normal font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer text-center ${
                          active
                            ? 'bg-gradient-to-r from-orange-500 via-rose-500 to-pink-500 text-white shadow-md shadow-rose-500/30'
                            : 'text-slate-800 hover:bg-white hover:text-slate-950 dark:text-slate-100 dark:hover:bg-white/[0.12] dark:hover:text-white'
                        }`}
                      >
                        <Icon className="h-[15px] w-[15px] shrink-0" aria-hidden="true" />
                        <span className="whitespace-nowrap">{tab.label}</span>
                      </button>
                    );
                  })}
                </nav>

                {errorMessage ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-900 dark:border-red-900/70 dark:bg-red-950/90 dark:text-red-100"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p className="leading-snug">{errorMessage}</p>
                  </div>
                ) : null}

                {statusMessage ? (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-950 dark:border-emerald-900/70 dark:bg-emerald-950/90 dark:text-emerald-100"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p className="leading-snug">{statusMessage}</p>
                  </div>
                ) : null}

                {subTab === 'adjust' ? (
                  <AdjustPanel
                    adjustments={activeState.adjustments}
                    onApplyPreset={handleApplyPreset}
                    onSliderStart={beginGesture}
                    onSliderEnd={endGesture}
                    onSliderChange={handleSliderChange}
                    onResetAdjustments={handleResetAdjustments}
                  />
                ) : null}

                {subTab === 'crop' ? (
                  <CropRotatePanel
                    transform={activeState.transform}
                    onSelectAspect={handleSelectAspect}
                    onRotate={handleRotate}
                    onStraightenStart={beginGesture}
                    onStraightenEnd={endGesture}
                    onStraightenChange={handleStraightenChange}
                    onFlip={handleFlip}
                    onResetTransform={handleResetTransform}
                  />
                ) : null}

                {subTab === 'text' ? (
                  <TextWatermarkPanel
                    overlays={activeState.textOverlays}
                    selectedId={selectedOverlayId}
                    onSelect={setSelectedOverlayId}
                    onAdd={handleAddText}
                    onUpdateStart={beginGesture}
                    onUpdateEnd={endGesture}
                    onUpdate={(id, patch, commit) => handleUpdateOverlay(id, patch, commit)}
                    onDelete={handleDeleteOverlay}
                  />
                ) : null}

                {subTab === 'draw' ? (
                  <DrawBlurPanel
                    activeTool={drawTool}
                    color={drawColor}
                    brushSize={brushSize}
                    strokeCount={activeState.strokes.length}
                    onToolChange={setDrawTool}
                    onColorChange={setDrawColor}
                    onBrushSizeChange={setBrushSize}
                    onUndoStroke={handleUndoStroke}
                    onClearStrokes={handleClearStrokes}
                  />
                ) : null}

                {/* Clear Cancel / Apply / Reset All edit confirmation bar */}
                <div
                  data-testid="photo-action-bar"
                  className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.12]"
                >
                  <button
                    type="button"
                    onClick={handleResetAll}
                    disabled={isAtOriginal}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-300/90 bg-white px-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/20 dark:bg-white/[0.08] dark:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Reset All</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCancelTab}
                      disabled={!isTabDirty}
                      aria-label="Cancel edits"
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-slate-300/90 bg-white px-3 text-xs font-semibold text-slate-900 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Cancel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleApplyTab()}
                      disabled={isApplyingCrop}
                      aria-label="Apply edits"
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl px-3.5 text-xs font-semibold cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
                        isTabDirty
                          ? 'studio-sunset-btn text-white shadow-sm'
                          : 'border border-emerald-500/50 bg-emerald-600/15 text-emerald-900 hover:bg-emerald-600/25 dark:border-emerald-400/45 dark:bg-emerald-500/20 dark:text-emerald-100'
                      }`}
                    >
                      {isApplyingCrop ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                      ) : (
                        <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{subTab === 'crop' && isTabDirty ? 'Apply Crop' : isTabDirty ? 'Apply' : 'Done'}</span>
                    </button>
                  </div>
                </div>

                {/* Multi-Format Full-Res Download Section */}
                <div className="border-t border-slate-200/80 pt-3 space-y-3 dark:border-white/[0.10]">
                  <SegmentedControl
                    compact
                    label="Download format"
                    options={EXPORT_FORMAT_OPTIONS}
                    value={outputFormat}
                    onChange={(fmt) => {
                      setStatusMessage(null);
                      setOutputFormat(fmt);
                    }}
                  />

                  <div className="space-y-1.5">
                    <label
                      htmlFor="photo-output-filename"
                      className="block text-[12px] font-semibold text-slate-900 dark:text-white"
                    >
                      Output file name
                    </label>
                    <div className="flex items-center overflow-hidden rounded-xl border border-slate-300/90 bg-white focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/20 dark:border-white/20 dark:bg-slate-950/80">
                      <input
                        id="photo-output-filename"
                        type="text"
                        value={outputBaseName}
                        onChange={(e) => setOutputBaseName(e.target.value)}
                        placeholder="docstudio-photo"
                        className="min-h-[40px] w-full bg-transparent px-3.5 text-sm font-medium text-slate-950 placeholder:text-slate-400 focus:outline-none dark:text-white"
                      />
                      <span className="select-none pr-3.5 font-mono text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0 dark:text-slate-300">
                        .{outputExt}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleExport}
                    disabled={isExporting}
                    className={`flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
                      isExporting
                        ? 'cursor-not-allowed bg-slate-400'
                        : 'studio-sunset-btn cursor-pointer'
                    }`}
                  >
                    {isExporting ? (
                      <>
                        <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
                        <span>Exporting full res...</span>
                      </>
                    ) : (
                      <>
                        <Download className="h-[18px] w-[18px]" aria-hidden="true" />
                        <span>{`Download ${outputLabel} (Full Res)`}</span>
                      </>
                    )}
                  </button>

                  <p className="text-center font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatLabelFromMime(sourceImage.mimeType, sourceImage.name)} ·{' '}
                    {formatFileSize(sourceImage.size)} → {outputWidthPx} × {outputHeightPx} px
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
