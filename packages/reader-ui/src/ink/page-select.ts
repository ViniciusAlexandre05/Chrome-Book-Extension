import {
  caretAt,
  selectionRects,
  selectionText,
  snipRect,
  type Line,
  type Rect,
  type SelectTool,
} from '@reader/core';

/** Page space ↔ client coordinates of one pane. */
export interface SelectMapper {
  /** A page point on screen (client px). */
  fromPage(page: number, x: number, y: number): { x: number; y: number };
}

/** What the book does with a selection (BookView). */
export interface SelectHandler {
  /** The page's text lines (page space), or null when it has none. Cached by the caller. */
  lines(page: number): Promise<readonly Line[] | null>;
  pageSize(page: number): { width: number; height: number };
  /** A copy-text drag ended: the selected text ('' when nothing was under it). */
  copyText(text: string, page: number): void;
  /** A snip drag ended: the rectangle in page points. */
  snip(page: number, rect: Rect): void;
}

/** What a select-tool drag on a page goes to (InkInput): PageSelect, or a notebook's text. */
export interface SelectSink {
  begin(tool: SelectTool, page: number, x: number, y: number): void;
  move(x: number, y: number): void;
  end(): void;
  cancel(): void;
}

interface Drag {
  tool: SelectTool;
  page: number;
  a: { x: number; y: number };
  b: { x: number; y: number };
  lines: readonly Line[] | null;
}

/**
 * Copy text and snip (T2.8.5–T2.8.6): follows a drag on one page and shows what it takes: the
 * text's line boxes, or the snip rectangle. Imperative DOM in client coordinates (a few
 * absolutely placed boxes), updated per pointer move without React (§4: no state per frame).
 */
export class PageSelect implements SelectSink {
  private drag: Drag | null = null;
  private layer: HTMLElement | null = null;
  private boxes: HTMLElement[] = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly mapper: SelectMapper,
    private readonly handler: SelectHandler,
  ) {}

  begin(tool: SelectTool, page: number, x: number, y: number): void {
    const drag: Drag = { tool, page, a: { x, y }, b: { x, y }, lines: null };
    this.drag = drag;
    if (tool === 'text') {
      this.handler.lines(page).then(
        (lines) => {
          if (this.drag !== drag) return;
          drag.lines = lines;
          this.draw();
        },
        (err: unknown) => {
          if (import.meta.env.DEV) console.error(err);
        },
      );
    }
    this.draw();
  }

  move(x: number, y: number): void {
    if (!this.drag) return;
    this.drag.b = { x, y };
    this.draw();
  }

  end(): void {
    const d = this.drag;
    this.cancel();
    if (!d) return;
    if (d.tool === 'snip') {
      const rect = snipRect(d.a, d.b, this.handler.pageSize(d.page));
      if (rect) this.handler.snip(d.page, rect);
      return;
    }
    const finish = (lines: readonly Line[] | null) => {
      const a = lines && caretAt(lines, d.a.x, d.a.y);
      const b = lines && caretAt(lines, d.b.x, d.b.y);
      this.handler.copyText(lines && a && b ? selectionText(lines, a, b) : '', d.page);
    };
    // A quick drag can end before the page's text arrived.
    if (d.lines) finish(d.lines);
    else void this.handler.lines(d.page).then(finish, () => finish(null));
  }

  cancel(): void {
    this.drag = null;
    this.layer?.remove();
    this.layer = null;
    this.boxes = [];
  }

  /** Page-space rectangles of what the drag takes now. */
  private rects(d: Drag): Rect[] {
    if (d.tool === 'snip') {
      return [
        [
          Math.min(d.a.x, d.b.x),
          Math.min(d.a.y, d.b.y),
          Math.max(d.a.x, d.b.x),
          Math.max(d.a.y, d.b.y),
        ],
      ];
    }
    if (!d.lines) return [];
    const a = caretAt(d.lines, d.a.x, d.a.y);
    const b = caretAt(d.lines, d.b.x, d.b.y);
    return a && b ? selectionRects(d.lines, a, b) : [];
  }

  private draw(): void {
    const d = this.drag;
    if (!d) return;
    if (!this.layer) {
      this.layer = document.createElement('div');
      this.layer.className = 'page-select';
      this.layer.dataset.tool = d.tool;
      this.layer.setAttribute('aria-hidden', 'true');
      this.container.append(this.layer);
    }
    const rects = this.rects(d);
    while (this.boxes.length < rects.length) {
      const box = document.createElement('div');
      box.className = 'page-select__box';
      this.layer.append(box);
      this.boxes.push(box);
    }
    this.boxes.forEach((box, i) => {
      const r = rects[i];
      if (!r) {
        box.hidden = true;
        return;
      }
      const p0 = this.mapper.fromPage(d.page, r[0], r[1]);
      const p1 = this.mapper.fromPage(d.page, r[2], r[3]);
      box.hidden = false;
      box.style.transform = `translate(${p0.x}px, ${p0.y}px)`;
      box.style.width = `${Math.max(1, p1.x - p0.x)}px`;
      box.style.height = `${Math.max(1, p1.y - p0.y)}px`;
    });
  }
}
