import { strokeOutline, type InkTool, type Stroke, type Theme } from '@reader/core';

/** Ink colors of the active theme (§10.1: strokes store slots, the theme gives colors). */
export interface InkPalette {
  ink: readonly string[];
  highlight: readonly string[];
  /** Highlighter blend: `multiply` on light pages, `screen` on dark ones. */
  blend: 'multiply' | 'screen';
}

export function inkPalette(theme: Theme): InkPalette {
  return { ink: theme.ink, highlight: theme.highlight, blend: theme.dark ? 'screen' : 'multiply' };
}

export function strokeColor(palette: InkPalette, tool: InkTool, slot: number): string {
  const list = tool === 'pen' ? palette.ink : palette.highlight;
  return list[slot] ?? list[0] ?? 'currentColor';
}

/** Page space → canvas pixels: `x * scale + dx`. */
export interface InkTransform {
  scale: number;
  dx: number;
  dy: number;
}

/**
 * A closed, smoothed path through an outline polygon (quadratic curves through the midpoints of
 * its edges, the usual perfect-freehand rendering).
 */
export function outlinePath(outline: Float32Array): Path2D {
  const path = new Path2D();
  const n = outline.length / 2;
  if (n < 2) return path;
  const x = (i: number) => outline[(i % n) * 2] ?? 0;
  const y = (i: number) => outline[(i % n) * 2 + 1] ?? 0;
  path.moveTo((x(0) + x(1)) / 2, (y(0) + y(1)) / 2);
  for (let i = 1; i <= n; i++) {
    path.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2);
  }
  path.closePath();
  return path;
}

/**
 * Outlines cost ~20–50 µs a stroke; a page with hundreds would make the frame that shows it
 * long. Paths are cached per stroke (strokes are immutable) and live as long as the page's
 * model is loaded (§5.1 memory scales with what's on screen).
 */
const paths = new WeakMap<Stroke, { curve: number; path: Path2D }>();

export function strokePath(stroke: Stroke, pressureCurve: number): Path2D {
  const hit = paths.get(stroke);
  if (hit && hit.curve === pressureCurve) return hit.path;
  const path = outlinePath(
    strokeOutline(stroke.tool, stroke.width, stroke.points, { pressureCurve }),
  );
  paths.set(stroke, { curve: pressureCurve, path });
  return path;
}

/**
 * Paints strokes onto a page canvas (over the page image). A full repaint passes all strokes:
 * highlighters go first so pen ink stays crisp on top; strokes added later are painted on top
 * in order (§5.2 "a new stroke is just drawn on top").
 */
export function paintInk(
  ctx: CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  palette: InkPalette,
  pressureCurve: number,
  t: InkTransform,
  order: 'layered' | 'as-given' = 'layered',
): void {
  if (strokes.length === 0) return;
  ctx.save();
  ctx.setTransform(t.scale, 0, 0, t.scale, t.dx, t.dy);
  const one = (s: Stroke) => {
    ctx.globalCompositeOperation = s.tool === 'highlighter' ? palette.blend : 'source-over';
    ctx.fillStyle = strokeColor(palette, s.tool, s.slot);
    ctx.fill(strokePath(s, pressureCurve));
  };
  if (order === 'as-given') strokes.forEach(one);
  else {
    for (const s of strokes) if (s.tool === 'highlighter') one(s);
    for (const s of strokes) if (s.tool !== 'highlighter') one(s);
  }
  ctx.restore();
}
