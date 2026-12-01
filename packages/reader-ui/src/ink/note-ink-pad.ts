import {
  PageInkModel,
  POINT_STRIDE,
  resolvePointerAction,
  simplifyStroke,
  type EraseGesture,
} from '@reader/core';
import { ALL_PAGES, ERASER_RADIUS, type InkController, type InkStyle } from './ink-controller';
import { paintInk } from './ink-paint';

/** The handwriting area of an equation note, in its own page-like space (points, T2.3.2). */
export const NOTE_INK_WIDTH = 400;
export const NOTE_INK_HEIGHT = 140;

type Gesture =
  | { kind: 'draw'; pointerId: number; style: InkStyle; points: number[]; pen: boolean }
  | {
      kind: 'erase';
      pointerId: number;
      gesture: EraseGesture;
      last: [number, number];
      /** Something was erased: the note changed (saved at pointer up). */
      removed: boolean;
    };

/**
 * Handwriting in an equation note (v2 "S Pen ink in equation notes", T2.3.2): a small canvas
 * with its own strokes, using the book's tools, colors and pressure curve. Pens write; the mouse
 * writes too (the pad is a writing area, no draw mode needed); fingers scroll. Imperative and
 * React-free like the page ink input: React only mounts it.
 */
export class NoteInkPad {
  private readonly model: PageInkModel;
  /** The stored ink couldn't be read: show nothing and never overwrite it. */
  private readonly broken: boolean;
  private gesture: Gesture | null = null;
  /** Pad rect at pointer down: no layout reads while writing. */
  private rect: DOMRect | null = null;
  private frame = 0;
  private penTouchPending = false;
  /** The pad's size may have changed: the canvas is resized at the next paint. */
  private needsFit = true;
  private readonly resize: ResizeObserver;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ink: InkController,
    initial: Uint8Array | null,
    private readonly onChange: (bytes: Uint8Array | null) => void,
  ) {
    let model = new PageInkModel();
    let broken = false;
    try {
      if (initial && initial.length > 0) model = PageInkModel.decode(initial);
    } catch {
      broken = true;
    }
    this.model = model;
    this.broken = broken;
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    // Not passive: a pen's touch is prevented so it writes instead of scrolling (as InkInput).
    canvas.addEventListener('touchstart', this.onTouchStart, { passive: false });
    // Resized in the next frame, not in the callback (a resize there loops the observer).
    this.resize = new ResizeObserver(() => {
      this.needsFit = true;
      this.schedule();
    });
    this.resize.observe(canvas);
    // Theme or pressure curve changed: repaint in the new colors.
    const off = ink.subscribe((page) => {
      if (page === ALL_PAGES) this.paint();
    });
    this.unsubscribe = () => void off();
    this.schedule();
  }

  get canUndo(): boolean {
    return this.model.canUndo;
  }

  get strokeCount(): number {
    return this.model.size;
  }

  undo(): void {
    if (this.model.undo()) this.changed();
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.unsubscribe();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onCancel);
    this.canvas.removeEventListener('touchstart', this.onTouchStart);
  }

  private fit(): void {
    this.needsFit = false;
    const w = this.canvas.clientWidth;
    if (w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(w * dpr);
    const ph = Math.round(((w * NOTE_INK_HEIGHT) / NOTE_INK_WIDTH) * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  private schedule(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.paint());
  }

  private paint(): void {
    this.frame = 0;
    if (this.needsFit) this.fit();
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const t = { scale: this.canvas.width / NOTE_INK_WIDTH, dx: 0, dy: 0 };
    const palette = this.ink.palette();
    const curve = this.ink.pressureCurve();
    paintInk(ctx, this.model.strokes(), palette, curve, t);
    const g = this.gesture;
    if (g?.kind === 'draw' && g.points.length >= POINT_STRIDE) {
      // The stroke in progress, on top (a pad holds few strokes: a full repaint is cheap).
      const wet = new PageInkModel([{ ...g.style, points: Float32Array.from(g.points) }]);
      paintInk(ctx, wet.strokes(), palette, curve, t, 'as-given');
    }
  }

  private toPad(clientX: number, clientY: number): [number, number] {
    const r = this.rect ?? this.canvas.getBoundingClientRect();
    const k = NOTE_INK_WIDTH / (r.width || 1);
    return [(clientX - r.left) * k, (clientY - r.top) * k];
  }

  private readonly onTouchStart = (e: TouchEvent): void => {
    if (this.penTouchPending) e.preventDefault();
    this.penTouchPending = false;
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (this.gesture || this.broken) return;
    const state = { ...this.ink.inputState(), drawMode: true }; // the pad is a writing area
    const action = resolvePointerAction(
      { pointerType: e.pointerType, button: e.button, buttons: e.buttons, onControl: false },
      state,
    );
    if (action === 'navigate') return; // a finger: scroll the window or sheet
    e.preventDefault();
    e.stopPropagation(); // not a window drag
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      return;
    }
    this.penTouchPending = e.pointerType === 'pen';
    this.rect = this.canvas.getBoundingClientRect();
    const [x, y] = this.toPad(e.clientX, e.clientY);
    if (action === 'erase') {
      const gesture = this.model.beginErase();
      const removed = gesture.move(x, y, x, y, ERASER_RADIUS).length > 0;
      if (removed) this.schedule();
      this.gesture = { kind: 'erase', pointerId: e.pointerId, gesture, last: [x, y], removed };
      return;
    }
    this.gesture = {
      kind: 'draw',
      pointerId: e.pointerId,
      style: this.ink.style(),
      points: [],
      pen: e.pointerType === 'pen',
    };
    this.push(x, y, e.pressure);
    this.schedule();
  };

  private readonly onMove = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g || e.pointerId !== g.pointerId) return;
    const samples = e.getCoalescedEvents?.() ?? [];
    for (const s of samples.length > 0 ? samples : [e]) {
      const [x, y] = this.toPad(s.clientX, s.clientY);
      if (g.kind === 'draw') this.push(x, y, s.pressure);
      else {
        if (g.gesture.move(g.last[0], g.last[1], x, y, ERASER_RADIUS).length > 0) g.removed = true;
        g.last = [x, y];
      }
    }
    this.schedule();
  };

  private readonly onUp = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g || e.pointerId !== g.pointerId) return;
    this.end();
    if (g.kind === 'erase') {
      g.gesture.end();
      if (g.removed) this.changed();
      return;
    }
    if (g.points.length >= POINT_STRIDE) {
      this.model.add({ ...g.style, points: simplifyStroke(Float32Array.from(g.points)) });
      this.changed();
    }
  };

  private readonly onCancel = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g || e.pointerId !== g.pointerId) return;
    this.end();
    if (g.kind === 'erase') {
      g.gesture.end();
      if (g.removed) this.changed(); // what it erased before the cancel stays erased
    } else this.schedule(); // an unfinished stroke is dropped
  };

  private end(): void {
    this.gesture = null;
    this.rect = null;
    this.penTouchPending = false;
  }

  private push(x: number, y: number, raw: number): void {
    const g = this.gesture;
    if (g?.kind !== 'draw') return;
    g.points.push(x, y, g.pen && raw > 0 ? Math.min(1, raw) : 0.5);
  }

  private changed(): void {
    this.schedule();
    this.onChange(this.model.size > 0 ? this.model.encode() : null);
  }
}
