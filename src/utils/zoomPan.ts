export interface PanOffset {
  x: number;
  y: number;
}

export interface ZoomPanState {
  zoom: number;
  pan: PanOffset;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const ZOOM_STEP = 0.5;

export const INITIAL_ZOOM_PAN: ZoomPanState = {
  zoom: 1,
  pan: { x: 0, y: 0 },
};

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 100) / 100));
}

export function stepZoom(currentZoom: number, direction: 'in' | 'out'): number {
  const delta = direction === 'in' ? ZOOM_STEP : -ZOOM_STEP;
  return clampZoom(currentZoom + delta);
}

export function computePinchZoom(
  startZoom: number,
  startDistance: number,
  currentDistance: number
): number {
  if (!Number.isFinite(startDistance) || startDistance <= 0) {
    return clampZoom(startZoom);
  }
  if (!Number.isFinite(currentDistance) || currentDistance <= 0) {
    return clampZoom(startZoom);
  }
  return clampZoom(startZoom * (currentDistance / startDistance));
}

/**
 * Clamps pan offsets so the zoomed photo always stays reachable within the stage.
 */
export function clampPan(
  pan: PanOffset,
  zoom: number,
  stageWidth: number,
  stageHeight: number,
  contentWidth: number,
  contentHeight: number
): PanOffset {
  const z = clampZoom(zoom);
  if (z <= 1) {
    return { x: 0, y: 0 };
  }

  const scaledW = Math.max(contentWidth * z, 0);
  const scaledH = Math.max(contentHeight * z, 0);

  // Allow panning slightly beyond edges to inspect corners comfortably
  const maxX = Math.max(0, (scaledW - Math.max(stageWidth, 0)) / 2 + 24);
  const maxY = Math.max(0, (scaledH - Math.max(stageHeight, 0)) / 2 + 24);

  return {
    x: Math.min(maxX, Math.max(-maxX, pan.x)),
    y: Math.min(maxY, Math.max(-maxY, pan.y)),
  };
}

export function formatZoomPercent(zoom: number): string {
  return `${Math.round(clampZoom(zoom) * 100)}%`;
}

export function pointerDistance(
  a: { x: number; y: number },
  b: { x: number; y: number }
): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
