/** Ink tools that leave strokes (the eraser removes them, §5.3). */
export type InkTool = 'pen' | 'highlighter';

/** Floats per point in `InkStroke.points`: x, y (page points), pressure (0–1). */
export const POINT_STRIDE = 3;

/**
 * One finished stroke in page space (§5.1). Points are a flat `[x, y, pressure, …]` array:
 * a page can hold thousands of strokes, and typed arrays keep them compact and GC-cheap.
 */
export interface InkStroke {
  tool: InkTool;
  /** Theme ink palette slot, never a color (§10.1). */
  slot: number;
  /** Nominal width in page points. */
  width: number;
  points: Float32Array;
}
