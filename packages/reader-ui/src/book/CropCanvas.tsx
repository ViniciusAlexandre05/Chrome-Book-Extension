import { useEffect, useId, useRef } from 'react';
import {
  CROP_CSS_SCALE,
  MAX_ZOOMED_CROP_DPR,
  PRIORITY,
  cropRequest,
  type EquationEntry,
} from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';

/**
 * An equation's crop (T1.3.1): taken from the shared render cache, or requested from it at
 * visible priority, and drawn through the reading theme's filter. Shown at its natural size
 * (1.5 CSS px/pt) times `zoom`, scaled down to `maxWidth` if needed. A zoom renders more pixels
 * (sharp), never stretches the bitmap.
 */
export function CropCanvas({
  entry,
  pageSize,
  scheduler,
  filter,
  filterKey,
  maxWidth,
  zoom = 1,
  onVisible,
}: {
  entry: EquationEntry;
  pageSize: readonly [number, number];
  scheduler: RenderScheduler;
  filter: string;
  /**
   * Changes when the theme's color matrix does: the filter is a constant url to one shared SVG
   * element, so a theme switch must be signalled separately to redraw.
   */
  filterKey: string;
  maxWidth: number;
  /** Shown this many times its natural size (the tablet sheet enlarges equations). */
  zoom?: number;
  onVisible?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const owner = useId();
  const crop =
    zoom > 1
      ? cropRequest(
          entry,
          pageSize[0],
          pageSize[1],
          window.devicePixelRatio * zoom,
          MAX_ZOOMED_CROP_DPR,
        )
      : cropRequest(entry, pageSize[0], pageSize[1], window.devicePixelRatio);
  const cssScale = crop.scale / (CROP_CSS_SCALE * zoom);
  const visible = useRef(onVisible);
  visible.current = onVisible;

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let drawn = false;
    const draw = () => {
      if (drawn) return;
      const bitmap = scheduler.exact(crop.page, crop.width, crop.clip);
      const ctx = c.getContext('2d', { alpha: false });
      if (!bitmap || !ctx) return;
      c.width = bitmap.width;
      c.height = bitmap.height;
      ctx.filter = filter;
      ctx.drawImage(bitmap, 0, 0);
      ctx.filter = 'none';
      drawn = true;
      visible.current?.();
    };
    draw();
    if (drawn) return;
    const off = scheduler.onReady((page) => {
      if (page === crop.page) draw();
    });
    scheduler.setExtra(owner, [
      { page: crop.page, width: crop.width, clip: crop.clip, priority: PRIORITY.visible },
    ]);
    return () => {
      off();
      scheduler.setExtra(owner, []);
    };
    // The crop is fully determined by these values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    scheduler,
    filter,
    filterKey,
    owner,
    crop.page,
    crop.width,
    crop.clip.x,
    crop.clip.y,
    crop.clip.width,
    crop.clip.height,
  ]);

  const width = crop.clip.width / cssScale;
  const height = crop.clip.height / cssScale;
  const shownW = Math.min(width, maxWidth);
  return (
    <canvas
      ref={canvas}
      className="eq-crop"
      style={{ width: shownW, height: height * (shownW / width) }}
    />
  );
}

/** CSS size of an equation's crop at its natural scale (for sizing windows). */
export function cropCssSize(entry: EquationEntry): { width: number; height: number } {
  const [x0, y0, x1, y1] = entry.bbox;
  return { width: (x1 - x0 + 8) * CROP_CSS_SCALE, height: (y1 - y0 + 8) * CROP_CSS_SCALE };
}
