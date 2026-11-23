import { useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  PANE_COUNT,
  dividerFraction,
  dividers,
  gridTemplate,
  paneCells,
  type PaneLayout,
  type Split,
} from '@reader/core';

/**
 * The split-view area (T1.4.1): pane containers on a CSS grid, with draggable dividers. A drag
 * only restyles the grid (each pane's scroller follows through its ResizeObserver); the split is
 * committed once, on release.
 */
export function PaneGrid({
  layout,
  split,
  focused,
  paneRef,
  onFocusPane,
  onSplit,
}: {
  layout: PaneLayout;
  split: Split;
  focused: number;
  /** Pane `index`'s container, mounted (element) or unmounted (null). */
  paneRef: (index: number, el: HTMLDivElement | null) => void;
  onFocusPane: (index: number) => void;
  onSplit: (split: Split) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const cells = paneCells(layout);
  const many = PANE_COUNT[layout] > 1;
  const template = gridTemplate(layout, split);

  const applyTemplate = (s: Split) => {
    const el = grid.current;
    if (!el) return;
    const t = gridTemplate(layout, s);
    el.style.gridTemplateColumns = t.columns;
    el.style.gridTemplateRows = t.rows;
  };

  const drag = (axis: 'x' | 'y') => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !grid.current) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const box = grid.current.getBoundingClientRect();
    let current = split;
    const move = (ev: PointerEvent) => {
      current =
        axis === 'x'
          ? { ...current, x: dividerFraction(ev.clientX - box.left, box.width) }
          : { ...current, y: dividerFraction(ev.clientY - box.top, box.height) };
      applyTemplate(current);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      onSplit(current);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  /** Arrow keys move a focused divider by 2% (keyboard access). */
  const nudge = (axis: 'x' | 'y') => (e: KeyboardEvent<HTMLDivElement>) => {
    const back = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
    const fwd = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
    if (e.key !== back && e.key !== fwd) return;
    e.preventDefault();
    const box = grid.current?.getBoundingClientRect();
    if (!box) return;
    const total = axis === 'x' ? box.width : box.height;
    const now = split[axis] * total + (e.key === fwd ? 0.02 : -0.02) * total;
    onSplit({ ...split, [axis]: dividerFraction(now, total) });
  };

  return (
    <div
      ref={grid}
      className="pane-grid"
      style={{ gridTemplateColumns: template.columns, gridTemplateRows: template.rows }}
    >
      {cells.map((cell, i) => (
        <div
          key={i}
          ref={(el) => paneRef(i, el)}
          className={`book-view__pages page-scroller${many && i === focused ? ' page-scroller--focused' : ''}`}
          style={{ gridRow: cell.row, gridColumn: cell.col }}
          tabIndex={0}
          aria-label={many ? `Pages, pane ${i + 1}` : 'Pages'}
          onFocus={() => onFocusPane(i)}
          onPointerDown={() => onFocusPane(i)}
        />
      ))}
      {dividers(layout).map((axis) => (
        <div
          key={axis}
          className={`pane-grid__divider pane-grid__divider--${axis}`}
          role="separator"
          tabIndex={0}
          aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
          aria-label={axis === 'x' ? 'Resize panes left and right' : 'Resize panes top and bottom'}
          aria-valuenow={Math.round(split[axis] * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          style={
            axis === 'x'
              ? { gridColumn: 2, gridRow: '1 / -1' }
              : { gridRow: 2, gridColumn: '1 / -1' }
          }
          onPointerDown={drag(axis)}
          onKeyDown={nudge(axis)}
        />
      ))}
    </div>
  );
}
