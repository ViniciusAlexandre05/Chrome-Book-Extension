import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { MIN_WINDOW, type EquationEntry, type EquationWindowState } from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';
import { CropCanvas } from './CropCanvas';

/**
 * A pinned equation window (§13.2, T1.3.2): drag by the title bar, resize from the corner,
 * click to bring to front. During a drag only the DOM moves; the new position is committed once
 * at the end (no React state per pointer move).
 */
export function EquationWindow({
  win,
  entry,
  pageSize,
  scheduler,
  filter,
  filterKey,
  onRaise,
  onMove,
  onResize,
  onClose,
  onGoTo,
}: {
  win: EquationWindowState;
  entry: EquationEntry | null;
  pageSize: readonly [number, number];
  scheduler: RenderScheduler;
  filter: string;
  filterKey: string;
  onRaise: () => void;
  onMove: (x: number, y: number) => void;
  onResize: (width: number, height: number) => void;
  onClose: () => void;
  onGoTo: () => void;
}) {
  const el = useRef<HTMLDivElement>(null);

  const drag =
    (mode: 'move' | 'resize') =>
    (e: ReactPointerEvent<HTMLElement>): void => {
      if (e.button !== 0) return;
      const target = e.currentTarget;
      if (mode === 'move' && (e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      target.setPointerCapture(e.pointerId);
      const start = { x: e.clientX, y: e.clientY };
      let last = { x: win.x, y: win.y, w: win.width, h: win.height };
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - start.x;
        const dy = ev.clientY - start.y;
        const node = el.current;
        if (!node) return;
        if (mode === 'move') {
          last = { ...last, x: win.x + dx, y: win.y + dy };
          node.style.transform = `translate(${last.x}px, ${last.y}px)`;
        } else {
          last = {
            ...last,
            w: Math.max(MIN_WINDOW.width, win.width + dx),
            h: Math.max(MIN_WINDOW.height, win.height + dy),
          };
          node.style.width = `${last.w}px`;
          node.style.height = `${last.h}px`;
        }
      };
      const up = () => {
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', up);
        target.removeEventListener('pointercancel', up);
        if (mode === 'move') onMove(last.x, last.y);
        else onResize(last.w, last.h);
      };
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', up);
      target.addEventListener('pointercancel', up);
    };

  return (
    <div
      ref={el}
      className="eq-window"
      role="dialog"
      aria-label={`Equation (${win.label})`}
      style={{
        transform: `translate(${win.x}px, ${win.y}px)`,
        width: win.width,
        height: win.height,
        zIndex: win.z, // within .eq-windows (one stacking layer above pages)
      }}
      onPointerDown={onRaise}
    >
      <div className="eq-window__bar" onPointerDown={drag('move')}>
        <span className="eq-window__title">
          ({win.label}){entry ? ` · p. ${entry.page + 1}` : ''}
        </span>
        <button type="button" onClick={onGoTo} disabled={!entry}>
          Go to
        </button>
        <button type="button" aria-label={`Close equation (${win.label})`} onClick={onClose}>
          ×
        </button>
      </div>
      <div className="eq-window__body">
        {entry ? (
          <CropCanvas
            entry={entry}
            pageSize={pageSize}
            scheduler={scheduler}
            filter={filter}
            filterKey={filterKey}
            maxWidth={win.width - 16}
          />
        ) : (
          <p className="eq-window__missing">This equation isn’t in the index (yet).</p>
        )}
      </div>
      <div className="eq-window__resize" aria-hidden="true" onPointerDown={drag('resize')} />
    </div>
  );
}
