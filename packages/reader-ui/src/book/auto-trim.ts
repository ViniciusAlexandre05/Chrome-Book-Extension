import { bookCrops, NO_CROP, type Crop } from '@reader/core';
import type { TrimMeasurer } from '../pdf/trim-measurer';
import type { RenderBackend } from '../render/render-scheduler';

/** Width of the measuring render: enough to see margins, cheap to render and scan. */
const MEASURE_WIDTH = 160;
/** Recompute crops after this many newly measured pages. */
const APPLY_EVERY = 8;
const SAVE_EVERY = 50;
/** Pause between pages so visible renders always win the PDF.js worker. */
const PAUSE_MS = 16;
/** Ignore crop refinements smaller than this (no layout jitter while measuring). */
const MIN_CHANGE = 0.005;

export type Crops = { even: Crop; odd: Crop };
export type ContentBoxes = Record<number, Crop | null>;

export interface AutoTrimDeps {
  backend: RenderBackend;
  measurer: TrimMeasurer;
  pageCount: number;
  /** Page to start from (the reader's current page): its chapter is cropped first. */
  startPage: number;
  /** Boxes measured in earlier sessions (`Book.contentBoxes`). */
  initial: ContentBoxes;
  save: (boxes: ContentBoxes) => Promise<void>;
  onCrops: (crops: Crops) => void;
  signal: AbortSignal;
}

function differs(a: Crops, b: Crops): boolean {
  const edge = (x: Crop, y: Crop) => x.some((v, i) => Math.abs(v - (y[i] ?? 0)) > MIN_CHANGE);
  return edge(a.even, b.even) || edge(a.odd, b.odd);
}

/** Pages ordered outward from `start`: start, start+1, start−1, start+2, … */
export function outwardOrder(start: number, count: number): number[] {
  const out: number[] = [];
  const s = Math.min(count - 1, Math.max(0, start));
  for (let d = 0; out.length < count; d++) {
    if (s + d < count) out.push(s + d);
    if (d > 0 && s - d >= 0) out.push(s - d);
  }
  return out;
}

/**
 * Measures page ink boxes in the background and reports book crops as they firm up (T1.1.7).
 * Resolves when every page is measured or `signal` aborts. Failures on a page are skipped.
 */
export async function runAutoTrim(deps: AutoTrimDeps): Promise<void> {
  const { backend, measurer, pageCount, signal } = deps;
  const boxes: ContentBoxes = { ...deps.initial };
  let applied: Crops = { even: NO_CROP, odd: NO_CROP };
  /** True when the crop on screen changed. */
  const apply = (): boolean => {
    const list = Array.from({ length: pageCount }, (_, i) => boxes[i]);
    const next = bookCrops(list);
    if (!differs(next, applied)) return false;
    applied = next;
    deps.onCrops(next);
    return true;
  };
  apply(); // cached boxes from earlier sessions apply at once

  let fresh = 0;
  let unsaved = 0;
  for (const page of outwardOrder(deps.startPage, pageCount)) {
    if (signal.aborted) return;
    if (page in boxes) continue;
    try {
      const bitmap = await backend.render(page, MEASURE_WIDTH, signal);
      boxes[page] = await measurer.measure(bitmap);
    } catch (err) {
      if (signal.aborted) return;
      if (import.meta.env.DEV) console.warn(`trim: page ${page} skipped`, err);
      continue;
    }
    fresh++;
    unsaved++;
    // A crop the user sees is saved with it, so reopening the book shows it at once (found in
    // T2.4.4: closing before the 50th page lost the boxes behind a crop already on screen).
    const changed = fresh % APPLY_EVERY === 0 && apply();
    if (changed || unsaved >= SAVE_EVERY) {
      unsaved = 0;
      await deps.save({ ...boxes });
    }
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  apply();
  if (unsaved > 0) await deps.save({ ...boxes });
}
