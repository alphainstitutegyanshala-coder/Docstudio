import { DEFAULT_ADJUSTMENTS, type PhotoAdjustments } from './photoGrading';

export type EditorSubTab = 'adjust' | 'crop' | 'text' | 'draw';
export type QuarterRotation = 0 | 90 | 180 | 270;
export type CropAspectPresetId =
  | 'free'
  | '1:1'
  | '4:5'
  | '16:9'
  | 'a4'
  | 'passport';

export interface CropRect {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0.1..1
  height: number; // 0.1..1
}

export interface TransformState {
  rotation: QuarterRotation;
  straighten: number; // -45 to +45 deg
  flipX: boolean;
  flipY: boolean;
  crop: CropRect;
  aspectPreset: CropAspectPresetId;
}

export type OverlayFontId = 'sans' | 'serif' | 'mono' | 'display';

export interface TextOverlay {
  id: string;
  text: string;
  x: number; // 0..1 center X
  y: number; // 0..1 center Y
  fontFamily: OverlayFontId;
  size: number; // relative percentage of image width (2..22)
  color: string;
  opacity: number; // 0.1..1
  bold: boolean;
}

export type DrawToolType = 'pen' | 'highlighter' | 'blur' | 'pixelate';

export interface NormalizedPoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface DrawStroke {
  id: string;
  tool: DrawToolType;
  color: string;
  size: number; // relative fraction of min image dimension (0.008..0.14)
  opacity: number;
  points: NormalizedPoint[];
}

export interface PhotoEditorState {
  adjustments: PhotoAdjustments;
  transform: TransformState;
  textOverlays: TextOverlay[];
  strokes: DrawStroke[];
}

export interface CropAspectPreset {
  id: CropAspectPresetId;
  label: string;
  hint?: string;
  ratio: number | null; // width / height
}

export const CROP_ASPECT_PRESETS: readonly CropAspectPreset[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: 'a4', label: 'A4', hint: '210×297', ratio: 210 / 297 },
  { id: 'passport', label: 'Passport', hint: '35×45mm', ratio: 35 / 45 },
];

export const OVERLAY_FONTS: readonly { id: OverlayFontId; label: string; css: string }[] = [
  { id: 'sans', label: 'Sans', css: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif' },
  { id: 'serif', label: 'Serif', css: 'Georgia, "Times New Roman", serif' },
  { id: 'mono', label: 'Mono', css: '"JetBrains Mono", ui-monospace, monospace' },
  { id: 'display', label: 'Bold', css: '"Plus Jakarta Sans", "Arial Black", sans-serif' },
];

export const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };

export const DEFAULT_TRANSFORM: TransformState = {
  rotation: 0,
  straighten: 0,
  flipX: false,
  flipY: false,
  crop: { ...FULL_CROP },
  aspectPreset: 'free',
};

export function createInitialEditorState(): PhotoEditorState {
  return {
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    transform: { ...DEFAULT_TRANSFORM, crop: { ...FULL_CROP } },
    textOverlays: [],
    strokes: [],
  };
}

export function cloneEditorState(state: PhotoEditorState): PhotoEditorState {
  return {
    adjustments: { ...state.adjustments },
    transform: { ...state.transform, crop: { ...state.transform.crop } },
    textOverlays: state.textOverlays.map((o) => ({ ...o })),
    strokes: state.strokes.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p })),
    })),
  };
}

// Undo / Redo History Engine
export interface HistoryStack<T> {
  past: T[];
  present: T;
  future: T[];
}

export function createHistory<T>(initial: T): HistoryStack<T> {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function pushHistory<T>(
  history: HistoryStack<T>,
  nextPresent: T,
  maxSteps = 30
): HistoryStack<T> {
  const past = [...history.past, history.present];
  const trimmed = past.length > maxSteps ? past.slice(past.length - maxSteps) : past;
  return {
    past: trimmed,
    present: nextPresent,
    future: [],
  };
}

export function undoHistory<T>(history: HistoryStack<T>): HistoryStack<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoHistory<T>(history: HistoryStack<T>): HistoryStack<T> {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}

export function rotateQuarter(
  current: QuarterRotation,
  direction: 'left' | 'right'
): QuarterRotation {
  const next = direction === 'right' ? (current + 90) % 360 : (current + 270) % 360;
  return next as QuarterRotation;
}

export function getRotatedDimensions(
  width: number,
  height: number,
  rotation: QuarterRotation
): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

/**
 * Returns the minimum scale factor needed so a rotated rectangle completely covers
 * its axis-aligned bounding frame with zero blank corner gaps.
 */
export function getStraightenCoverScale(
  width: number,
  height: number,
  angleDeg: number
): number {
  const rad = (Math.abs(angleDeg) * Math.PI) / 180;
  if (rad === 0 || width <= 0 || height <= 0) return 1;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const scaleX = (width * c + height * s) / width;
  const scaleY = (width * s + height * c) / height;
  return Math.max(scaleX, scaleY);
}

/**
 * Clamps a normalized crop rectangle inside [0..1] with minimum 10% width/height.
 */
export function clampCropRect(rect: CropRect): CropRect {
  const minSize = 0.08;
  const width = Math.min(1, Math.max(minSize, rect.width));
  const height = Math.min(1, Math.max(minSize, rect.height));
  const x = Math.min(1 - width, Math.max(0, rect.x));
  const y = Math.min(1 - height, Math.max(0, rect.y));
  return { x, y, width, height };
}

/**
 * Computes the largest centered normalized crop rectangle matching `targetRatio`
 * (width / height) inside an image of size `frameWidth × frameHeight`.
 */
export function computeAspectCrop(
  frameWidth: number,
  frameHeight: number,
  targetRatio: number | null
): CropRect {
  if (!targetRatio || frameWidth <= 0 || frameHeight <= 0) {
    return { ...FULL_CROP };
  }
  const frameRatio = frameWidth / frameHeight;
  if (targetRatio > frameRatio) {
    // Wider than frame: full width, centered height
    const height = Math.min(1, frameRatio / targetRatio);
    return {
      x: 0,
      y: (1 - height) / 2,
      width: 1,
      height,
    };
  }
  // Taller than frame: full height, centered width
  const width = Math.min(1, targetRatio / frameRatio);
  return {
    x: (1 - width) / 2,
    y: 0,
    width,
    height: 1,
  };
}

export function isFullCrop(crop: CropRect): boolean {
  return (
    Math.abs(crop.x) < 0.001 &&
    Math.abs(crop.y) < 0.001 &&
    Math.abs(crop.width - 1) < 0.001 &&
    Math.abs(crop.height - 1) < 0.001
  );
}

export function getOverlayFontCss(fontId: OverlayFontId): string {
  return OVERLAY_FONTS.find((f) => f.id === fontId)?.css ?? OVERLAY_FONTS[0].css;
}

export function clampNormalized(v: number): number {
  if (!Number.isFinite(v)) return 0.5;
  return Math.min(1, Math.max(0, v));
}

export function remapPointThroughCrop(
  pt: NormalizedPoint,
  crop: CropRect
): NormalizedPoint {
  const w = Math.max(0.01, crop.width);
  const h = Math.max(0.01, crop.height);
  return {
    x: clampNormalized((pt.x - crop.x) / w),
    y: clampNormalized((pt.y - crop.y) / h),
  };
}

export function generateEditorId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}
