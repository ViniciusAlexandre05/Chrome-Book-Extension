import type { PageFilterSpec } from '@reader/core';

/**
 * The page filter (core `pageFilterSpec`: sharpen → brightness/contrast → gamma → theme recolor),
 * kept as one hidden SVG element in the document. Page bitmaps are drawn with
 * `ctx.filter = pageColorsFilter(...)`: the GPU applies the chain during the draw, so it costs no
 * CPU per pixel and no re-render (§10.1, §10.2). The url never changes; callers that cache
 * filtered drawings key on `spec.key`.
 */
const FILTER_ID = 'reader-page-colors';
const SVG_NS = 'http://www.w3.org/2000/svg';

let filterEl: SVGFilterElement | null = null;
let builtKey = '';

function ensureFilter(): SVGFilterElement {
  if (filterEl?.isConnected) return filterEl;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  filterEl = document.createElementNS(SVG_NS, 'filter');
  filterEl.id = FILTER_ID;
  // The matrices are defined on sRGB values (as PDF.js's own filter); don't linearize first.
  filterEl.setAttribute('color-interpolation-filters', 'sRGB');
  svg.append(filterEl);
  document.body.append(svg);
  builtKey = '';
  return filterEl;
}

const num = (v: number) => String(+v.toFixed(5));

function primitives(spec: PageFilterSpec): SVGElement[] {
  const out: SVGElement[] = [];
  if (spec.sharpen) {
    const el = document.createElementNS(SVG_NS, 'feConvolveMatrix');
    el.setAttribute('order', '3');
    el.setAttribute('kernelMatrix', spec.sharpen.map(num).join(' '));
    // Alpha untouched and edges duplicated: no dark halo at the page border.
    el.setAttribute('preserveAlpha', 'true');
    el.setAttribute('edgeMode', 'duplicate');
    out.push(el);
  }
  if (spec.adjust) {
    const el = document.createElementNS(SVG_NS, 'feColorMatrix');
    el.setAttribute('type', 'matrix');
    el.setAttribute('values', spec.adjust.map(num).join(' '));
    out.push(el);
  }
  if (spec.gamma !== null) {
    const el = document.createElementNS(SVG_NS, 'feComponentTransfer');
    for (const ch of ['feFuncR', 'feFuncG', 'feFuncB'] as const) {
      const f = document.createElementNS(SVG_NS, ch);
      f.setAttribute('type', 'gamma');
      f.setAttribute('amplitude', '1');
      f.setAttribute('exponent', num(spec.gamma));
      f.setAttribute('offset', '0');
      el.append(f);
    }
    out.push(el);
  }
  if (spec.recolor) {
    const el = document.createElementNS(SVG_NS, 'feColorMatrix');
    el.setAttribute('type', 'matrix');
    el.setAttribute('values', spec.recolor.map(num).join(' '));
    out.push(el);
  }
  return out;
}

/** Sets the active chain and returns the canvas `filter` value to draw pages with. */
export function pageColorsFilter(spec: PageFilterSpec | null): string {
  if (!spec) return 'none';
  const el = ensureFilter();
  if (builtKey !== spec.key) {
    // Each primitive takes the previous one's result (SVG's default chaining).
    el.replaceChildren(...primitives(spec));
    builtKey = spec.key;
  }
  return `url(#${FILTER_ID})`;
}
