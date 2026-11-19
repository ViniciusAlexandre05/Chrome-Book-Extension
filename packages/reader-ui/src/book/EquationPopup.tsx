import { useEffect, useRef } from 'react';
import { CROP_CSS_SCALE, PRIORITY, cropRequest, type EquationEntry } from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';

/**
 * Hover preview of an equation (§13.2, T1.3.1): its crop, rendered from the shared cache (usually
 * prefetched before the hover), drawn through the theme filter. Pinned windows come with T1.3.2.
 */
export function EquationPopup({
  entry,
  pageSize,
  scheduler,
  filter,
  anchor,
  onPointerEnter,
  onPointerLeave,
}: {
  entry: EquationEntry;
  pageSize: readonly [number, number];
  scheduler: RenderScheduler;
  /** Canvas filter of the reading theme (page colors). */
  filter: string;
  /** The hovered link, client coordinates. */
  anchor: { left: number; top: number; bottom: number };
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const crop = cropRequest(entry, pageSize[0], pageSize[1], window.devicePixelRatio);
  const cssScale = crop.scale / CROP_CSS_SCALE; // device px per CSS px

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
      // bench/: from the end of the hover delay to the equation on screen (§10.2: ≤ 100 ms).
      performance.mark('eq-popup-visible');
    };
    draw();
    if (drawn) return;
    const off = scheduler.onReady((page) => {
      if (page === crop.page) draw();
    });
    scheduler.setExtra('popup', [
      { page: crop.page, width: crop.width, clip: crop.clip, priority: PRIORITY.visible },
    ]);
    return () => {
      off();
      scheduler.setExtra('popup', []);
    };
    // The crop is fully determined by these values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    scheduler,
    filter,
    crop.page,
    crop.width,
    crop.clip.x,
    crop.clip.y,
    crop.clip.width,
    crop.clip.height,
  ]);

  const width = crop.clip.width / cssScale;
  const height = crop.clip.height / cssScale;
  // Below the link, kept inside the window (moved above when there's no room below).
  const maxW = window.innerWidth - 16;
  const shownW = Math.min(width, maxW);
  const shownH = height * (shownW / width);
  const left = Math.min(Math.max(8, anchor.left), window.innerWidth - shownW - 8);
  const below = anchor.bottom + 6;
  const top =
    below + shownH + 40 < window.innerHeight ? below : Math.max(8, anchor.top - shownH - 46);
  return (
    <div
      className="eq-popup"
      role="tooltip"
      style={{ left, top, width: shownW }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <canvas ref={canvas} className="eq-popup__crop" style={{ width: shownW, height: shownH }} />
      <div className="eq-popup__caption">
        ({entry.label}) · p. {entry.page + 1}
      </div>
    </div>
  );
}
