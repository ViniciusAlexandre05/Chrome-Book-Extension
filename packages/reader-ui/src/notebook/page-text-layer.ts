import {
  moveTextBox,
  placeTextBox,
  removeTextBox,
  TEXT_FONT_PT,
  TEXT_MAX_LENGTH,
  textLineHeight,
  upsertTextBox,
  type PageSize,
  type TextBox,
} from '@reader/core';
import type { NotebookTextStore } from './notebook-text-store';

export interface PageTextHost {
  store: NotebookTextStore;
  pageSize: PageSize;
  /** CSS px per page point. */
  zoom(): number;
}

interface BoxView {
  box: TextBox;
  el: HTMLDivElement;
  input: HTMLTextAreaElement;
}

/** Room the move and delete buttons take above a box, CSS px. */
const BUTTONS_CSS_PX = 40;

const MOVE_ICON =
  '<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5v15M2.5 10h15M10 2.5 7.5 5M10 2.5 12.5 5M10 17.5 7.5 15M10 17.5l2.5-2.5M2.5 10 5 7.5M2.5 10 5 12.5M17.5 10 15 7.5M17.5 10 15 12.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const DELETE_ICON =
  '<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

/**
 * Typed text on one notebook page (T2.5.2): each box is a textarea placed in page points × zoom,
 * so it scales with the page like ink. Imperative DOM owned by NotebookScroller's page slot; React
 * isn't involved. A focused box shows a move handle and a delete button. A box left empty goes.
 */
export class PageTextLayer {
  private readonly el: HTMLDivElement;
  private readonly views = new Map<string, BoxView>();

  constructor(
    slotEl: HTMLElement,
    private readonly page: number,
    private readonly host: PageTextHost,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'nb-text-layer';
    slotEl.append(this.el);
  }

  /** Matches the DOM to the stored boxes (after a load, or a change made elsewhere). */
  render(): void {
    const boxes = this.host.store.boxes(this.page);
    if (!boxes) return;
    const ids = new Set(boxes.map((b) => b.id));
    for (const [id, v] of this.views) {
      if (!ids.has(id)) {
        v.el.remove();
        this.views.delete(id);
      }
    }
    for (const box of boxes) {
      const v = this.views.get(box.id) ?? this.create(box);
      v.box = box;
      if (document.activeElement !== v.input && v.input.value !== box.text)
        v.input.value = box.text;
      this.position(v);
    }
  }

  /** The zoom changed: every box takes its new size. */
  layout(): void {
    for (const v of this.views.values()) this.position(v);
  }

  /** A new box where the page was tapped (page points), focused for typing. */
  place(x: number, y: number): void {
    const store = this.host.store;
    const boxes = store.boxes(this.page);
    if (!boxes) return; // still loading: never write over boxes we haven't seen
    const box = placeTextBox(crypto.randomUUID(), this.host.pageSize, x, y);
    store.set(this.page, upsertTextBox(boxes, box));
    this.render();
    this.views.get(box.id)?.input.focus({ preventScroll: true });
  }

  destroy(): void {
    this.views.clear();
    this.el.remove();
  }

  // ---- one box ----

  private create(box: TextBox): BoxView {
    const el = document.createElement('div');
    el.className = 'nb-text';
    el.dataset.textBox = box.id;
    const input = document.createElement('textarea');
    input.className = 'nb-text__input';
    input.setAttribute('aria-label', 'Text');
    input.maxLength = TEXT_MAX_LENGTH;
    input.spellcheck = true;
    input.rows = 1;
    input.value = box.text;
    const move = this.button('nb-text__move', 'Move text', MOVE_ICON);
    const del = this.button('nb-text__delete', 'Delete text', DELETE_ICON);
    el.append(input, move, del);
    this.el.append(el);
    const v: BoxView = { box, el, input };
    this.views.set(box.id, v);

    input.addEventListener('input', () => {
      this.grow(v);
      this.save({ ...v.box, text: input.value, h: v.box.h });
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // Esc leaves the box; the notebook stays open
      input.blur();
    });
    el.addEventListener('focusout', (e) => {
      if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
      if (input.value.trim() === '') this.remove(v);
    });
    del.addEventListener('click', () => this.remove(v));
    this.dragToMove(v, move);
    return v;
  }

  private button(className: string, label: string, icon: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.setAttribute('aria-label', label);
    b.innerHTML = icon;
    return b;
  }

  private position(v: BoxView): void {
    const z = this.host.zoom();
    const s = v.el.style;
    s.transform = `translate(${v.box.x * z}px, ${v.box.y * z}px)`;
    s.width = `${v.box.w * z}px`;
    v.el.toggleAttribute('data-below', v.box.y * z < BUTTONS_CSS_PX);
    const is = v.input.style;
    is.fontSize = `${TEXT_FONT_PT * z}px`;
    is.height = `${Math.max(v.box.h, textLineHeight()) * z}px`;
  }

  /** Taller as lines are typed (a layout read per keystroke, never per frame). */
  private grow(v: BoxView): void {
    const z = this.host.zoom() || 1;
    const input = v.input;
    input.style.height = '0';
    const px = Math.max(input.scrollHeight, textLineHeight() * z);
    input.style.height = `${px}px`;
    v.box = { ...v.box, h: px / z };
  }

  private save(box: TextBox): void {
    const boxes = this.host.store.boxes(this.page);
    if (!boxes) return;
    const v = this.views.get(box.id);
    if (v) v.box = box;
    this.host.store.set(this.page, upsertTextBox(boxes, box));
  }

  private remove(v: BoxView): void {
    const boxes = this.host.store.boxes(this.page);
    v.el.remove();
    this.views.delete(v.box.id);
    if (boxes) this.host.store.set(this.page, removeTextBox(boxes, v.box.id));
  }

  /** The handle drags the box: a transform per move, one store write when it's let go. */
  private dragToMove(v: BoxView, handle: HTMLElement): void {
    let start: { x: number; y: number; box: TextBox; id: number } | null = null;
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation(); // not a stroke or a scroll
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        return;
      }
      start = { x: e.clientX, y: e.clientY, box: v.box, id: e.pointerId };
      v.el.dataset.moving = '';
    });
    handle.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const z = this.host.zoom() || 1;
      const dx = (e.clientX - start.x) / z;
      const dy = (e.clientY - start.y) / z;
      v.box = moveTextBox(start.box, this.host.pageSize, dx, dy);
      v.el.style.transform = `translate(${v.box.x * z}px, ${v.box.y * z}px)`;
    });
    const end = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      delete v.el.dataset.moving;
      this.save(v.box);
      v.input.focus({ preventScroll: true });
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }
}
