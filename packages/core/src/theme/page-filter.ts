/**
 * The whole page-image filter (PLAN.md §10.1 page image: brightness, contrast, gamma; plus
 * sharpening for soft scans, docs/decisions.md "T2.2.5"). It is one SVG filter chain the GPU
 * applies while a page bitmap is drawn, in this order:
 *
 *   sharpen (feConvolveMatrix) → brightness/contrast (feColorMatrix) → gamma
 *   (feComponentTransfer) → theme recolor (feColorMatrix, page-recolor.ts)
 *
 * Adjusting before recoloring means the sliders act on the page as printed (dark text, light
 * paper), whatever the theme. No CPU pixel work, and cached bitmaps stay filter-independent.
 */

export interface PageImageAdjust {
  /** Multiplier, 1 = unchanged. */
  brightness: number;
  /** Around mid-grey, 1 = unchanged. */
  contrast: number;
  /** Exponent on each channel: above 1 darkens mid-tones (thin text looks bolder). */
  gamma: number;
  /** Unsharp amount, 0 = off, 1 = strong. */
  sharpen: number;
}

export const DEFAULT_PAGE_IMAGE: PageImageAdjust = {
  brightness: 1,
  contrast: 1,
  gamma: 1,
  sharpen: 0,
};

export interface PageFilterSpec {
  /** 3×3 convolution kernel, row-major, or null. */
  sharpen: number[] | null;
  /** 4×5 color matrix for brightness/contrast, or null. */
  adjust: number[] | null;
  /** Gamma exponent, or null. */
  gamma: number | null;
  /** 4×5 theme recolor matrix, or null. */
  recolor: number[] | null;
  /** Describes the whole chain: what cached filtered drawings key on. */
  key: string;
}

const clamp = (v: number, lo: number, hi: number, fallback: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

/** A 3×3 sharpening kernel (identity plus `amount` × Laplacian); sums to 1. */
export function sharpenKernel(amount: number): number[] {
  const a = clamp(amount, 0, 1, 0);
  return [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0].map((v) => (v === 0 ? 0 : v));
}

/** The filter chain for a recolor matrix and the page-image settings; null draws unfiltered. */
export function pageFilterSpec(
  recolor: readonly number[] | null,
  adjust: PageImageAdjust,
): PageFilterSpec | null {
  // Same ranges as the settings validation (settings/resolve.ts).
  const b = clamp(adjust.brightness, 0.5, 1.5, 1);
  const c = clamp(adjust.contrast, 0.5, 2, 1);
  const g = clamp(adjust.gamma, 0.5, 2.5, 1);
  const s = clamp(adjust.sharpen, 0, 1, 0);
  const sharpen = s > 0.005 ? sharpenKernel(s) : null;
  let matrix: number[] | null = null;
  if (!near(b, 1) || !near(c, 1)) {
    // v' = b · (c · (v − ½) + ½)
    const k = b * c;
    const o = b * (0.5 - 0.5 * c);
    matrix = [k, 0, 0, 0, o, 0, k, 0, 0, o, 0, 0, k, 0, o, 0, 0, 0, 1, 0];
  }
  const gamma = near(g, 1) ? null : g;
  const rec = recolor ? [...recolor] : null;
  if (!sharpen && !matrix && gamma === null && !rec) return null;
  const key = [
    sharpen ? `s${s.toFixed(3)}` : '',
    matrix ? `b${b.toFixed(3)}c${c.toFixed(3)}` : '',
    gamma !== null ? `g${g.toFixed(3)}` : '',
    rec ? `r${rec.map((v) => v.toFixed(5)).join(',')}` : '',
  ].join('|');
  return { sharpen, adjust: matrix, gamma, recolor: rec, key };
}

function applyMatrix(m: readonly number[], v: readonly number[]): number[] {
  return [0, 1, 2].map((row) => {
    const o = row * 5;
    const out =
      (m[o] ?? 0) * (v[0] ?? 0) +
      (m[o + 1] ?? 0) * (v[1] ?? 0) +
      (m[o + 2] ?? 0) * (v[2] ?? 0) +
      (m[o + 3] ?? 0) +
      (m[o + 4] ?? 0);
    return Math.min(1, Math.max(0, out));
  });
}

/**
 * One RGB color (0–255) through the chain as the SVG filter computes it (sRGB values), except
 * sharpening, which needs neighbors. For tests and swatches.
 */
export function applyPageFilter(
  spec: PageFilterSpec | null,
  rgb: readonly [number, number, number],
): number[] {
  let v: number[] = rgb.map((x) => x / 255);
  if (spec?.adjust) v = applyMatrix(spec.adjust, v);
  const g = spec?.gamma;
  if (g != null) v = v.map((x) => Math.pow(x, g));
  if (spec?.recolor) v = applyMatrix(spec.recolor, v);
  return v.map((x) => Math.round(x * 255));
}
