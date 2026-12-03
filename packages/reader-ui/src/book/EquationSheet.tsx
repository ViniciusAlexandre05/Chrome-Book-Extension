import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { EquationEntry } from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';
import { CropCanvas, cropCssSize } from './CropCanvas';
import { NoteField } from './NoteField';
import { NoteInk, type NoteInkProps } from '../ink/NoteInk';
import { usePageNumber } from './page-number-context';
import { IconButton } from '../controls/IconButton';
import { DragToNotebook } from '../split/DragToNotebook';

/** A drag past this many CSS px closes (down) or expands (up) the sheet. */
const SWIPE_PX = 64;
/** The sheet is never wider than this: a crop wider than a column reads badly. */
const MAX_SHEET_PX = 760;
/** Equations are enlarged to fill the sheet, up to this much (bigger only blurs the reading). */
const MAX_CROP_ZOOM = 2.5;

/**
 * Tablet equation window (§13.3, T2.2.1): tapping a reference opens the equation in a sheet at
 * the bottom, with its note. Swipe the handle down to close or up to expand; "Pin" turns it into a
 * floating card. Dragging moves only the DOM (transform), with no React state per pointer move.
 */
export function EquationSheet({
  entry,
  pageSize,
  scheduler,
  filter,
  filterKey,
  note,
  handwriting,
  onGoTo,
  onPin,
  onClose,
}: {
  entry: EquationEntry;
  pageSize: readonly [number, number];
  scheduler: RenderScheduler;
  filter: string;
  filterKey: string;
  note: { initial: string; onChange: (text: string) => void; onFlush: () => void } | null;
  /** The note's handwriting (T2.3.2); null until the book's notes are loaded. */
  handwriting: Omit<NoteInkProps, 'label'> | null;
  onGoTo: () => void;
  onPin: () => void;
  onClose: () => void;
}) {
  const pageNo = usePageNumber();
  const el = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const width = Math.min(window.innerWidth, MAX_SHEET_PX);
  // Fill the sheet's width: on a tablet an equation at page size is small to read at arm's length.
  const zoom = Math.max(1, Math.min(MAX_CROP_ZOOM, (width - 32) / cropCssSize(entry).width));

  function swipe(e: ReactPointerEvent<HTMLElement>) {
    if ((e.target as HTMLElement).closest('button')) return;
    const node = el.current;
    if (!node) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    let dy = 0;
    node.dataset.dragging = '';
    const move = (ev: PointerEvent) => {
      dy = ev.clientY - startY;
      // Follows the finger downwards; upwards only a little (it expands on release).
      node.style.transform = `translateY(${dy > 0 ? dy : dy / 4}px)`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      delete node.dataset.dragging;
      node.style.transform = '';
      if (dy > SWIPE_PX) {
        if (expanded) setExpanded(false);
        else onClose();
      } else if (dy < -SWIPE_PX) {
        setExpanded(true);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  return (
    <div
      ref={el}
      className="eq-sheet"
      data-expanded={expanded ? '' : undefined}
      role="dialog"
      aria-label={`Equation (${entry.label})`}
      style={{ width }}
    >
      <div className="eq-sheet__bar" onPointerDown={swipe}>
        <span className="eq-sheet__handle" aria-hidden="true" />
        <span className="eq-sheet__title">
          ({entry.label}) · {pageNo(entry.page)}
        </span>
        <IconButton
          className="tool-button eq-icon-button"
          icon="go-to"
          label="Go to"
          hint="Go to the equation"
          onClick={onGoTo}
        />
        <DragToNotebook entry={entry} />
        <IconButton
          className="tool-button eq-icon-button"
          icon="pin"
          label="Pin"
          hint="Pin as a window"
          onClick={onPin}
        />
        <IconButton
          className="tool-button eq-icon-button"
          icon={expanded ? 'chevron-down' : 'chevron-up'}
          label={expanded ? 'Collapse equation' : 'Expand equation'}
          hint={expanded ? 'Smaller' : 'Larger'}
          aria-pressed={expanded}
          onClick={() => setExpanded((x) => !x)}
        />
        <IconButton
          className="tool-button eq-icon-button"
          icon="close"
          label={`Close equation (${entry.label})`}
          hint="Close"
          onClick={onClose}
        />
      </div>
      <div className="eq-sheet__body">
        <CropCanvas
          entry={entry}
          pageSize={pageSize}
          scheduler={scheduler}
          filter={filter}
          filterKey={filterKey}
          maxWidth={width - 32}
          zoom={zoom}
        />
        {note && (
          <NoteField
            label={entry.label}
            initial={note.initial}
            onChange={note.onChange}
            onFlush={note.onFlush}
          />
        )}
        {handwriting && <NoteInk label={entry.label} {...handwriting} />}
      </div>
    </div>
  );
}
