import { isSelectTool, POINT_STRIDE, type EraseGesture, type PointerFacts } from '@reader/core';
import { ERASER_RADIUS, type InkController, type InkStyle } from './ink-controller';
import { strokeColor } from './ink-paint';
import type { SelectSink } from './page-select';

/** Client (viewport) coordinates to page space (points, whole uncropped page, top-left origin). */
export interface InkMapper {
  /** The page under a client point, or null between pages. */
  pageAt(clientX: number, clientY: number): { page: number; x: number; y: number } | null;
  /** A client point in `page`'s space, even outside the page (a stroke may run off its edge). */
  toPage(page: number, clientX: number, clientY: number): { x: number; y: number };
}

/** Draws the stroke in progress (the wet layer, T1.5.4). */
export interface WetInk {
  beginWet(page: number, style: InkStyle): void;
  /** All points so far (page space, `[x, y, pressure]…`), plus predicted ones not yet real. */
  updateWet(points: Float32Array, length: number, predicted: Float32Array): void;
  endWet(): void;
}

/** A press on these is theirs, not ink (equation links, buttons on the page). */
const CONTROLS = 'a, button, input, select, textarea, [role="button"]';

type Active =
  | {
      kind: 'draw';
      pointerId: number;
      page: number;
      style: InkStyle;
      points: Float32Array;
      length: number;
      pen: boolean;
    }
  | {
      kind: 'erase';
      pointerId: number;
      page: number;
      gesture: EraseGesture;
      last: { x: number; y: number };
    }
  | { kind: 'select'; pointerId: number; page: number };

/**
 * The ink input layer (§5.3, T1.5.3) for one pane. Pointer Events with every coalesced sample;
 * predicted samples only feed the wet preview. Pens write and fingers scroll: a stylus touch is
 * kept from starting a native scroll (its `touchstart` is prevented), while finger touches stay
 * native and smooth.
 */
export class InkInput {
  private active: Active | null = null;
  private readonly unsubscribe: () => void;
  /** Where a hovering pen will write (T2.3.1); created on the first hover. */
  private hover: HTMLElement | null = null;
  /** What the hover cursor shows now: DOM writes only when it changes. */
  private hoverLook = '';
  /**
   * A pen pointer was just taken for ink: the touch Chrome fires right after its pointerdown is
   * prevented, so it doesn't become a scroll (which cancels the stroke). Touch events carry no
   * stylus flag in Chrome (`touchType` is Safari-only), so the pointer event is what tells.
   */
  private penTouchPending = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly mapper: InkMapper,
    private readonly ink: InkController,
    private readonly wet: WetInk | null = null,
    /** Copy text and snip (T2.8.5–T2.8.6), or a notebook's typed text (T2.5.2); without it
     *  those tools do nothing. */
    private readonly select: SelectSink | null = null,
  ) {
    container.addEventListener('pointerdown', this.onDown, { capture: true });
    container.addEventListener('pointermove', this.onMove);
    container.addEventListener('pointerup', this.onUp);
    container.addEventListener('pointercancel', this.onCancel);
    container.addEventListener('lostpointercapture', this.onCancel);
    container.addEventListener('pointerleave', this.hideHover);
    // Not passive: only a stylus touch is prevented. Chrome hands pens to touch-action like
    // fingers, so without this a pen drag would scroll the pages instead of writing.
    container.addEventListener('touchstart', this.onTouchStart, { passive: false });
    this.unsubscribe = ink.onStateChange(() => this.showMode());
    this.showMode();
  }

  destroy(): void {
    this.cancel();
    this.container.removeEventListener('pointerdown', this.onDown, { capture: true });
    this.container.removeEventListener('pointermove', this.onMove);
    this.container.removeEventListener('pointerup', this.onUp);
    this.container.removeEventListener('pointercancel', this.onCancel);
    this.container.removeEventListener('lostpointercapture', this.onCancel);
    this.container.removeEventListener('pointerleave', this.hideHover);
    this.container.removeEventListener('touchstart', this.onTouchStart);
    this.unsubscribe();
    this.hover?.remove();
    delete this.container.dataset.ink;
  }

  /** The mouse cursor shows draw mode (CSS: `[data-ink]`). */
  private showMode(): void {
    const s = this.ink.inputState();
    const mode = s.drawMode
      ? s.tool === 'eraser'
        ? 'erase'
        : isSelectTool(s.tool)
          ? s.tool
          : 'draw'
      : '';
    if (mode) this.container.dataset.ink = mode;
    else delete this.container.dataset.ink;
  }

  private facts(e: PointerEvent): PointerFacts {
    const target = e.target instanceof Element ? e.target : null;
    return {
      pointerType: e.pointerType,
      button: e.button,
      buttons: e.buttons,
      onControl: target?.closest(CONTROLS) != null,
    };
  }

  private readonly onTouchStart = (e: TouchEvent): void => {
    const pen = this.penTouchPending;
    this.penTouchPending = false;
    if (!this.ink.inputState().enabled) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest(CONTROLS)) return; // a pen tap on a link still opens it
    const stylus = Array.from(e.changedTouches).some(
      (t) => (t as Touch & { touchType?: string }).touchType === 'stylus', // Safari
    );
    if (pen || stylus) e.preventDefault();
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (this.active) return; // one writing pointer at a time
    this.hideHover(); // while writing, the wet stroke is the feedback
    const action = this.ink.action(this.facts(e));
    if (action === 'navigate') return;
    if (action === 'select' && !this.select) return;
    const hit = this.mapper.pageAt(e.clientX, e.clientY);
    if (!hit) return;
    e.preventDefault(); // no text selection or image drag under a drawing mouse
    e.stopPropagation(); // not a scroll, pinch or link gesture
    try {
      this.container.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone (released before this ran): nothing to capture, no ink.
      return;
    }
    this.penTouchPending = e.pointerType === 'pen';
    const tool = this.ink.inputState().tool;
    if (action === 'select' && this.select && isSelectTool(tool)) {
      this.select.begin(tool, hit.page, hit.x, hit.y);
      this.active = { kind: 'select', pointerId: e.pointerId, page: hit.page };
      return;
    }
    if (action === 'erase') {
      const gesture = this.ink.beginErase(hit.page);
      gesture.move(hit.x, hit.y, hit.x, hit.y, ERASER_RADIUS);
      this.active = {
        kind: 'erase',
        pointerId: e.pointerId,
        page: hit.page,
        gesture,
        last: { x: hit.x, y: hit.y },
      };
      return;
    }
    const style = this.ink.style();
    const a: Active = {
      kind: 'draw',
      pointerId: e.pointerId,
      page: hit.page,
      style,
      points: new Float32Array(64 * POINT_STRIDE),
      length: 0,
      pen: e.pointerType === 'pen',
    };
    this.active = a;
    this.push(a, hit.x, hit.y, e.pressure);
    this.wet?.beginWet(hit.page, style);
    this.wet?.updateWet(a.points, a.length, new Float32Array(0));
  };

  private readonly onMove = (e: PointerEvent): void => {
    const a = this.active;
    if (!a) {
      this.hoverAt(e);
      return;
    }
    if (e.pointerId !== a.pointerId) return;
    if (a.kind === 'select') {
      const p = this.mapper.toPage(a.page, e.clientX, e.clientY);
      this.select?.move(p.x, p.y);
      return;
    }
    // Every sample since the last frame, not just the last one (smooth curves at 240 Hz pens).
    const samples = e.getCoalescedEvents?.() ?? [];
    const events = samples.length > 0 ? samples : [e];
    if (a.kind === 'erase') {
      for (const s of events) this.eraseTo(a, s.clientX, s.clientY);
      return;
    }
    for (const s of events) {
      const p = this.mapper.toPage(a.page, s.clientX, s.clientY);
      this.push(a, p.x, p.y, s.pressure);
    }
    if (!this.wet) return;
    const predicted = e.getPredictedEvents?.() ?? [];
    const ahead = new Float32Array(predicted.length * POINT_STRIDE);
    predicted.forEach((s, i) => {
      const p = this.mapper.toPage(a.page, s.clientX, s.clientY);
      ahead.set([p.x, p.y, this.pressure(a, s.pressure)], i * POINT_STRIDE);
    });
    this.wet.updateWet(a.points, a.length, ahead);
  };

  private readonly onUp = (e: PointerEvent): void => {
    const a = this.active;
    if (!a || e.pointerId !== a.pointerId) return;
    this.active = null;
    this.penTouchPending = false; // a pen without touch events (Windows): never a finger's
    if (a.kind === 'erase') {
      a.gesture.end();
      return;
    }
    if (a.kind === 'select') {
      const p = this.mapper.toPage(a.page, e.clientX, e.clientY);
      this.select?.move(p.x, p.y);
      this.select?.end();
      return;
    }
    this.wet?.endWet();
    this.ink.commit(a.page, a.points.slice(0, a.length), a.style);
  };

  private readonly onCancel = (e: PointerEvent): void => {
    if (this.active && e.pointerId === this.active.pointerId) this.cancel();
  };

  /** The system took the pointer (a palm, a gesture): an unfinished stroke is dropped. */
  private cancel(): void {
    const a = this.active;
    this.active = null;
    this.penTouchPending = false;
    if (!a) return;
    if (a.kind === 'erase') a.gesture.end();
    else if (a.kind === 'select') this.select?.cancel();
    else this.wet?.endWet();
  }

  private eraseTo(a: Extract<Active, { kind: 'erase' }>, clientX: number, clientY: number): void {
    const hit = this.mapper.pageAt(clientX, clientY);
    if (!hit) return;
    if (hit.page !== a.page) {
      // Crossed onto another page: its own gesture (undo acts per page).
      a.gesture.end();
      a.gesture = this.ink.beginErase(hit.page);
      a.page = hit.page;
      a.last = { x: hit.x, y: hit.y };
    }
    a.gesture.move(a.last.x, a.last.y, hit.x, hit.y, ERASER_RADIUS);
    a.last = { x: hit.x, y: hit.y };
  }

  /**
   * A pen hovering over a page (§5.3 "hover cursor", T2.3.1): a dot the size and color of the
   * stroke it would write, or the eraser's reach while the side button is held. Imperative DOM
   * (a transform per move, other writes only on change): no React, no layout reads.
   */
  private hoverAt(e: PointerEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    const hit =
      e.pointerType === 'pen' &&
      this.ink.inputState().enabled &&
      !isSelectTool(this.ink.inputState().tool) &&
      !target?.closest(CONTROLS)
        ? this.mapper.pageAt(e.clientX, e.clientY)
        : null;
    if (!hit) {
      this.hideHover();
      return;
    }
    // CSS px per page point at the current zoom (the page may be cropped or scaled).
    const far = this.mapper.toPage(hit.page, e.clientX + 20, e.clientY);
    const k = far.x > hit.x ? 20 / (far.x - hit.x) : 1;
    const erase =
      this.ink.inputState().tool === 'eraser' || (e.buttons & 2) !== 0 || (e.buttons & 32) !== 0;
    const style = this.ink.style();
    const kind = erase ? 'erase' : style.tool;
    const size = Math.max(4, Math.round((erase ? 2 * ERASER_RADIUS : style.width) * k));
    const color = erase ? '' : strokeColor(this.ink.palette(), style.tool, style.slot);
    let el = this.hover;
    if (!el) {
      el = document.createElement('div');
      el.className = 'ink-hover';
      el.setAttribute('aria-hidden', 'true');
      this.container.append(el);
      this.hover = el;
    }
    const look = `${kind} ${size} ${color}`;
    if (look !== this.hoverLook) {
      this.hoverLook = look;
      el.dataset.kind = kind;
      el.style.width = el.style.height = `${size}px`;
      el.style.setProperty('--hover-color', color);
    }
    el.style.transform = `translate(${e.clientX - size / 2}px, ${e.clientY - size / 2}px)`;
  }

  private readonly hideHover = (): void => {
    if (!this.hoverLook || !this.hover) return;
    this.hoverLook = '';
    delete this.hover.dataset.kind;
  };

  /** A mouse reports 0.5 while pressed; pens report real pressure (0 on some hover-ups). */
  private pressure(a: Extract<Active, { kind: 'draw' }>, raw: number): number {
    return a.pen && raw > 0 ? Math.min(1, raw) : 0.5;
  }

  private push(a: Extract<Active, { kind: 'draw' }>, x: number, y: number, raw: number): void {
    if (a.length + POINT_STRIDE > a.points.length) {
      const grown = new Float32Array(a.points.length * 2);
      grown.set(a.points);
      a.points = grown;
    }
    a.points[a.length] = x;
    a.points[a.length + 1] = y;
    a.points[a.length + 2] = this.pressure(a, raw);
    a.length += POINT_STRIDE;
  }
}
