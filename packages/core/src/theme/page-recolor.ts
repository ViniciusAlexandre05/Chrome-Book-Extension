import { parseHex } from './color.ts';
import type { Theme } from './presets.ts';

/**
 * Page recoloring (PLAN.md §10.1) as an SVG `feColorMatrix` (4×5, row-major).
 *
 * Each pixel's luma `Y` (Rec. 709 weights on sRGB values) is mapped linearly from the theme's
 * text color (Y = 0) to its page color (Y = 1): `out = fg + (bg − fg) · Y`. Black text becomes
 * the text color, white paper the page color, anti-aliasing stays smooth. Being linear, it is one
 * matrix the GPU applies while drawing a page bitmap: no per-pixel work on the CPU, and cached
 * page bitmaps stay theme-independent, so switching themes needs no re-render.
 *
 * Same mapping as PDF.js 6's `pageColors` (a luminance filter over the whole canvas), minus its
 * 6-level posterization, and usable with PDF.js's off-main-thread renderer, which `pageColors`
 * disables (docs/decisions.md, T1.1.2).
 */
export function pageRecolorMatrix(foreground: string, background: string): number[] {
  const fg = parseHex(foreground).map((c) => c / 255);
  const bg = parseHex(background).map((c) => c / 255);
  const [wr, wg, wb] = [0.2126, 0.7152, 0.0722];
  const rows = [0, 1, 2].map((c) => {
    const span = (bg[c] ?? 1) - (fg[c] ?? 0);
    return [span * wr, span * wg, span * wb, 0, fg[c] ?? 0];
  });
  return [...rows.flat(), 0, 0, 0, 1, 0];
}

/** The matrix for a theme, or null when pages keep their own colors. */
export function themePageRecolor(theme: Theme, originalColors: boolean): number[] | null {
  return originalColors ? null : pageRecolorMatrix(theme.page.foreground, theme.page.background);
}

/** Applies a 4×5 color matrix to one RGB color (0–255), as the SVG filter would. For tests. */
export function applyColorMatrix(
  m: readonly number[],
  rgb: readonly [number, number, number],
): number[] {
  const [r, g, b] = rgb.map((v) => v / 255) as [number, number, number];
  return [0, 1, 2].map((row) => {
    const o = row * 5;
    const v =
      (m[o] ?? 0) * r +
      (m[o + 1] ?? 0) * g +
      (m[o + 2] ?? 0) * b +
      (m[o + 3] ?? 0) +
      (m[o + 4] ?? 0);
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
  });
}
