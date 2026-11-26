import type { Rect } from '../model/records.ts';

/** Default grid cell in page points: a few words of handwriting (§5.3). */
export const INK_GRID_CELL = 32;

// Cell coordinates are offset into a positive range so one number keys a cell.
const OFFSET = 1 << 15;
const SPAN = 1 << 16;

/**
 * Coarse uniform grid over a page: each stroke id is listed in every cell its box touches, so the
 * eraser checks only strokes near the pointer (protects the 2 ms-per-move erase budget, T1.5.2).
 */
export class InkGrid {
  private readonly cells = new Map<number, number[]>();

  constructor(private readonly cell = INK_GRID_CELL) {}

  insert(id: number, box: Rect): void {
    this.each(box, (key) => {
      const ids = this.cells.get(key);
      if (ids) ids.push(id);
      else this.cells.set(key, [id]);
    });
  }

  remove(id: number, box: Rect): void {
    this.each(box, (key) => {
      const ids = this.cells.get(key);
      if (!ids) return;
      const i = ids.indexOf(id);
      if (i < 0) return;
      // Order inside a cell doesn't matter: swap-remove.
      ids[i] = ids[ids.length - 1] ?? id;
      ids.pop();
      if (ids.length === 0) this.cells.delete(key);
    });
  }

  /** Adds to `out` the ids listed in any cell `box` touches (a superset of the true overlaps). */
  query(box: Rect, out: Set<number>): void {
    this.each(box, (key) => {
      const ids = this.cells.get(key);
      if (ids) for (const id of ids) out.add(id);
    });
  }

  /** Non-empty cells, for tests. */
  cellCount(): number {
    return this.cells.size;
  }

  private each(box: Rect, f: (key: number) => void): void {
    const c0 = this.index(box[0]);
    const c1 = this.index(box[2]);
    const r0 = this.index(box[1]);
    const r1 = this.index(box[3]);
    for (let cx = c0; cx <= c1; cx++) {
      for (let cy = r0; cy <= r1; cy++) f(cx * SPAN + cy);
    }
  }

  private index(v: number): number {
    const c = Math.floor(v / this.cell) + OFFSET;
    return c < 0 ? 0 : c >= SPAN ? SPAN - 1 : c;
  }
}
