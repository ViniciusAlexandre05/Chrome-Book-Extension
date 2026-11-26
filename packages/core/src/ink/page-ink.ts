import type { Rect } from '../model/records.ts';
import { decodeStrokes, encodeStrokes } from './codec.ts';
import { InkGrid, INK_GRID_CELL } from './grid.ts';
import { segmentDistance } from './simplify.ts';
import { POINT_STRIDE, type InkStroke } from './stroke.ts';

/** A stroke on a page: its draw-order id (local to the model, not stored) and its box. */
export interface Stroke extends InkStroke {
  readonly id: number;
  /** Points' bounds grown by half the width, in page points. */
  readonly bbox: Rect;
}

/** What an edit did, so the renderer knows how much to redraw (§5.2). */
export interface InkChange {
  added: Stroke[];
  removed: Stroke[];
  /** False when the change only draws new strokes on top; true when the dry layer must be redrawn. */
  redraw: boolean;
}

/** Undo steps kept per page. */
export const INK_HISTORY_DEPTH = 100;

export function strokeBounds(s: InkStroke): Rect {
  const p = s.points;
  if (p.length < POINT_STRIDE) return [0, 0, 0, 0];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < p.length; i += POINT_STRIDE) {
    const x = p[i] ?? 0;
    const y = p[i + 1] ?? 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const h = s.width / 2;
  return [x0 - h, y0 - h, x1 + h, y1 + h];
}

function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** Shortest distance between segments (a0–a1) and (b0–b1). Zero-length segments are points. */
export function segmentsDistance(
  a0x: number,
  a0y: number,
  a1x: number,
  a1y: number,
  b0x: number,
  b0y: number,
  b1x: number,
  b1y: number,
): number {
  const d1 = cross(a0x, a0y, a1x, a1y, b0x, b0y);
  const d2 = cross(a0x, a0y, a1x, a1y, b1x, b1y);
  const d3 = cross(b0x, b0y, b1x, b1y, a0x, a0y);
  const d4 = cross(b0x, b0y, b1x, b1y, a1x, a1y);
  // A proper crossing; touching and collinear cases fall to the endpoint distances (then 0).
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return 0;
  }
  return Math.min(
    segmentDistance(a0x, a0y, b0x, b0y, b1x, b1y),
    segmentDistance(a1x, a1y, b0x, b0y, b1x, b1y),
    segmentDistance(b0x, b0y, a0x, a0y, a1x, a1y),
    segmentDistance(b1x, b1y, a0x, a0y, a1x, a1y),
  );
}

/** Whether an eraser of `radius` moving from a to b touches the stroke (its width included). */
export function strokeHit(
  s: Stroke,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
): boolean {
  const reach = radius + s.width / 2;
  const [x0, y0, x1, y1] = s.bbox;
  // Box test first: the eraser path's box grown by the radius must meet the stroke's box.
  if (
    Math.max(ax, bx) + radius < x0 ||
    Math.min(ax, bx) - radius > x1 ||
    Math.max(ay, by) + radius < y0 ||
    Math.min(ay, by) - radius > y1
  ) {
    return false;
  }
  const p = s.points;
  const n = p.length / POINT_STRIDE;
  if (n === 0) return false;
  if (n === 1) return segmentDistance(p[0] ?? 0, p[1] ?? 0, ax, ay, bx, by) <= reach;
  for (let i = 0; i + 1 < n; i++) {
    const k = i * POINT_STRIDE;
    const d = segmentsDistance(
      p[k] ?? 0,
      p[k + 1] ?? 0,
      p[k + POINT_STRIDE] ?? 0,
      p[k + POINT_STRIDE + 1] ?? 0,
      ax,
      ay,
      bx,
      by,
    );
    if (d <= reach) return true;
  }
  return false;
}

/** One eraser drag: everything it removes is a single undo step. */
export interface EraseGesture {
  /** Erases what the eraser touches moving from a to b; returns the strokes removed now. */
  move(ax: number, ay: number, bx: number, by: number, radius: number): Stroke[];
  end(): void;
}

interface Action {
  added: Stroke[];
  removed: Stroke[];
}

interface ModelOptions {
  /** Grid cell size in page points. */
  cell?: number;
  historyDepth?: number;
}

/**
 * All ink of one page, editable (§5.3): strokes in draw order, a grid index for the eraser, and
 * undo/redo. Strokes loaded from storage are the starting point, not undoable.
 */
export class PageInkModel {
  private readonly list: Stroke[] = [];
  private readonly byId = new Map<number, Stroke>();
  private readonly grid: InkGrid;
  private readonly depth: number;
  private nextId = 1;
  private readonly undoStack: Action[] = [];
  private redoStack: Action[] = [];
  private gesture: { removed: Stroke[]; open: boolean } | null = null;
  private rev = 0;

  constructor(strokes: readonly InkStroke[] = [], opts: ModelOptions = {}) {
    this.grid = new InkGrid(opts.cell ?? INK_GRID_CELL);
    this.depth = opts.historyDepth ?? INK_HISTORY_DEPTH;
    for (const s of strokes) this.insert(this.make(s));
  }

  static decode(bytes: Uint8Array, opts?: ModelOptions): PageInkModel {
    return new PageInkModel(decodeStrokes(bytes), opts);
  }

  encode(): Uint8Array {
    return encodeStrokes(this.list);
  }

  /** Strokes in draw order (oldest first). Don't mutate. */
  strokes(): readonly Stroke[] {
    return this.list;
  }

  get size(): number {
    return this.list.length;
  }

  /** Changes on every edit, undo and redo: compare it to know whether the page needs saving. */
  get revision(): number {
    return this.rev;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0 || (this.gesture?.removed.length ?? 0) > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Adds a finished stroke on top (an undo step). */
  add(stroke: InkStroke): Stroke {
    this.endGesture();
    const s = this.make(stroke);
    this.insert(s);
    this.record({ added: [s], removed: [] });
    this.rev++;
    return s;
  }

  /** Strokes the eraser would touch moving from a to b, in draw order. */
  hitTest(ax: number, ay: number, bx: number, by: number, radius: number): Stroke[] {
    const ids = new Set<number>();
    this.grid.query(
      [
        Math.min(ax, bx) - radius,
        Math.min(ay, by) - radius,
        Math.max(ax, bx) + radius,
        Math.max(ay, by) + radius,
      ],
      ids,
    );
    const hits: Stroke[] = [];
    for (const id of ids) {
      const s = this.byId.get(id);
      if (s && strokeHit(s, ax, ay, bx, by, radius)) hits.push(s);
    }
    return hits.sort((a, b) => a.id - b.id);
  }

  /** Starts an eraser drag (ends any previous one). */
  beginErase(): EraseGesture {
    this.endGesture();
    const g = { removed: [] as Stroke[], open: true };
    this.gesture = g;
    return {
      move: (ax, ay, bx, by, radius) => {
        if (!g.open) return [];
        const hits = this.hitTest(ax, ay, bx, by, radius);
        for (const s of hits) this.delete(s);
        if (hits.length > 0) {
          g.removed.push(...hits);
          this.rev++;
        }
        return hits;
      },
      end: () => {
        if (this.gesture === g) this.endGesture();
      },
    };
  }

  undo(): InkChange | null {
    this.endGesture();
    const a = this.undoStack.pop();
    if (!a) return null;
    this.redoStack.push(a);
    return this.apply({ added: a.removed, removed: a.added });
  }

  redo(): InkChange | null {
    this.endGesture();
    const a = this.redoStack.pop();
    if (!a) return null;
    this.undoStack.push(a);
    return this.apply(a);
  }

  private endGesture(): void {
    const g = this.gesture;
    if (!g) return;
    g.open = false;
    this.gesture = null;
    if (g.removed.length > 0) this.record({ added: [], removed: g.removed });
  }

  private record(a: Action): void {
    this.undoStack.push(a);
    if (this.undoStack.length > this.depth) this.undoStack.shift();
    this.redoStack = [];
  }

  private apply(a: Action): InkChange {
    for (const s of a.removed) this.delete(s);
    const top = this.list[this.list.length - 1]?.id ?? 0;
    // Re-added strokes go back to their old place in the draw order.
    const onTop = a.added.every((s) => s.id > top);
    for (const s of a.added) this.insert(s);
    this.rev++;
    return { added: a.added, removed: a.removed, redraw: a.removed.length > 0 || !onTop };
  }

  private make(s: InkStroke): Stroke {
    return {
      tool: s.tool,
      slot: s.slot,
      width: s.width,
      points: s.points,
      id: this.nextId++,
      bbox: strokeBounds(s),
    };
  }

  private insert(s: Stroke): void {
    const last = this.list[this.list.length - 1];
    if (!last || last.id < s.id) this.list.push(s);
    else {
      let lo = 0;
      let hi = this.list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((this.list[mid]?.id ?? 0) < s.id) lo = mid + 1;
        else hi = mid;
      }
      this.list.splice(lo, 0, s);
    }
    this.byId.set(s.id, s);
    this.grid.insert(s.id, s.bbox);
  }

  private delete(s: Stroke): void {
    if (!this.byId.delete(s.id)) return;
    const i = this.list.indexOf(s);
    if (i >= 0) this.list.splice(i, 1);
    this.grid.remove(s.id, s.bbox);
  }
}
