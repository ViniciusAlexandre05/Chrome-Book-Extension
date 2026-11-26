import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { InkGrid } from './grid.ts';
import { PageInkModel, segmentsDistance, strokeBounds, strokeHit } from './page-ink.ts';
import { simplifyStroke } from './simplify.ts';
import type { InkStroke } from './stroke.ts';
import { handwriting } from './test-strokes.ts';

// core has no DOM lib types; vitest runs on Node, which has a global performance clock.
const clock = (globalThis as unknown as { performance: { now(): number } }).performance;

function line(x0: number, y0: number, x1: number, y1: number, width = 1): InkStroke {
  return { tool: 'pen', slot: 0, width, points: Float32Array.from([x0, y0, 0.5, x1, y1, 0.5]) };
}

describe('geometry', () => {
  it('bounds include half the stroke width', () => {
    expect(strokeBounds(line(10, 20, 30, 5, 4))).toEqual([8, 3, 32, 22]);
    expect(strokeBounds({ ...line(0, 0, 0, 0), points: new Float32Array(0) })).toEqual([
      0, 0, 0, 0,
    ]);
  });

  it('segment distance: crossing, parallel, degenerate', () => {
    expect(segmentsDistance(0, 0, 10, 10, 0, 10, 10, 0)).toBe(0); // they cross
    expect(segmentsDistance(0, 0, 10, 0, 0, 3, 10, 3)).toBeCloseTo(3);
    expect(segmentsDistance(0, 0, 10, 0, 13, 4, 20, 4)).toBeCloseTo(5);
    expect(segmentsDistance(0, 0, 0, 0, 3, 4, 3, 4)).toBeCloseTo(5);
  });

  it('property: segment distance is symmetric and ≤ the endpoint distances', () => {
    const c = fc.double({ min: -100, max: 100, noNaN: true });
    fc.assert(
      fc.property(c, c, c, c, c, c, c, c, (a, b, cc, d, e, f, g, h) => {
        const d1 = segmentsDistance(a, b, cc, d, e, f, g, h);
        expect(Math.abs(d1 - segmentsDistance(e, f, g, h, a, b, cc, d))).toBeLessThan(1e-6);
        expect(d1).toBeLessThanOrEqual(Math.hypot(a - e, b - f) + 1e-9);
        expect(d1).toBeLessThanOrEqual(Math.hypot(cc - g, d - h) + 1e-9);
        expect(d1).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it('a hit counts the eraser radius and half the stroke width', () => {
    const m = new PageInkModel([line(0, 0, 100, 0, 4)]);
    const [s] = m.strokes();
    if (!s) throw new Error('no stroke');
    expect(strokeHit(s, 50, 6.9, 50, 6.9, 5)).toBe(true); // 6.9 ≤ 5 + 2
    expect(strokeHit(s, 50, 7.1, 50, 7.1, 5)).toBe(false);
    // A fast eraser move that jumps over the stroke still hits it.
    expect(strokeHit(s, 50, -40, 50, 40, 1)).toBe(true);
  });

  it('a dot (one point) can be erased', () => {
    const dot: InkStroke = { tool: 'pen', slot: 0, width: 2, points: Float32Array.from([5, 5, 1]) };
    const m = new PageInkModel([dot]);
    expect(m.hitTest(7, 5, 7, 5, 1.5)).toHaveLength(1);
    expect(m.hitTest(9, 5, 9, 5, 1.5)).toHaveLength(0);
  });
});

describe('InkGrid', () => {
  it('finds ids whose boxes touch the query, including across many cells', () => {
    const g = new InkGrid(10);
    g.insert(1, [0, 0, 5, 5]);
    g.insert(2, [95, 95, 105, 105]);
    g.insert(3, [-50, -50, 250, 250]); // spans many cells
    const out = new Set<number>();
    g.query([0, 0, 1, 1], out);
    expect([...out].sort()).toEqual([1, 3]);
    out.clear();
    g.query([100, 100, 100, 100], out);
    expect([...out].sort()).toEqual([2, 3]);
    g.remove(3, [-50, -50, 250, 250]);
    out.clear();
    g.query([0, 0, 200, 200], out);
    expect([...out].sort()).toEqual([1, 2]);
    expect(g.cellCount()).toBe(5);
  });

  it('removing never leaves empty cells behind', () => {
    const g = new InkGrid(10);
    g.insert(1, [0, 0, 30, 30]);
    g.remove(1, [0, 0, 30, 30]);
    expect(g.cellCount()).toBe(0);
  });
});

describe('PageInkModel', () => {
  it('adds strokes in draw order and reports what to draw', () => {
    const m = new PageInkModel();
    const a = m.add(line(0, 0, 10, 0));
    const b = m.add(line(0, 5, 10, 5));
    expect(m.strokes().map((s) => s.id)).toEqual([a.id, b.id]);
    expect(a.bbox).toEqual([-0.5, -0.5, 10.5, 0.5]);
    expect(m.size).toBe(2);
  });

  it('erases strokes along the eraser path as one undo step', () => {
    const m = new PageInkModel([line(0, 0, 10, 0), line(0, 20, 10, 20), line(0, 40, 10, 40)]);
    const g = m.beginErase();
    expect(g.move(5, -5, 5, 5, 1).map((s) => s.points[1])).toEqual([0]);
    expect(g.move(5, 5, 5, 25, 1).map((s) => s.points[1])).toEqual([20]);
    expect(g.move(5, 5, 5, 25, 1)).toEqual([]); // already gone
    g.end();
    expect(m.strokes().map((s) => s.points[1])).toEqual([40]);
    const undo = m.undo();
    expect(undo?.redraw).toBe(true);
    expect(m.strokes().map((s) => s.points[1])).toEqual([0, 20, 40]); // order restored
    expect(m.undo()).toBeNull(); // the constructor's strokes aren't undoable
    m.redo();
    expect(m.strokes().map((s) => s.points[1])).toEqual([40]);
  });

  it('an eraser drag that hits nothing adds no undo step', () => {
    const m = new PageInkModel([line(0, 0, 10, 0)]);
    const g = m.beginErase();
    g.move(50, 50, 60, 60, 1);
    g.end();
    expect(m.canUndo).toBe(false);
  });

  it('undo of an add removes it; redo puts it back on top without a full redraw', () => {
    const m = new PageInkModel();
    const a = m.add(line(0, 0, 10, 0));
    const change = m.undo();
    expect(change).toMatchObject({ removed: [a], added: [], redraw: true });
    expect(m.size).toBe(0);
    const again = m.redo();
    expect(again).toMatchObject({ added: [a], removed: [], redraw: false });
    expect(m.strokes()).toEqual([a]);
  });

  it('a new edit clears redo', () => {
    const m = new PageInkModel();
    m.add(line(0, 0, 10, 0));
    m.undo();
    expect(m.canRedo).toBe(true);
    m.add(line(0, 5, 10, 5));
    expect(m.canRedo).toBe(false);
    expect(m.redo()).toBeNull();
  });

  it('keeps a bounded history', () => {
    const m = new PageInkModel([], { historyDepth: 3 });
    for (let i = 0; i < 5; i++) m.add(line(0, i, 10, i));
    let n = 0;
    while (m.undo()) n++;
    expect(n).toBe(3);
    expect(m.size).toBe(2);
  });

  it('revision changes on every edit (for dirty tracking)', () => {
    const m = new PageInkModel();
    const r0 = m.revision;
    m.add(line(0, 0, 10, 0));
    const r1 = m.revision;
    m.undo();
    expect(new Set([r0, r1, m.revision]).size).toBe(3);
  });

  it('round-trips through the codec', () => {
    const m = new PageInkModel();
    m.add({ ...line(1, 2, 3, 4, 0.6), tool: 'highlighter', slot: 2 });
    m.add(line(5, 6, 7, 8));
    const back = PageInkModel.decode(m.encode());
    expect(back.strokes().map((s) => [s.tool, s.slot, s.width])).toEqual([
      ['highlighter', 2, 0.6],
      ['pen', 0, 1],
    ]);
    expect(back.encode()).toEqual(m.encode()); // same values, on the storage grid
    expect(back.canUndo).toBe(false);
  });

  it('property: erasing matches a brute-force scan, and undo restores everything', () => {
    const coord = fc.double({ min: 0, max: 600, noNaN: true });
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(coord, coord, coord, coord, fc.double({ min: 0.5, max: 16, noNaN: true })),
          {
            maxLength: 60,
          },
        ),
        fc.array(fc.tuple(coord, coord, coord, coord), { minLength: 1, maxLength: 10 }),
        fc.double({ min: 0.5, max: 20, noNaN: true }),
        (lines, path, radius) => {
          const m = new PageInkModel(lines.map(([a, b, c, d, w]) => line(a, b, c, d, w)));
          const all = [...m.strokes()];
          const g = m.beginErase();
          const removed = new Set<number>();
          for (const [a, b, c, d] of path) {
            const expected = m.strokes().filter((s) => strokeHit(s, a, b, c, d, radius));
            const got = g.move(a, b, c, d, radius);
            expect(got.map((s) => s.id).sort()).toEqual(expected.map((s) => s.id).sort());
            for (const s of got) removed.add(s.id);
          }
          g.end();
          expect(m.size).toBe(all.length - removed.size);
          if (removed.size > 0) m.undo();
          expect(m.strokes()).toEqual(all);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('micro-bench: erasing on a page with 10k strokes takes ≤ 2 ms per pointer move', () => {
    const strokes: InkStroke[] = [];
    for (let i = 0; i < 10_000; i++) {
      // 100 × 100 grid of letter-sized strokes covering a 612 × 792 page.
      const x = (i % 100) * 6;
      const y = Math.floor(i / 100) * 7.9;
      strokes.push({
        tool: 'pen',
        slot: i % 4,
        width: 1,
        points: simplifyStroke(handwriting(i + 1, 30, 0.2, x, y)),
      });
    }
    const m = new PageInkModel(strokes);
    const g = m.beginErase();
    const moves = 400;
    const times: number[] = [];
    let x = 20;
    let y = 30;
    for (let i = 0; i < moves; i++) {
      // A sweeping eraser drag, ~4 pt per pointer event.
      const nx = 20 + ((i * 4) % 560);
      const ny = y + (nx < x ? 40 : 0);
      const t = clock.now();
      g.move(x, y, nx, ny, 4);
      times.push(clock.now() - t);
      x = nx;
      y = ny;
    }
    g.end();
    times.sort((a, b) => a - b);
    const median = times[Math.floor(moves / 2)] ?? Infinity;
    const p95 = times[Math.floor(moves * 0.95)] ?? Infinity;
    expect(m.size).toBeLessThan(10_000);
    expect(median).toBeLessThanOrEqual(2);
    expect(p95).toBeLessThanOrEqual(2);
  });
});
