import { imageInkScale, strokeOutline, type ImageView, type InkChange } from '@reader/core';
import { ALL_PAGES, type InkController, type InkStyle } from '../ink/ink-controller';
import { InkInput, type InkMapper, type WetInk } from '../ink/ink-input';
import { outlinePath, paintInk, strokeColor } from '../ink/ink-paint';

/** The image's one ink page. */
const PAGE = 0;

/**
 * Ink on a folder image (§9.1, T2.5.6): pens write, fingers pan and pinch as before (InkInput
 * leaves them to the viewer). Two canvases the size of the screen, not of the photo, so a 12 MP
 * photo costs no more than the view (§4 memory budget): the dry one repaints the strokes through
 * the view's pan and zoom (once per frame at most), the wet one shows the stroke being written.
 * Ink space is the image scaled to `IMAGE_INK_WIDTH` (core). Imperative, no React per frame.
 */
export class ImageInkLayer implements InkMapper, WetInk {
  private readonly dry: HTMLCanvasElement;
  private readonly wet: HTMLCanvasElement;
  private readonly input: InkInput;
  private readonly unsubscribe: () => void;
  private frame = 0;
  private wetStyle: InkStyle | null = null;

  constructor(
    private readonly surface: HTMLElement,
    private readonly ink: InkController,
    /** The image's pan and zoom (CSS px of the surface), and its natural size. */
    private readonly view: () => ImageView,
    private readonly natural: () => { width: number; height: number } | null,
  ) {
    this.dry = this.canvas('image-viewer__ink');
    this.wet = this.canvas('image-viewer__wet');
    this.input = new InkInput(surface, this, ink, this, null);
    this.unsubscribe = ink.subscribe((page, change) => {
      if (page === PAGE || page === ALL_PAGES) this.paint(change);
    });
    ink.show(PAGE); // loads the image's ink; its "loaded" change paints it
  }

  /** The view moved (pan, zoom, resize): repaint on the next frame. */
  viewChanged(): void {
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.paint(null);
      });
    }
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.unsubscribe();
    this.input.destroy();
    this.ink.hide(PAGE);
    for (const c of [this.dry, this.wet]) {
      c.width = c.height = 0;
      c.remove();
    }
  }

  // ---- mapping (InkMapper) ----

  /** Ink units → surface CSS px: the view's transform after the image → ink scale. */
  private transform(): { k: number; x: number; y: number } | null {
    const nat = this.natural();
    const s = imageInkScale(nat?.width ?? 0);
    if (!s) return null;
    const v = this.view();
    return { k: v.scale / s, x: v.x, y: v.y };
  }

  pageAt(clientX: number, clientY: number): { page: number; x: number; y: number } | null {
    const nat = this.natural();
    const t = this.transform();
    if (!nat || !t) return null;
    const p = this.toPage(PAGE, clientX, clientY);
    const s = imageInkScale(nat.width);
    const inside = p.x >= 0 && p.y >= 0 && p.x <= nat.width * s && p.y <= nat.height * s;
    return inside ? { page: PAGE, ...p } : null;
  }

  toPage(_page: number, clientX: number, clientY: number): { x: number; y: number } {
    const t = this.transform() ?? { k: 1, x: 0, y: 0 };
    const r = this.surface.getBoundingClientRect();
    return { x: (clientX - r.left - t.x) / t.k, y: (clientY - r.top - t.y) / t.k };
  }

  // ---- painting ----

  private canvas(className: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.className = className;
    c.setAttribute('aria-hidden', 'true');
    this.surface.append(c);
    return c;
  }

  /** Sizes a canvas to the surface in device px; true if it changed (and was cleared). */
  private fit(c: HTMLCanvasElement): boolean {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.surface.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.surface.clientHeight * dpr));
    if (c.width === w && c.height === h) return false;
    c.width = w;
    c.height = h;
    return true;
  }

  private paint(change: InkChange | null): void {
    const count = this.ink.strokes(PAGE).length;
    if (count > 0) this.surface.dataset.inkStrokes = String(count);
    else delete this.surface.dataset.inkStrokes;
    const t = this.transform();
    const ctx = this.dry.getContext('2d');
    if (!ctx) return;
    const resized = this.fit(this.dry);
    const dpr = window.devicePixelRatio || 1;
    const at = t ? { scale: t.k * dpr, dx: t.x * dpr, dy: t.y * dpr } : null;
    const ink = this.ink;
    if (at && change && !change.redraw && !resized) {
      paintInk(ctx, change.added, ink.palette(), ink.pressureCurve(), at, 'as-given');
      return;
    }
    ctx.clearRect(0, 0, this.dry.width, this.dry.height);
    if (at) paintInk(ctx, ink.strokes(PAGE), ink.palette(), ink.pressureCurve(), at);
  }

  // ---- wet layer (WetInk) ----

  beginWet(_page: number, style: InkStyle): void {
    this.fit(this.wet);
    this.wetStyle = style;
    this.wet.style.mixBlendMode =
      style.tool === 'highlighter' ? this.ink.palette().blend : 'normal';
    this.wet.style.display = 'block';
  }

  updateWet(points: Float32Array, length: number, predicted: Float32Array): void {
    const style = this.wetStyle;
    const t = this.transform();
    const ctx = this.wet.getContext('2d');
    if (!style || !t || !ctx) return;
    let all = points;
    let n = length;
    if (predicted.length > 0) {
      all = new Float32Array(length + predicted.length);
      all.set(points.subarray(0, length));
      all.set(predicted, length);
      n = all.length;
    }
    const outline = strokeOutline(
      style.tool,
      style.width,
      all,
      { pressureCurve: this.ink.pressureCurve(), last: false },
      n,
    );
    // Drawn now, in the input handler: no extra frame of waiting (§10.2 pen latency).
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.wet.width, this.wet.height);
    ctx.setTransform(t.k * dpr, 0, 0, t.k * dpr, t.x * dpr, t.y * dpr);
    ctx.fillStyle = strokeColor(this.ink.palette(), style.tool, style.slot);
    ctx.fill(outlinePath(outline));
  }

  endWet(): void {
    const ctx = this.wet.getContext('2d');
    ctx?.setTransform(1, 0, 0, 1, 0, 0);
    ctx?.clearRect(0, 0, this.wet.width, this.wet.height);
    this.wet.style.display = 'none';
    this.wetStyle = null;
  }
}
