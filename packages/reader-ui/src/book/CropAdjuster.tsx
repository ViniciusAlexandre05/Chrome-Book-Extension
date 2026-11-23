import { useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  CROP_CSS_SCALE,
  cropRequest,
  dragEdge,
  type Edge,
  type EquationEntry,
  type Rect,
} from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';
import { CropCanvas } from './CropCanvas';

/** Page around the box shown while adjusting (points), so edges can grow outward. */
const CONTEXT = { x: 36, y: 24 };
const EDGES: Edge[] = ['left', 'top', 'right', 'bottom'];

/** CSS size of the adjuster for `entry` (for growing its window to fit). */
export function adjusterSize(
  entry: EquationEntry,
  pageSize: readonly [number, number],
): { width: number; height: number } {
  const r = contextRect(entry.bbox, pageSize);
  return { width: (r[2] - r[0] + 8) * CROP_CSS_SCALE, height: (r[3] - r[1] + 8) * CROP_CSS_SCALE };
}

function contextRect(bbox: Rect, [w, h]: readonly [number, number]): Rect {
  return [
    Math.max(0, bbox[0] - CONTEXT.x),
    Math.max(0, bbox[1] - CONTEXT.y),
    Math.min(w, bbox[2] + CONTEXT.x),
    Math.min(h, bbox[3] + CONTEXT.y),
  ];
}

/**
 * Crop adjust (PLAN.md §3.4 "Wrong crop", T1.3.3): the equation with some page around it and a
 * box with four edge handles. Edges move imperatively (no React state per pointer move); the box
 * is handed over on Save.
 */
export function CropAdjuster({
  entry,
  pageSize,
  scheduler,
  filter,
  filterKey,
  overridden,
  onSave,
  onReset,
  onCancel,
}: {
  entry: EquationEntry;
  pageSize: readonly [number, number];
  scheduler: RenderScheduler;
  filter: string;
  filterKey: string;
  /** The crop is already a saved override (Reset is offered). */
  overridden: boolean;
  onSave: (bbox: Rect) => void;
  onReset: () => void;
  onCancel: () => void;
}) {
  // The context region is fixed when adjusting starts, so the view doesn't move under the drag.
  const region = useRef<Rect | null>(null);
  region.current ??= contextRect(entry.bbox, pageSize);
  const shown: EquationEntry = { ...entry, bbox: region.current };
  const req = cropRequest(shown, pageSize[0], pageSize[1], window.devicePixelRatio);
  const origin = { x: req.clip.x / req.scale, y: req.clip.y / req.scale };
  const bbox = useRef<Rect>([...entry.bbox]);
  const boxEl = useRef<HTMLDivElement>(null);

  const place = (b: Rect) => {
    const el = boxEl.current;
    if (!el) return;
    el.style.left = `${(b[0] - origin.x) * CROP_CSS_SCALE}px`;
    el.style.top = `${(b[1] - origin.y) * CROP_CSS_SCALE}px`;
    el.style.width = `${(b[2] - b[0]) * CROP_CSS_SCALE}px`;
    el.style.height = `${(b[3] - b[1]) * CROP_CSS_SCALE}px`;
  };

  const startDrag = (edge: Edge) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation(); // not a window drag
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const start = bbox.current;
    const from = edge === 'left' || edge === 'right' ? e.clientX : e.clientY;
    const move = (ev: PointerEvent) => {
      const to = edge === 'left' || edge === 'right' ? ev.clientX : ev.clientY;
      bbox.current = dragEdge(start, edge, (to - from) / CROP_CSS_SCALE, pageSize[0], pageSize[1]);
      place(bbox.current);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  /** Arrow keys nudge the focused edge by 1 pt (Shift: 5 pt). */
  const onKey = (edge: Edge) => (e: KeyboardEvent<HTMLElement>) => {
    const step = e.shiftKey ? 5 : 1;
    const horizontal = edge === 'left' || edge === 'right';
    const delta =
      (horizontal && e.key === 'ArrowLeft') || (!horizontal && e.key === 'ArrowUp')
        ? -step
        : (horizontal && e.key === 'ArrowRight') || (!horizontal && e.key === 'ArrowDown')
          ? step
          : 0;
    if (!delta) return;
    e.preventDefault();
    bbox.current = dragEdge(bbox.current, edge, delta, pageSize[0], pageSize[1]);
    place(bbox.current);
  };

  const b = entry.bbox;
  return (
    <div
      className="crop-adjust"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault(); // cancels adjusting, doesn't close the window
          onCancel();
        } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') {
          e.preventDefault();
          onSave(bbox.current);
        }
      }}
    >
      <div className="crop-adjust__stage">
        <CropCanvas
          entry={shown}
          pageSize={pageSize}
          scheduler={scheduler}
          filter={filter}
          filterKey={filterKey}
          maxWidth={Infinity}
        />
        <div
          ref={boxEl}
          className="crop-adjust__box"
          style={{
            left: (b[0] - origin.x) * CROP_CSS_SCALE,
            top: (b[1] - origin.y) * CROP_CSS_SCALE,
            width: (b[2] - b[0]) * CROP_CSS_SCALE,
            height: (b[3] - b[1]) * CROP_CSS_SCALE,
          }}
        >
          {EDGES.map((edge) => (
            <div
              key={edge}
              className={`crop-adjust__edge crop-adjust__edge--${edge}`}
              role="slider"
              tabIndex={0}
              aria-label={`${edge} edge`}
              aria-valuenow={Math.round(bbox.current[EDGES.indexOf(edge)] ?? 0)}
              onPointerDown={startDrag(edge)}
              onKeyDown={onKey(edge)}
            />
          ))}
        </div>
      </div>
      <div className="crop-adjust__actions">
        <button type="button" onClick={() => onSave(bbox.current)}>
          Save crop
        </button>
        {overridden && (
          <button type="button" onClick={onReset}>
            Reset
          </button>
        )}
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
