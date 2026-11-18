/**
 * Zoom math (T1.1.5b). Zoom is CSS px per PDF point; "100%" is the page at its printed size on a
 * 96-dpi CSS pixel grid (72 pt = 96 px).
 */

/** CSS px per point at 100%. */
export const ZOOM_100 = 96 / 72;
export const MIN_ZOOM = 0.25 * ZOOM_100;
export const MAX_ZOOM = 8 * ZOOM_100;

/** Zoom-in/out steps, in percent (the familiar set from desktop readers). */
export const ZOOM_STEPS_PERCENT = [
  25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500, 600, 800,
] as const;

export type ZoomMode =
  { kind: 'fit-width' } | { kind: 'fit-page' } | { kind: 'custom'; zoom: number };

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return ZOOM_100;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function zoomPercent(zoom: number): number {
  return Math.round((zoom / ZOOM_100) * 100);
}

/** The next preset step above (dir 1) or below (dir −1) the current zoom. */
export function stepZoom(zoom: number, dir: 1 | -1): number {
  const pct = (zoom / ZOOM_100) * 100;
  // A small tolerance, so being *at* a step moves to the next one rather than to itself.
  const eps = 0.5;
  const next =
    dir === 1
      ? ZOOM_STEPS_PERCENT.find((s) => s > pct + eps)
      : [...ZOOM_STEPS_PERCENT].reverse().find((s) => s < pct - eps);
  return clampZoom(((next ?? (dir === 1 ? 800 : 25)) / 100) * ZOOM_100);
}

/**
 * Zoom factor for one wheel event with Ctrl (or a trackpad pinch, which Chrome reports as
 * Ctrl+wheel). Exponential, so zooming in then out by the same amount returns exactly.
 * `deltaMode` 1 = lines, 2 = pages (rare; mice on some systems).
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  // ~10% per mouse-wheel notch (100 px), smooth for trackpads (small deltas).
  return Math.exp(-px * 0.001);
}

/**
 * Horizontal scroll that keeps the content under viewport x `anchorX` still when the content
 * width changes from `prevWidth` to `nextWidth` (both include padding).
 */
export function scrollLeftForZoom(
  prevScrollLeft: number,
  prevWidth: number,
  nextWidth: number,
  anchorX: number,
  viewportWidth: number,
): number {
  if (nextWidth <= viewportWidth) return 0;
  const ratio = prevWidth > 0 ? nextWidth / prevWidth : 1;
  const left = (prevScrollLeft + anchorX) * ratio - anchorX;
  return Math.min(nextWidth - viewportWidth, Math.max(0, left));
}

export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The part of a page (in its own CSS px, origin at the page's top-left) that's on screen,
 * grown by `margin` and clamped to the page; null if none of it is visible. Used for the
 * high-zoom detail render, which covers only what can be seen.
 */
export function visiblePageRect(
  page: ViewRect,
  viewport: ViewRect,
  margin: number,
): ViewRect | null {
  const x0 = Math.max(page.x, viewport.x - margin);
  const y0 = Math.max(page.y, viewport.y - margin);
  const x1 = Math.min(page.x + page.width, viewport.x + viewport.width + margin);
  const y1 = Math.min(page.y + page.height, viewport.y + viewport.height + margin);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0 - page.x, y: y0 - page.y, width: x1 - x0, height: y1 - y0 };
}
