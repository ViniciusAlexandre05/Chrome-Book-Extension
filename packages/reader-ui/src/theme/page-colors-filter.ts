/**
 * The page-recolor SVG filter (core `pageRecolorMatrix`), kept as one hidden element in the
 * document. Page bitmaps are drawn with `ctx.filter = pageColorsFilter(...)`: the GPU applies the
 * matrix during the draw, so recoloring costs no CPU per pixel and no re-render (§10.1, §10.2).
 */
const FILTER_ID = 'reader-page-colors';
const SVG_NS = 'http://www.w3.org/2000/svg';

let matrixEl: SVGFEColorMatrixElement | null = null;

function ensureElement(): SVGFEColorMatrixElement {
  if (matrixEl?.isConnected) return matrixEl;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.id = FILTER_ID;
  // The matrix is defined on sRGB values (as PDF.js's own filter); don't linearize first.
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  matrixEl = document.createElementNS(SVG_NS, 'feColorMatrix');
  matrixEl.setAttribute('type', 'matrix');
  filter.append(matrixEl);
  svg.append(filter);
  document.body.append(svg);
  return matrixEl;
}

/** Sets the active matrix and returns the canvas `filter` value to draw pages with. */
export function pageColorsFilter(matrix: readonly number[] | null): string {
  if (!matrix) return 'none';
  const el = ensureElement();
  const values = matrix.map((v) => +v.toFixed(5)).join(' ');
  if (el.getAttribute('values') !== values) el.setAttribute('values', values);
  return `url(#${FILTER_ID})`;
}
