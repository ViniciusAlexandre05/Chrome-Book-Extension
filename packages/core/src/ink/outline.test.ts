import { describe, expect, it } from 'vitest';
import { strokeOutline } from './outline.ts';

const line = (n: number, pressure = 0.5) => {
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) p.set([100 + i * 2, 200, pressure], i * 3);
  return p;
};

function bounds(outline: Float32Array) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < outline.length; i += 2) {
    x0 = Math.min(x0, outline[i] ?? 0);
    x1 = Math.max(x1, outline[i] ?? 0);
    y0 = Math.min(y0, outline[i + 1] ?? 0);
    y1 = Math.max(y1, outline[i + 1] ?? 0);
  }
  return { x0, y0, x1, y1 };
}

describe('strokeOutline', () => {
  it('a horizontal pen line is about its width tall at mid pressure, and spans its points', () => {
    const o = strokeOutline('pen', 2, line(30));
    expect(o.length % 2).toBe(0);
    expect(o.length).toBeGreaterThan(8);
    const b = bounds(o);
    expect(b.y1 - b.y0).toBeGreaterThan(1.5);
    expect(b.y1 - b.y0).toBeLessThan(2.6);
    expect(b.x0).toBeLessThan(101);
    expect(b.x1).toBeGreaterThan(157);
  });

  it('pen pressure changes the width; the highlighter ignores it', () => {
    const tall = (tool: 'pen' | 'highlighter', p: number) => {
      const b = bounds(strokeOutline(tool, 10, line(30, p)));
      return b.y1 - b.y0;
    };
    expect(tall('pen', 1)).toBeGreaterThan(tall('pen', 0.2) * 1.8);
    expect(tall('highlighter', 1)).toBeCloseTo(tall('highlighter', 0.2), 0);
  });

  it('the pressure curve firms or softens the pen', () => {
    const b = (curve: number) => {
      const r = bounds(strokeOutline('pen', 10, line(30, 0.5), { pressureCurve: curve }));
      return r.y1 - r.y0;
    };
    expect(b(0.5)).toBeGreaterThan(b(1));
    expect(b(2)).toBeLessThan(b(1));
  });

  it('a single point is a dot; no points or no width is nothing', () => {
    const dot = bounds(strokeOutline('pen', 4, new Float32Array([50, 50, 0.5])));
    expect(dot.x1 - dot.x0).toBeGreaterThan(1);
    expect(strokeOutline('pen', 4, new Float32Array(0))).toHaveLength(0);
    expect(strokeOutline('pen', 0, line(5))).toHaveLength(0);
  });

  it('uses only the first `length` floats of a growable buffer', () => {
    const buf = new Float32Array(300);
    buf.set(line(10));
    buf.fill(9999, 30); // garbage past the end
    const b = bounds(strokeOutline('pen', 2, buf, {}, 30));
    expect(b.x1).toBeLessThan(130);
  });
});
