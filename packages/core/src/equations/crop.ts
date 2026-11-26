/**
 * Equation crops (PLAN.md §3.5 "rendered crops", T1.3.1): the render request that shows an
 * equation's box at a readable scale. Crops are clipped renders of the whole page, so they share
 * the render cache with pages (and are theme-independent: the theme is applied when drawn).
 */
import type { EquationEntry } from '../model/records.ts';
import { MAX_DPR, type RenderClip } from '../render/render-plan.ts';

/** CSS px per point in equation windows (≈ 112% zoom: comfortably readable). */
export const CROP_CSS_SCALE = 1.5;
/**
 * Device-pixel cap for an enlarged crop (the tablet's equation sheet). Crops are small, so they
 * may render sharper than pages (MAX_DPR); this still bounds a wide equation's bitmap.
 */
export const MAX_ZOOMED_CROP_DPR = 4;
/** Room around the equation's box, points. */
const PAD = 4;

export interface CropRequest {
  page: number;
  /** Device width the whole page is rendered at. */
  width: number;
  /** The equation's part of that render, device px. */
  clip: RenderClip;
  /** Device px per point. */
  scale: number;
}

/** The render that shows `entry`, for a page `pageWidth` × `pageHeight` points. */
export function cropRequest(
  entry: EquationEntry,
  pageWidth: number,
  pageHeight: number,
  dpr: number,
  maxDpr: number = MAX_DPR,
): CropRequest {
  const scale = CROP_CSS_SCALE * Math.min(maxDpr, Math.max(1, dpr || 1));
  const [x0, y0, x1, y1] = entry.bbox;
  const left = Math.max(0, Math.floor((x0 - PAD) * scale));
  const top = Math.max(0, Math.floor((y0 - PAD) * scale));
  const right = Math.min(Math.round(pageWidth * scale), Math.ceil((x1 + PAD) * scale));
  const bottom = Math.min(Math.round(pageHeight * scale), Math.ceil((y1 + PAD) * scale));
  return {
    page: entry.page,
    width: Math.round(pageWidth * scale),
    clip: { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) },
    scale,
  };
}
