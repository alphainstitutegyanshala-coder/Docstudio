import {
  type PointerEvent as ReactPointerEvent,
  type WheelEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  Check,
  Crop,
  Download,
  Eraser,
  Eye,
  Grid3X3,
  Hand,
  ImagePlus,
  Loader2,
  Minus,
  Moon,
  Paintbrush,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  Sparkles,
  Sun,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { useStudioChrome } from '../../context/StudioChromeContext';
import { runAiSubjectSegmentation } from '../../utils/aiBackgroundRemover';
import {
  BACKGROUND_PRESETS,
  applyLineBrushToMask,
  applyMaskEdgePostProcess,
  computeEdgeBackgroundMask,
  refineConfidenceMask,
  sliceImageBuffers,
  type BackgroundPresetId,
} from '../../utils/backgroundStudio';
import {
  formatFileSize,
  isSupportedImageFile,
  sanitizeFileName,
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
  CROP_ASPECT_PRESETS,
  FULL_CROP,
  computeAspectCrop,
  isFullCrop,
  type CropAspectPresetId,
  type CropRect,
} from '../../utils/photoEditorState';
import {
  INITIAL_ZOOM_PAN,
  MAX_ZOOM,
  MIN_ZOOM,
  clampPan,
  clampZoom,
  computePinchZoom,
  formatZoomPercent,
  pointerDistance,
  stepZoom,
  type ZoomPanState,
} from '../../utils/zoomPan';
import { CropOverlay } from '../photo-studio/CropOverlay';
import { PassportSheetTab } from './PassportSheetTab';

type StudioMode = 'editor' | 'passport';
type BgSubTab = 'ai' | 'brush' | 'crop' | 'color';
type InteractionMode = 'pan' | 'erase' | 'restore';
type ExportFormat = 'png' | 'jpeg' | 'webp' | 'pdf';

interface BgStudioSnapshot {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  mask: Uint8Array;
  aiProbs: Float32Array | null;
  bgRemoved: boolean;
  bgPreset: BackgroundPresetId;
  customColor: string;
  aiThreshold: number;
  aiFeather: number;
  edgeFeatherPx: number;
  edgeTrimPx: number;
  colorTolerance: number;
  studio3DEnabled: boolean;
  studio3DStrength: number;
}

const SUB_TABS: readonly { id: BgSubTab; label: string; icon: typeof Sparkles }[] = [
  { id: 'ai', label: 'Auto AI BG', icon: Sparkles },
  { id: 'brush', label: 'Manual Brush', icon: Paintbrush },
  { id: 'crop', label: 'Crop', icon: Crop },
  { id: 'color', label: 'BG Color', icon: Palette },
];

function cloneBgSnapshot(s: BgStudioSnapshot): BgStudioSnapshot {
  return {
    width: s.width,
    height: s.height,
    rgba: new Uint8ClampedArray(s.rgba),
    mask: new Uint8Array(s.mask),
    aiProbs: s.aiProbs ? new Float32Array(s.aiProbs) : null,
    bgRemoved: s.bgRemoved,
    bgPreset: s.bgPreset,
    customColor: s.customColor,
    aiThreshold: s.aiThreshold,
    aiFeather: s.aiFeather,
    edgeFeatherPx: s.edgeFeatherPx,
    edgeTrimPx: s.edgeTrimPx,
    colorTolerance: s.colorTolerance,
    studio3DEnabled: s.studio3DEnabled,
    studio3DStrength: s.studio3DStrength,
  };
}

function drawStudioBackdropAndSubject(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bgColor: string | null,
  fgCanvas: HTMLCanvasElement,
  enable3D: boolean,
  strengthPct: number,
  hasMaskCutout: boolean
) {
  const s = Math.max(0, Math.min(1, strengthPct / 100));

  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, w, h);

    if (enable3D && s > 0) {
      // Soft radial studio key light behind subject + gentle corner depth vignette
      const cx = w * 0.5;
      const cy = h * 0.38;
      const outerR = Math.max(w, h) * 0.85;
      const lightGrad = ctx.createRadialGradient(cx, cy, outerR * 0.05, cx, cy, outerR);
      lightGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.34 * s).toFixed(3)})`);
      lightGrad.addColorStop(0.45, `rgba(255, 255, 255, ${(0.08 * s).toFixed(3)})`);
      lightGrad.addColorStop(1, `rgba(15, 23, 42, ${(0.22 * s).toFixed(3)})`);
      ctx.fillStyle = lightGrad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  if (enable3D && hasMaskCutout && s > 0) {
    ctx.save();
    const scale = Math.max(0.5, Math.min(2.2, Math.max(w, h) / 600));
    ctx.shadowColor = `rgba(15, 23, 42, ${(0.42 * s).toFixed(3)})`;
    ctx.shadowBlur = Math.round(28 * s * scale);
    ctx.shadowOffsetX = Math.round(6 * s * scale);
    ctx.shadowOffsetY = Math.round(12 * s * scale);
    ctx.drawImage(fgCanvas, 0, 0);
    ctx.restore();
  } else {
    ctx.drawImage(fgCanvas, 0, 0);
  }
}

export function BackgroundStudioTool() {
  const { theme, activeToolId, onToggleTheme, onBackToStudio, setHideGlobalHeader } =
    useStudioChrome();
  const isDark = theme === 'dark';

  const [studioMode, setStudioMode] = useState<StudioMode>('editor');
  const [subTab, setSubTab] = useState<BgSubTab>('ai');
  const [sourceItem, setSourceItem] = useState<LoadedImageItem | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  // Real AI segmentation loading state
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [isAiRunning, setIsAiRunning] = useState(false);
  const [isComparing, setIsComparing] = useState(false);

  // Active editor settings mirrored from live snapshot for crisp React rendering
  const [bgRemoved, setBgRemoved] = useState(false);
  const [aiThreshold, setAiThreshold] = useState(0.5);
  const [aiFeather, setAiFeather] = useState(2);
  const [edgeFeatherPx, setEdgeFeatherPx] = useState(0);
  const [edgeTrimPx, setEdgeTrimPx] = useState(0);
  const [colorTolerance, setColorTolerance] = useState(32);
  const [studio3DEnabled, setStudio3DEnabled] = useState(true);
  const [studio3DStrength, setStudio3DStrength] = useState(55);
  const [bgPreset, setBgPreset] = useState<BackgroundPresetId>('passport-blue');
  const [customColor, setCustomColor] = useState('#0EA5E9');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');

  // Brush & interaction mode
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('erase');
  const [brushSize, setBrushSize] = useState(28);
  const [brushSoftness, setBrushSoftness] = useState<'soft' | 'hard'>('soft');

  // Interactive crop state (applied & sliced on Apply!)
  const [cropRect, setCropRect] = useState<CropRect>({ ...FULL_CROP });
  const [aspectPreset, setAspectPreset] = useState<CropAspectPresetId>('free');

  // True 1-Step Undo / Redo history counts & revision trigger
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false, rev: 0 });
  const [dims, setDims] = useState({ w: 0, h: 0 });

  // Zoom / pan state
  const [zoomPan, setZoomPan] = useState<ZoomPanState>(INITIAL_ZOOM_PAN);

  // Refs holding heavy typed arrays (zero React re-render overhead!)
  const pastRef = useRef<BgStudioSnapshot[]>([]);
  const futureRef = useRef<BgStudioSnapshot[]>([]);
  const originalSnapRef = useRef<BgStudioSnapshot | null>(null);
  const currentSnapRef = useRef<BgStudioSnapshot | null>(null);
  const tabBaselineRef = useRef<BgStudioSnapshot | null>(null);
  const gestureStartRef = useRef<BgStudioSnapshot | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Active pointers for pinch-to-zoom, pan & brush strokes
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const lastPanPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastBrushPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  // Hide global 58px header when a photo is loaded inside Background Studio
  useEffect(() => {
    if (activeToolId === 'background-studio') {
      setHideGlobalHeader(Boolean(sourceItem));
    }
  }, [activeToolId, sourceItem, setHideGlobalHeader]);

  useEffect(() => {
    return () => {
      if (sourceItem?.previewUrl) {
        URL.revokeObjectURL(sourceItem.previewUrl);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [sourceItem]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2200);
  };

  const selectedBgColor = useMemo<string | null>(() => {
    if (bgPreset === 'custom') return customColor;
    const preset = BACKGROUND_PRESETS.find((p) => p.id === bgPreset);
    return preset ? preset.color : null;
  }, [bgPreset, customColor]);

  const syncUiFromSnapshot = useCallback((snap: BgStudioSnapshot) => {
    setDims({ w: snap.width, h: snap.height });
    setBgRemoved(snap.bgRemoved);
    setBgPreset(snap.bgPreset);
    setCustomColor(snap.customColor);
    setAiThreshold(snap.aiThreshold);
    setAiFeather(snap.aiFeather);
    setEdgeFeatherPx(snap.edgeFeatherPx);
    setEdgeTrimPx(snap.edgeTrimPx);
    setColorTolerance(snap.colorTolerance);
    setStudio3DEnabled(snap.studio3DEnabled);
    setStudio3DStrength(snap.studio3DStrength);
    setHistoryMeta((m) => ({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
      rev: m.rev + 1,
    }));
  }, []);

  const pushUndoStep = useCallback(
    (previousSnap: BgStudioSnapshot) => {
      pastRef.current.push(cloneBgSnapshot(previousSnap));
      if (pastRef.current.length > 20) {
        pastRef.current.shift();
      }
      futureRef.current = [];
      setHistoryMeta((m) => ({
        canUndo: pastRef.current.length > 0,
        canRedo: false,
        rev: m.rev + 1,
      }));
    },
    []
  );

  // Build offscreen canvas containing current RGB image (used as input to MediaPipe AI!)
  const buildRgbCanvas = useCallback((snap: BgStudioSnapshot): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = snap.width;
    c.height = snap.height;
    const ctx = c.getContext('2d');
    if (ctx) {
      const imgData = ctx.createImageData(snap.width, snap.height);
      imgData.data.set(snap.rgba);
      ctx.putImageData(imgData, 0, 0);
    }
    return c;
  }, []);

  // Composite current foreground + mask + chosen background onto a fresh canvas
  const renderCompositedCanvas = useCallback(
    (forceOpaqueWhite = false): HTMLCanvasElement | null => {
      const snap = currentSnapRef.current;
      if (!snap || snap.width === 0 || snap.height === 0) return null;

      const out = document.createElement('canvas');
      out.width = snap.width;
      out.height = snap.height;
      const ctx = out.getContext('2d');
      if (!ctx) return null;

      const bgColor =
        snap.bgPreset === 'custom'
          ? snap.customColor
          : (BACKGROUND_PRESETS.find((p) => p.id === snap.bgPreset)?.color ?? null);
      const fill = bgColor ?? (forceOpaqueWhite ? '#FFFFFF' : null);

      const fgCanvas = document.createElement('canvas');
      fgCanvas.width = snap.width;
      fgCanvas.height = snap.height;
      const fgCtx = fgCanvas.getContext('2d');
      if (!fgCtx) return out;

      const effectiveMask = snap.bgRemoved
        ? applyMaskEdgePostProcess(
            snap.mask,
            snap.width,
            snap.height,
            snap.edgeTrimPx,
            snap.edgeFeatherPx
          )
        : snap.mask;

      const outData = fgCtx.createImageData(snap.width, snap.height);
      const dst = outData.data;
      const len = snap.width * snap.height;
      for (let i = 0; i < len; i += 1) {
        const o = i * 4;
        dst[o] = snap.rgba[o];
        dst[o + 1] = snap.rgba[o + 1];
        dst[o + 2] = snap.rgba[o + 2];
        dst[o + 3] = snap.bgRemoved
          ? Math.min(snap.rgba[o + 3], effectiveMask[i])
          : snap.rgba[o + 3];
      }
      fgCtx.putImageData(outData, 0, 0);
      drawStudioBackdropAndSubject(
        ctx,
        snap.width,
        snap.height,
        fill,
        fgCanvas,
        snap.studio3DEnabled,
        snap.studio3DStrength,
        snap.bgRemoved
      );
      return out;
    },
    []
  );

  // Paint live preview canvas directly (with live edge smoothing, 3D lighting & Hold-to-Compare!)
  const paintPreview = useCallback(() => {
    const canvas = previewCanvasRef.current;
    const snap = isComparing ? originalSnapRef.current : currentSnapRef.current;
    if (!canvas || !snap || snap.width === 0 || snap.height === 0) return;

    if (canvas.width !== snap.width || canvas.height !== snap.height) {
      canvas.width = snap.width;
      canvas.height = snap.height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, snap.width, snap.height);

    const fgCanvas = document.createElement('canvas');
    fgCanvas.width = snap.width;
    fgCanvas.height = snap.height;
    const fgCtx = fgCanvas.getContext('2d');
    if (!fgCtx) return;

    const effectiveMask =
      !isComparing && snap.bgRemoved
        ? applyMaskEdgePostProcess(
            snap.mask,
            snap.width,
            snap.height,
            snap.edgeTrimPx,
            snap.edgeFeatherPx
          )
        : snap.mask;

    const imgData = fgCtx.createImageData(snap.width, snap.height);
    const dst = imgData.data;
    const len = snap.width * snap.height;
    for (let i = 0; i < len; i += 1) {
      const o = i * 4;
      dst[o] = snap.rgba[o];
      dst[o + 1] = snap.rgba[o + 1];
      dst[o + 2] = snap.rgba[o + 2];
      dst[o + 3] = !isComparing && snap.bgRemoved
        ? Math.min(snap.rgba[o + 3], effectiveMask[i])
        : snap.rgba[o + 3];
    }
    fgCtx.putImageData(imgData, 0, 0);
    drawStudioBackdropAndSubject(
      ctx,
      snap.width,
      snap.height,
      !isComparing ? selectedBgColor : null,
      fgCanvas,
      !isComparing && snap.studio3DEnabled,
      snap.studio3DStrength,
      !isComparing && snap.bgRemoved
    );
  }, [isComparing, selectedBgColor]);

  useEffect(() => {
    paintPreview();
  }, [paintPreview, historyMeta.rev, studioMode, subTab]);

  // --- Load Photo ---
  const handleFilesSelected = async (files: File[]) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const file = files[0];
    if (!file) return;

    if (!isSupportedImageFile(file)) {
      setErrorMessage('Please upload a JPG, PNG, or WEBP photo.');
      return;
    }

    try {
      const item = await readImageFile(file);
      const img = await loadImageElement(item.previewUrl);

      const maxEdge = 1280;
      const longEdge = Math.max(img.naturalWidth, img.naturalHeight);
      const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));

      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas rendering is unavailable.');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);

      const imgData = ctx.getImageData(0, 0, w, h);
      const initMask = new Uint8Array(w * h);
      initMask.fill(255);

      const initialSnap: BgStudioSnapshot = {
        width: w,
        height: h,
        rgba: new Uint8ClampedArray(imgData.data),
        mask: initMask,
        aiProbs: null,
        bgRemoved: false,
        bgPreset: 'passport-blue',
        customColor: '#0EA5E9',
        aiThreshold: 0.5,
        aiFeather: 2,
        edgeFeatherPx: 0,
        edgeTrimPx: 0,
        colorTolerance: 32,
        studio3DEnabled: true,
        studio3DStrength: 55,
      };

      originalSnapRef.current = cloneBgSnapshot(initialSnap);
      currentSnapRef.current = cloneBgSnapshot(initialSnap);
      tabBaselineRef.current = cloneBgSnapshot(initialSnap);
      pastRef.current = [];
      futureRef.current = [];

      setSourceItem(item);
      setStudioMode('editor');
      setSubTab('ai');
      setCropRect({ ...FULL_CROP });
      setAspectPreset('free');
      setZoomPan(INITIAL_ZOOM_PAN);
      syncUiFromSnapshot(currentSnapRef.current);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const handleClearImage = () => {
    setSourceItem(null);
    originalSnapRef.current = null;
    currentSnapRef.current = null;
    tabBaselineRef.current = null;
    pastRef.current = [];
    futureRef.current = [];
    setDims({ w: 0, h: 0 });
    setBgRemoved(false);
    setStatusMessage(null);
    setErrorMessage(null);
    setZoomPan(INITIAL_ZOOM_PAN);
    setHideGlobalHeader(false);
  };

  // --- REAL Client-Side AI Background Removal (MediaPipe Selfie Segmentation) ---
  const handleRunAiBgRemove = async () => {
    const snap = currentSnapRef.current;
    if (!snap || isAiRunning) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setIsAiRunning(true);
    setAiStatus('Loading AI model…');

    try {
      const rgbCanvas = buildRgbCanvas(snap);
      const probs = await runAiSubjectSegmentation(rgbCanvas, (msg) => setAiStatus(msg));

      const refined = refineConfidenceMask(
        probs,
        snap.width,
        snap.height,
        snap.aiThreshold,
        snap.aiFeather
      );

      // Guard against wiping the whole photo when no person is found (e.g. products, docs, logos)
      let keptPixels = 0;
      for (let i = 0; i < refined.length; i += 1) {
        if (refined[i] >= 128) keptPixels += 1;
      }
      const keptRatio = refined.length > 0 ? keptPixels / refined.length : 0;

      if (keptRatio < 0.015) {
        showToast('No person detected');
        setStatusMessage(
          'No person detected by AI. For documents, logos, or objects, use Solid Backdrop Fallback below or Manual Brush.'
        );
        return;
      }

      pushUndoStep(snap);
      snap.aiProbs = probs;
      snap.mask = refined;
      snap.bgRemoved = true;

      syncUiFromSnapshot(snap);
      showToast('AI background removed');
      setStatusMessage('Subject cut out with AI — refine edges in Manual Brush if needed.');
    } catch (err) {
      // Clear helpful fallback message if offline/CDN blocked
      setErrorMessage(
        err instanceof Error
          ? `AI model unavailable (${err.message}). Try Smart Color Fill or check internet connection.`
          : 'AI model could not load. Try Smart Color Fill.'
      );
    } finally {
      setIsAiRunning(false);
      setAiStatus(null);
    }
  };

  // Secondary solid-backdrop fallback for objects/documents/offline use
  const handleRunColorFillRemove = () => {
    const snap = currentSnapRef.current;
    if (!snap) return;
    setErrorMessage(null);
    setStatusMessage(null);
    pushUndoStep(snap);
    snap.mask = computeEdgeBackgroundMask(
      snap.rgba,
      snap.width,
      snap.height,
      snap.colorTolerance,
      2
    );
    snap.aiProbs = null;
    snap.bgRemoved = true;
    syncUiFromSnapshot(snap);
    showToast('Background removed');
  };

  // Live threshold / feather adjustment from cached AI confidence map (instant, zero re-inference!)
  const handleAiParamChange = (threshold: number, feather: number) => {
    const snap = currentSnapRef.current;
    if (!snap) return;
    snap.aiThreshold = threshold;
    snap.aiFeather = feather;
    setAiThreshold(threshold);
    setAiFeather(feather);
    if (snap.aiProbs) {
      snap.mask = refineConfidenceMask(snap.aiProbs, snap.width, snap.height, threshold, feather);
      snap.bgRemoved = true;
      setHistoryMeta((m) => ({ ...m, rev: m.rev + 1 }));
    }
  };

  const handleSelectBgPreset = (presetId: BackgroundPresetId, nextCustom?: string) => {
    const snap = currentSnapRef.current;
    if (!snap) return;
    pushUndoStep(snap);
    snap.bgPreset = presetId;
    if (nextCustom) snap.customColor = nextCustom;
    syncUiFromSnapshot(snap);
  };

  // --- Undo / Redo / Cancel / Apply / Reset All ---
  const handleUndo = () => {
    const prev = pastRef.current.pop();
    const curr = currentSnapRef.current;
    if (!prev || !curr) return;
    futureRef.current.unshift(cloneBgSnapshot(curr));
    currentSnapRef.current = prev;
    tabBaselineRef.current = cloneBgSnapshot(prev);
    syncUiFromSnapshot(prev);
    showToast('Undid 1 step');
  };

  const handleRedo = () => {
    const next = futureRef.current.shift();
    const curr = currentSnapRef.current;
    if (!next || !curr) return;
    pastRef.current.push(cloneBgSnapshot(curr));
    currentSnapRef.current = next;
    tabBaselineRef.current = cloneBgSnapshot(next);
    syncUiFromSnapshot(next);
    showToast('Redid 1 step');
  };

  const handleSelectSubTab = (next: BgSubTab) => {
    if (next === subTab) return;
    const curr = currentSnapRef.current;
    if (curr) {
      tabBaselineRef.current = cloneBgSnapshot(curr);
    }
    if (next === 'crop') {
      setCropRect({ ...FULL_CROP });
      setAspectPreset('free');
    }
    setSubTab(next);
  };

  const handleCancelTab = () => {
    const base = tabBaselineRef.current;
    if (!base) return;
    if (subTab === 'crop') {
      setCropRect({ ...FULL_CROP });
      setAspectPreset('free');
      showToast('Crop discarded');
      return;
    }
    currentSnapRef.current = cloneBgSnapshot(base);
    syncUiFromSnapshot(currentSnapRef.current);
    showToast('Changes discarded');
  };

  const handleApplyTab = () => {
    const snap = currentSnapRef.current;
    if (!snap) return;

    // REAL Crop Slicing: slice RGB pixels + AI mask + probabilities identically!
    if (subTab === 'crop') {
      if (isFullCrop(cropRect)) {
        setSubTab('color');
        showToast('Done');
        return;
      }
      pushUndoStep(snap);
      const sliced = sliceImageBuffers(
        snap.rgba,
        snap.mask,
        snap.aiProbs,
        snap.width,
        snap.height,
        cropRect
      );
      snap.width = sliced.width;
      snap.height = sliced.height;
      snap.rgba = sliced.rgba;
      snap.mask = sliced.mask;
      snap.aiProbs = sliced.aiProbs;
      tabBaselineRef.current = cloneBgSnapshot(snap);
      setCropRect({ ...FULL_CROP });
      setAspectPreset('free');
      setZoomPan(INITIAL_ZOOM_PAN);
      syncUiFromSnapshot(snap);
      setSubTab('color');
      showToast(`Cropped to ${sliced.width} × ${sliced.height} px`);
      return;
    }

    tabBaselineRef.current = cloneBgSnapshot(snap);
    showToast('Applied');
  };

  const handleResetAll = () => {
    const orig = originalSnapRef.current;
    const curr = currentSnapRef.current;
    if (!orig || !curr) return;
    pushUndoStep(curr);
    currentSnapRef.current = cloneBgSnapshot(orig);
    tabBaselineRef.current = cloneBgSnapshot(orig);
    setCropRect({ ...FULL_CROP });
    setAspectPreset('free');
    setZoomPan(INITIAL_ZOOM_PAN);
    syncUiFromSnapshot(currentSnapRef.current);
    showToast('Reset to original');
  };

  const handleSelectAspect = (presetId: CropAspectPresetId) => {
    setAspectPreset(presetId);
    const preset = CROP_ASPECT_PRESETS.find((p) => p.id === presetId);
    setCropRect(computeAspectCrop(dims.w || 1, dims.h || 1, preset?.ratio ?? null));
  };

  // --- Slider gesture tracking for true 1-step Undo ---
  const beginSliderGesture = () => {
    const snap = currentSnapRef.current;
    if (!snap || gestureStartRef.current) return;
    gestureStartRef.current = cloneBgSnapshot(snap);
  };

  const endSliderGesture = () => {
    const start = gestureStartRef.current;
    gestureStartRef.current = null;
    if (!start) return;
    pushUndoStep(start);
  };

  // --- Canvas Pointer Handling (Zoom/Pan + Touch Erase/Restore Brush) ---
  const clientToCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const isBrushActive = subTab === 'brush' && interactionMode !== 'pan' && !isComparing;

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-testid="bg-zoom-pill"]')) return;
    if ((e.target as HTMLElement).closest('[data-testid="crop-overlay"]')) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      pinchStartRef.current = {
        dist: pointerDistance(pts[0], pts[1]),
        zoom: zoomPan.zoom,
      };
      lastBrushPointRef.current = null;
      lastPanPointRef.current = null;
      return;
    }

    if (!isBrushActive && e.pointerType === 'touch') {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        setZoomPan(INITIAL_ZOOM_PAN);
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;
    }

    const snap = currentSnapRef.current;
    if (isBrushActive && snap) {
      const pt = clientToCanvasPoint(e.clientX, e.clientY);
      if (pt) {
        gestureStartRef.current = cloneBgSnapshot(snap);
        if (!snap.bgRemoved && interactionMode === 'erase') {
          snap.bgRemoved = true;
          setBgRemoved(true);
        }
        const scaledRadius = Math.max(6, (brushSize / 400) * Math.max(snap.width, snap.height));
        applyLineBrushToMask(
          snap.mask,
          snap.width,
          snap.height,
          pt.x,
          pt.y,
          pt.x,
          pt.y,
          scaledRadius,
          interactionMode === 'erase' ? 'erase' : 'restore',
          brushSoftness
        );
        lastBrushPointRef.current = pt;
        paintPreview();
      }
    } else {
      lastPanPointRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = pointerDistance(pts[0], pts[1]);
      const nextZoom = computePinchZoom(
        pinchStartRef.current.zoom,
        pinchStartRef.current.dist,
        dist
      );
      setZoomPan((prev) => ({
        zoom: nextZoom,
        pan: nextZoom <= 1 ? { x: 0, y: 0 } : prev.pan,
      }));
      return;
    }

    const snap = currentSnapRef.current;
    if (isBrushActive && lastBrushPointRef.current && snap) {
      const pt = clientToCanvasPoint(e.clientX, e.clientY);
      if (!pt) return;
      const scaledRadius = Math.max(6, (brushSize / 400) * Math.max(snap.width, snap.height));
      applyLineBrushToMask(
        snap.mask,
        snap.width,
        snap.height,
        lastBrushPointRef.current.x,
        lastBrushPointRef.current.y,
        pt.x,
        pt.y,
        scaledRadius,
        interactionMode === 'erase' ? 'erase' : 'restore',
        brushSoftness
      );
      lastBrushPointRef.current = pt;
      paintPreview();
      return;
    }

    if (lastPanPointRef.current && zoomPan.zoom > 1) {
      const dx = e.clientX - lastPanPointRef.current.x;
      const dy = e.clientY - lastPanPointRef.current.y;
      lastPanPointRef.current = { x: e.clientX, y: e.clientY };
      const stage = stageRef.current;
      const canvas = previewCanvasRef.current;
      const stageW = stage?.clientWidth ?? 320;
      const stageH = stage?.clientHeight ?? 320;
      const contentW = canvas ? canvas.clientWidth : stageW;
      const contentH = canvas ? canvas.clientHeight : stageH;
      setZoomPan((prev) => ({
        zoom: prev.zoom,
        pan: clampPan(
          { x: prev.pan.x + dx, y: prev.pan.y + dy },
          prev.zoom,
          stageW,
          stageH,
          contentW,
          contentH
        ),
      }));
    }
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (lastBrushPointRef.current) {
      lastBrushPointRef.current = null;
      if (gestureStartRef.current) {
        pushUndoStep(gestureStartRef.current);
        gestureStartRef.current = null;
      }
    }
    lastPanPointRef.current = null;
  };

  const handleStageWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey && zoomPan.zoom <= 1) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setZoomPan((prev) => {
      const nextZoom = clampZoom(prev.zoom * factor);
      return {
        zoom: nextZoom,
        pan: nextZoom <= 1 ? { x: 0, y: 0 } : prev.pan,
      };
    });
  };

  const handleZoomStep = (dir: 'in' | 'out') => {
    setZoomPan((prev) => {
      const nextZoom = stepZoom(prev.zoom, dir);
      return {
        zoom: nextZoom,
        pan: nextZoom <= 1 ? { x: 0, y: 0 } : prev.pan,
      };
    });
  };

  const handleExport = async () => {
    if (!sourceItem) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsExporting(true);

    try {
      const forceOpaqueWhite = exportFormat === 'jpeg' || exportFormat === 'pdf';
      const canvas = renderCompositedCanvas(forceOpaqueWhite);
      if (!canvas) throw new Error('Image is not ready yet.');

      const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;
      const outName = sanitizeFileName(
        `${sourceItem.name.replace(/\.[^./\\]+$/, '')}-bg-${bgPreset}`,
        'cutout',
        ext
      );

      if (exportFormat === 'pdf') {
        const blob = exportCanvasToA4PdfBlob(canvas, {
          orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
          marginPreset: 'none',
          jpegQuality: 0.93,
        });
        triggerBlobDownload(blob, outName);
        setStatusMessage(`Exported A4 PDF (${formatFileSize(blob.size)})`);
      } else if (exportFormat === 'jpeg') {
        const blob = await canvasToBlob(canvas, 'jpeg', 0.94);
        triggerBlobDownload(blob, outName);
        setStatusMessage(`Exported JPG (${formatFileSize(blob.size)})`);
      } else if (exportFormat === 'webp') {
        const blob = await canvasToBlob(canvas, 'webp', 0.92);
        triggerBlobDownload(blob, outName);
        setStatusMessage(`Exported WEBP (${formatFileSize(blob.size)})`);
      } else {
        const blob = await canvasToBlob(canvas, 'png');
        triggerBlobDownload(blob, outName);
        setStatusMessage(`Exported PNG (${formatFileSize(blob.size)})`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const renderPassportSourceCanvas = useCallback(
    () => renderCompositedCanvas(true),
    [renderCompositedCanvas]
  );

  const activeAspectPreset =
    CROP_ASPECT_PRESETS.find((p) => p.id === aspectPreset) ?? CROP_ASPECT_PRESETS[0];

  if (!sourceItem) {
    return (
      <div className="space-y-5">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-[30px] font-bold tracking-tight text-slate-950 dark:text-white">
            Background Studio{' '}
            <span className="bg-gradient-to-r from-teal-500 via-cyan-500 to-sky-500 bg-clip-text text-transparent">
              & Passport Maker
            </span>
          </h1>
          <p className="max-w-2xl text-sm sm:text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
            Remove complex outdoor backgrounds with AI, refine edges with a brush, crop accurately, and print 35×45 mm passport A4 sheets.
          </p>
        </div>
        <Dropzone
          title="Upload a portrait or photo"
          subtitle="Powered by client-side AI person segmentation — zero server uploads required."
          buttonLabel="Select Photo"
          accept="image/jpeg,image/png,image/webp"
          onFilesSelected={(files) => void handleFilesSelected(files)}
          inputAriaLabel="Upload photo for Background Studio"
        />
      </div>
    );
  }

  return (
    /* Strict 100dvh split layout: ONE slim 44px merged top bar + 52% pinned preview + scrollable bottom controls */
    <div
      data-testid="bg-studio-fullscreen"
      className="fixed inset-0 z-30 flex h-dvh w-full flex-col overflow-hidden"
    >
      {/* Hidden quick-replace input */}
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Replace photo in Background Studio"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) void handleFilesSelected(files);
          e.target.value = '';
        }}
      />

      {/* SINGLE slim compact 44px merged top bar */}
      <header
        data-testid="bg-slim-topbar"
        className="flex h-[44px] w-full shrink-0 items-center justify-between gap-1.5 border-b border-slate-200/80 bg-white/95 px-2 sm:px-4 dark:border-white/[0.12] dark:bg-[#090d1f]/96"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onBackToStudio}
            aria-label="Back to Studio"
            className="inline-flex h-[32px] items-center gap-1 rounded-lg border border-slate-300/90 bg-white px-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Back to Studio</span>
            <span className="sm:hidden">Back</span>
          </button>

          <span className="hidden md:inline font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums pl-1">
            {isComparing ? 'Before · Original' : `${dims.w} × ${dims.h} px`}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!historyMeta.canUndo}
            aria-label="Undo edit"
            title="Undo"
            className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-slate-900 hover:bg-slate-50 disabled:opacity-35 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer"
          >
            <Undo2 className="h-[15px] w-[15px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!historyMeta.canRedo}
            aria-label="Redo edit"
            title="Redo"
            className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-slate-900 hover:bg-slate-50 disabled:opacity-35 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer"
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
            className={`inline-flex h-[32px] select-none items-center gap-1 rounded-lg px-2 text-xs font-semibold cursor-pointer ${
              isComparing
                ? 'bg-gradient-to-r from-teal-500 to-sky-500 text-white'
                : 'border border-slate-300/90 bg-white text-slate-900 hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-white'
            }`}
          >
            <Eye className="h-[15px] w-[15px]" aria-hidden="true" />
            <span className="hidden sm:inline">Compare</span>
          </button>
          <button
            type="button"
            onClick={() => replaceInputRef.current?.click()}
            aria-label="Replace photo"
            title="Replace photo"
            className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-slate-900 hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer"
          >
            <ImagePlus className="h-[15px] w-[15px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleClearImage}
            aria-label="Remove photo"
            title="Remove photo"
            className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-rose-600 hover:bg-rose-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-rose-400 cursor-pointer"
          >
            <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-lg border border-slate-300/90 bg-white text-slate-800 hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-amber-300 cursor-pointer"
          >
            {isDark ? (
              <Sun className="h-[15px] w-[15px]" aria-hidden="true" />
            ) : (
              <Moon className="h-[15px] w-[15px] text-violet-600" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {studioMode === 'passport' ? (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6 bg-white/40 dark:bg-[#060918]/75">
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                data-testid="bg-tab-remover"
                onClick={() => setStudioMode('editor')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300/90 bg-white px-3 text-xs font-bold text-slate-900 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to BG Editor</span>
              </button>
            </div>
            <PassportSheetTab
              sourceName={sourceItem.name}
              renderEditedCanvas={renderPassportSourceCanvas}
              revisionKey={`${historyMeta.rev}-${bgRemoved}-${bgPreset}-${customColor}`}
            />
          </div>
        </div>
      ) : (
        /* Main 52% pinned preview / 48% scrollable bottom controls */
        <div className="flex flex-1 min-h-0 flex-col lg:grid lg:grid-cols-12">
          {/* Pinned 52% preview pane */}
          <div
            data-testid="bg-preview-pane"
            className="flex h-[52%] w-full shrink-0 flex-col border-b border-slate-200/80 bg-white/75 dark:border-white/[0.12] dark:bg-[#070a18]/85 lg:col-span-7 lg:h-full lg:border-b-0 lg:border-r"
          >
            <div
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              onDoubleClick={() => setZoomPan(INITIAL_ZOOM_PAN)}
              onWheel={handleStageWheel}
              className={`checkerboard relative flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden p-2.5 sm:p-4 lg:p-6 select-none ${
                isBrushActive
                  ? 'cursor-crosshair touch-none'
                  : zoomPan.zoom > 1
                    ? 'cursor-grab active:cursor-grabbing touch-none'
                    : 'touch-pan-y'
              }`}
            >
              {/* Mobile dims badge */}
              <span
                data-testid="bg-dims-badge"
                className="pointer-events-none absolute left-2.5 top-2 z-20 rounded-full bg-slate-900/75 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-white tabular-nums md:hidden"
              >
                {isComparing ? 'Original' : `${dims.w} × ${dims.h}`}
              </span>

              {/* Toast feedback */}
              {toastMessage ? (
                <div
                  role="status"
                  data-testid="bg-toast"
                  className="pointer-events-none absolute bottom-2.5 left-2.5 z-30 max-w-[calc(100%-148px)]"
                >
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white shadow-lg">
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{toastMessage}</span>
                  </span>
                </div>
              ) : null}

              {/* AI Processing Spinner Overlay */}
              {isAiRunning ? (
                <div
                  data-testid="ai-loading-overlay"
                  className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2.5 bg-slate-950/60 text-white"
                >
                  <Loader2 className="h-9 w-9 animate-spin text-cyan-300" aria-hidden="true" />
                  <p className="text-sm font-bold tracking-tight">
                    {aiStatus ?? 'Processing with AI…'}
                  </p>
                </div>
              ) : null}

              <div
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
                  data-testid="bg-studio-canvas"
                  className="block max-h-[calc((100dvh-44px)*0.52-24px)] max-w-full h-auto w-auto rounded-xl lg:max-h-[calc(100dvh-100px)]"
                />

                {subTab === 'crop' && !isComparing ? (
                  <CropOverlay
                    crop={cropRect}
                    aspectRatio={activeAspectPreset.ratio}
                    frameWidth={dims.w || 1}
                    frameHeight={dims.h || 1}
                    onDragStart={() => {}}
                    onChange={setCropRect}
                    onDragEnd={() => {}}
                  />
                ) : null}
              </div>

              {/* Floating Zoom Pill */}
              <div
                data-testid="bg-zoom-pill"
                className="absolute right-2.5 bottom-2 z-20 inline-flex items-center gap-0.5 rounded-full border border-slate-300/90 bg-white/95 p-0.5 shadow-md dark:border-white/20 dark:bg-[#0e142d]/95"
              >
                <button
                  type="button"
                  onClick={() => handleZoomStep('out')}
                  disabled={zoomPan.zoom <= MIN_ZOOM}
                  aria-label="Zoom out"
                  className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full text-slate-900 hover:bg-slate-100 disabled:opacity-35 dark:text-white cursor-pointer"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPan(INITIAL_ZOOM_PAN)}
                  aria-label="Reset zoom"
                  className="min-w-[44px] rounded-full px-1 font-mono text-[11px] font-bold text-slate-950 hover:bg-slate-100 tabular-nums dark:text-white cursor-pointer"
                >
                  {formatZoomPercent(zoomPan.zoom)}
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomStep('in')}
                  disabled={zoomPan.zoom >= MAX_ZOOM}
                  aria-label="Zoom in"
                  className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full text-slate-900 hover:bg-slate-100 disabled:opacity-35 dark:text-white cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Independently scrollable bottom controls panel */}
          <div
            data-testid="bg-controls-pane"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-white/60 px-3 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] dark:bg-[#060918]/75 lg:col-span-5 lg:h-full lg:p-4"
          >
            <div className="studio-card space-y-3.5 rounded-2xl p-3.5 sm:p-4 lg:rounded-3xl">
              {/* Sub-tab strip: Auto AI BG | Manual Brush | Crop | BG Color */}
              <nav
                aria-label="Background Studio tools"
                className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-200/75 p-1 dark:bg-white/[0.08]"
              >
                {SUB_TABS.map(({ id, label, icon: Icon }) => {
                  const active = subTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`bg-subtab-${id}`}
                      aria-pressed={active}
                      onClick={() => handleSelectSubTab(id)}
                      className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[9.5px] sm:text-[11px] font-semibold leading-tight transition-colors cursor-pointer text-center ${
                        active
                          ? 'bg-gradient-to-r from-teal-500 to-sky-500 text-white shadow-sm'
                          : 'text-slate-800 hover:bg-white dark:text-slate-100 dark:hover:bg-white/[0.12]'
                      }`}
                    >
                      <Icon className="h-[15px] w-[15px] shrink-0" aria-hidden="true" />
                      <span className="whitespace-nowrap">{label}</span>
                    </button>
                  );
                })}
              </nav>

              {errorMessage ? (
                <p className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-medium text-rose-800 dark:text-rose-200">
                  {errorMessage}
                </p>
              ) : null}

              {statusMessage ? (
                <p
                  role="status"
                  data-testid="bg-status-message"
                  className="rounded-xl bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200"
                >
                  {statusMessage}
                </p>
              ) : null}

              {/* SUB-TAB 1: Auto AI BG */}
              {subTab === 'ai' ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    data-testid="auto-remove-bg-btn"
                    disabled={isAiRunning}
                    onClick={() => void handleRunAiBgRemove()}
                    className="studio-teal-btn flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-white cursor-pointer disabled:opacity-60"
                  >
                    {isAiRunning ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{isAiRunning ? aiStatus ?? 'Running AI…' : 'Remove Background (AI)'}</span>
                  </button>

                  <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">
                    Uses on-device AI person segmentation to separate people from outdoor walls, trees, sky, and busy backgrounds.
                  </p>

                  {/* Edge Threshold & Feather (instant live update from cached AI mask!) */}
                  <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-100/75 p-3 dark:border-white/12 dark:bg-white/[0.05]">
                    <div className="space-y-1 touch-pan-y">
                      <div className="flex justify-between text-xs">
                        <label htmlFor="ai-threshold" className="font-semibold text-slate-900 dark:text-white">
                          Edge sharpness
                        </label>
                        <span className="font-mono font-bold text-teal-700 dark:text-cyan-300 tabular-nums">
                          {Math.round(aiThreshold * 100)}%
                        </span>
                      </div>
                      <input
                        id="ai-threshold"
                        type="range"
                        min={0.15}
                        max={0.85}
                        step={0.02}
                        value={aiThreshold}
                        onPointerDown={beginSliderGesture}
                        onTouchStart={beginSliderGesture}
                        onPointerUp={endSliderGesture}
                        onTouchEnd={endSliderGesture}
                        onChange={(e) => handleAiParamChange(Number(e.target.value), aiFeather)}
                        className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700"
                      />
                    </div>

                    <div className="space-y-1 touch-pan-y">
                      <div className="flex justify-between text-xs">
                        <label htmlFor="ai-feather" className="font-semibold text-slate-900 dark:text-white">
                          Edge softness
                        </label>
                        <span className="font-mono font-bold text-teal-700 dark:text-cyan-300 tabular-nums">
                          {aiFeather}
                        </span>
                      </div>
                      <input
                        id="ai-feather"
                        type="range"
                        min={0}
                        max={5}
                        step={1}
                        value={aiFeather}
                        onPointerDown={beginSliderGesture}
                        onTouchStart={beginSliderGesture}
                        onPointerUp={endSliderGesture}
                        onTouchEnd={endSliderGesture}
                        onChange={(e) => handleAiParamChange(aiThreshold, Number(e.target.value))}
                        className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700"
                      />
                    </div>
                  </div>

                  {/* Non-destructive Smooth & Halo-Free Edge Post-Processing (shown after BG removal) */}
                  {bgRemoved ? (
                    <div
                      data-testid="bg-edge-polish-card"
                      className="space-y-2.5 rounded-2xl border border-teal-400/40 bg-teal-50/70 p-3 dark:border-cyan-400/25 dark:bg-cyan-500/[0.07]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800 dark:text-cyan-200">
                          Smooth Edges (No Halo)
                        </span>
                        {(edgeFeatherPx !== 0 || edgeTrimPx !== 0) ? (
                          <button
                            type="button"
                            onClick={() => {
                              const snap = currentSnapRef.current;
                              if (!snap) return;
                              pushUndoStep(snap);
                              snap.edgeFeatherPx = 0;
                              snap.edgeTrimPx = 0;
                              syncUiFromSnapshot(snap);
                            }}
                            className="text-[10.5px] font-semibold text-teal-700 hover:underline dark:text-cyan-300 cursor-pointer"
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>

                      <div className="space-y-1 touch-pan-y">
                        <div className="flex justify-between text-xs">
                          <label htmlFor="edge-feather-px" className="font-semibold text-slate-900 dark:text-white">
                            Edge Softness (Feather)
                          </label>
                          <span
                            data-testid="edge-feather-value"
                            className="font-mono font-bold text-teal-700 dark:text-cyan-300 tabular-nums"
                          >
                            {edgeFeatherPx}px
                          </span>
                        </div>
                        <input
                          id="edge-feather-px"
                          type="range"
                          min={0}
                          max={8}
                          step={1}
                          value={edgeFeatherPx}
                          onPointerDown={beginSliderGesture}
                          onTouchStart={beginSliderGesture}
                          onPointerUp={endSliderGesture}
                          onTouchEnd={endSliderGesture}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setEdgeFeatherPx(val);
                            const snap = currentSnapRef.current;
                            if (snap) {
                              snap.edgeFeatherPx = val;
                              setHistoryMeta((m) => ({ ...m, rev: m.rev + 1 }));
                            }
                          }}
                          className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700"
                        />
                      </div>

                      <div className="space-y-1 touch-pan-y">
                        <div className="flex justify-between text-xs">
                          <label htmlFor="edge-trim-px" className="font-semibold text-slate-900 dark:text-white">
                            Edge Trim (Shrink / Expand)
                          </label>
                          <span
                            data-testid="edge-trim-value"
                            className="font-mono font-bold text-teal-700 dark:text-cyan-300 tabular-nums"
                          >
                            {edgeTrimPx > 0 ? `+${edgeTrimPx}px` : `${edgeTrimPx}px`}
                          </span>
                        </div>
                        <input
                          id="edge-trim-px"
                          type="range"
                          min={-5}
                          max={5}
                          step={1}
                          value={edgeTrimPx}
                          onPointerDown={beginSliderGesture}
                          onTouchStart={beginSliderGesture}
                          onPointerUp={endSliderGesture}
                          onTouchEnd={endSliderGesture}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setEdgeTrimPx(val);
                            const snap = currentSnapRef.current;
                            if (snap) {
                              snap.edgeTrimPx = val;
                              setHistoryMeta((m) => ({ ...m, rev: m.rev + 1 }));
                            }
                          }}
                          className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700"
                        />
                      </div>
                    </div>
                  ) : null}

                  {/* Quick fallback for solid studio walls / non-human objects */}
                  <button
                    type="button"
                    data-testid="smart-color-fallback-btn"
                    onClick={handleRunColorFillRemove}
                    className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300/90 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.07] dark:text-slate-100 cursor-pointer"
                  >
                    <span>Solid Backdrop Fallback (Color Fill)</span>
                  </button>
                </div>
              ) : null}

              {/* SUB-TAB 2: Manual Brush */}
              {subTab === 'brush' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'pan' as const, label: 'Pan / Zoom', icon: Hand },
                      { id: 'erase' as const, label: 'Erase', icon: Eraser },
                      { id: 'restore' as const, label: 'Restore', icon: Paintbrush },
                    ].map(({ id, label, icon: Icon }) => {
                      const active = interactionMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          data-testid={`bg-mode-${id}`}
                          aria-pressed={active}
                          onClick={() => setInteractionMode(id)}
                          className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                            active
                              ? 'border-teal-500 bg-teal-500 text-white'
                              : 'border-slate-200/90 bg-white/80 text-slate-800 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-100'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5 touch-pan-y rounded-2xl border border-slate-200/80 bg-slate-100/75 p-3 dark:border-white/12 dark:bg-white/[0.05]">
                    <div className="flex justify-between text-xs">
                      <label htmlFor="bg-brush-size" className="font-semibold text-slate-900 dark:text-white">
                        Brush size
                      </label>
                      <span className="font-mono font-bold text-teal-700 dark:text-cyan-300 tabular-nums">
                        {brushSize}
                      </span>
                    </div>
                    <input
                      id="bg-brush-size"
                      type="range"
                      min={8}
                      max={80}
                      step={2}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700"
                    />
                  </div>

                  {/* Brush Softness (Hard <-> Soft) toggle */}
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-100/75 px-3 py-2 dark:border-white/12 dark:bg-white/[0.05]">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Brush Softness
                    </span>
                    <div
                      role="group"
                      aria-label="Brush softness"
                      className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 dark:border-white/15 dark:bg-white/[0.06]"
                    >
                      {([
                        { id: 'hard' as const, label: 'Hard' },
                        { id: 'soft' as const, label: 'Soft' },
                      ]).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`brush-softness-${opt.id}`}
                          aria-pressed={brushSoftness === opt.id}
                          onClick={() => setBrushSoftness(opt.id)}
                          className={`h-7 rounded-lg px-3 text-xs font-bold transition-all cursor-pointer ${
                            brushSoftness === opt.id
                              ? 'bg-teal-500 text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
                    Each brush stroke saves as 1 undo step. Use zoom buttons or 2 fingers to clean fine hair edges.
                  </p>
                </div>
              ) : null}

              {/* SUB-TAB 3: Crop */}
              {subTab === 'crop' ? (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Drag corners on the photo, then tap Apply Crop.
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {CROP_ASPECT_PRESETS.map((preset) => {
                      const active = aspectPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectAspect(preset.id)}
                          aria-pressed={active}
                          className={`flex min-h-[40px] flex-col items-center justify-center rounded-xl border px-2 py-1 text-xs font-bold cursor-pointer ${
                            active
                              ? 'border-teal-500 bg-teal-500/15 text-teal-900 dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100'
                              : 'border-slate-200/90 bg-white/80 text-slate-800 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                          }`}
                        >
                          <span>{preset.label}</span>
                          {preset.hint ? (
                            <span className="text-[9.5px] font-normal opacity-75">{preset.hint}</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    Output size: {Math.max(1, Math.round(dims.w * cropRect.width))} ×{' '}
                    {Math.max(1, Math.round(dims.h * cropRect.height))} px
                  </p>
                </div>
              ) : null}

              {/* SUB-TAB 4: Background Color & Export */}
              {subTab === 'color' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-1.5">
                    {BACKGROUND_PRESETS.map((preset) => {
                      const active = bgPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          data-testid={`bg-swatch-${preset.id}`}
                          aria-pressed={active}
                          onClick={() => handleSelectBgPreset(preset.id)}
                          className={`flex min-h-[42px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs font-semibold cursor-pointer ${
                            active
                              ? 'border-teal-500 bg-teal-500/12 text-slate-950 ring-1 ring-teal-500 dark:border-cyan-400 dark:bg-cyan-500/15 dark:text-white'
                              : 'border-slate-200/90 bg-white/80 text-slate-800 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-5 w-5 shrink-0 rounded-md border border-slate-300/90 dark:border-white/25 ${
                              preset.color === null ? 'checkerboard' : ''
                            }`}
                            style={preset.color ? { backgroundColor: preset.color } : undefined}
                          />
                          <span className="truncate">{preset.label}</span>
                        </button>
                      );
                    })}

                    <label
                      className={`flex min-h-[42px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                        bgPreset === 'custom'
                          ? 'border-teal-500 bg-teal-500/12 text-slate-950 ring-1 ring-teal-500 dark:border-cyan-400 dark:bg-cyan-500/15 dark:text-white'
                          : 'border-slate-200/90 bg-white/80 text-slate-800 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                      }`}
                    >
                      <input
                        type="color"
                        aria-label="Custom background color"
                        value={customColor}
                        onChange={(e) => handleSelectBgPreset('custom', e.target.value)}
                        className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span>Custom</span>
                    </label>
                  </div>

                  {/* 3D Studio Look: soft radial studio lighting + realistic subject drop shadow */}
                  <div
                    data-testid="bg-3d-studio-card"
                    className="space-y-2 rounded-2xl border border-teal-300/70 bg-teal-50/60 px-3 py-2.5 dark:border-cyan-400/25 dark:bg-cyan-500/[0.08]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11.5px] font-bold text-slate-900 dark:text-white">
                          3D Studio Look
                        </div>
                        <div className="text-[10px] text-slate-600 dark:text-slate-300">
                          Soft backdrop light & realistic drop shadow
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={studio3DEnabled}
                        data-testid="bg-3d-toggle"
                        onClick={() => {
                          const snap = currentSnapRef.current;
                          if (!snap) return;
                          pushUndoStep(snap);
                          snap.studio3DEnabled = !snap.studio3DEnabled;
                          syncUiFromSnapshot(snap);
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          studio3DEnabled
                            ? 'bg-gradient-to-r from-teal-500 to-sky-500'
                            : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      >
                        <span
                          className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform ${
                            studio3DEnabled ? 'translate-x-5.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {studio3DEnabled ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          <span>Depth & Lighting</span>
                          <span className="font-mono text-teal-700 dark:text-cyan-300">
                            {studio3DStrength}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={studio3DStrength}
                          onPointerDown={() => {
                            if (currentSnapRef.current) {
                              gestureStartRef.current = cloneBgSnapshot(currentSnapRef.current);
                            }
                          }}
                          onPointerUp={() => {
                            if (gestureStartRef.current) {
                              pushUndoStep(gestureStartRef.current);
                              gestureStartRef.current = null;
                            }
                          }}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setStudio3DStrength(val);
                            const snap = currentSnapRef.current;
                            if (snap) {
                              snap.studio3DStrength = val;
                              paintPreview();
                            }
                          }}
                          className="studio-slider w-full cursor-pointer touch-pan-y bg-slate-200 dark:bg-slate-700"
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 pt-1">
                    {(['png', 'jpeg', 'webp', 'pdf'] as const).map((fmt) => {
                      const active = exportFormat === fmt;
                      const label =
                        fmt === 'jpeg' ? 'JPG' : fmt === 'pdf' ? 'A4 PDF' : fmt.toUpperCase();
                      return (
                        <button
                          key={fmt}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setExportFormat(fmt)}
                          className={`min-h-[38px] rounded-xl border text-xs font-bold cursor-pointer ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950'
                              : 'border-slate-200/90 bg-white/80 text-slate-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => void handleExport()}
                    data-testid="bg-export-btn"
                    className="studio-teal-btn flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-white cursor-pointer disabled:opacity-60"
                  >
                    <Download className="h-[18px] w-[18px]" aria-hidden="true" />
                    <span>
                      {isExporting
                        ? 'Exporting…'
                        : `Download ${exportFormat === 'jpeg' ? 'JPG' : exportFormat === 'pdf' ? 'A4 PDF' : exportFormat.toUpperCase()}`}
                    </span>
                  </button>
                </div>
              ) : null}

              {/* Action Bar: Reset All | Cancel (✕) | Apply (✓) */}
              <div
                data-testid="bg-action-bar"
                className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-3 dark:border-white/[0.12]"
              >
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-slate-300/90 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-white/20 dark:bg-white/[0.08] dark:text-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCancelTab}
                    aria-label="Cancel changes"
                    className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-slate-300/90 bg-white px-3 text-xs font-semibold text-slate-900 hover:bg-rose-50 hover:text-rose-700 dark:border-white/20 dark:bg-white/[0.08] dark:text-white cursor-pointer whitespace-nowrap"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                  <button
                    type="button"
                    data-testid="bg-apply-btn"
                    onClick={handleApplyTab}
                    aria-label="Apply changes"
                    className="studio-teal-btn inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl px-3.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{subTab === 'crop' && !isFullCrop(cropRect) ? 'Apply Crop' : 'Apply'}</span>
                  </button>
                </div>
              </div>

              {/* Quick Jump to Passport Size Photo A4 Sheet Maker */}
              <button
                type="button"
                data-testid="bg-tab-passport"
                onClick={() => setStudioMode('passport')}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-teal-500/40 bg-teal-500/10 px-3 text-xs font-bold text-teal-900 hover:bg-teal-500/18 dark:border-cyan-400/35 dark:bg-cyan-500/15 dark:text-cyan-100 cursor-pointer"
              >
                <Grid3X3 className="h-4 w-4" aria-hidden="true" />
                <span>Open Passport A4 Sheet Maker (35×45 mm)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
