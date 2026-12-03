import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { MIN_WINDOW, type EquationEntry, type EquationWindowState, type Rect } from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';
import { CropCanvas } from './CropCanvas';
import { CropAdjuster, adjusterSize } from './CropAdjuster';
import { NoteField } from './NoteField';
import { NoteInk, type NoteInkProps } from '../ink/NoteInk';
import { NOTE_INK_HEIGHT, NOTE_INK_WIDTH } from '../ink/note-ink-pad';
import { usePageNumber } from './page-number-context';
import { IconButton } from '../controls/IconButton';
import { DragToNotebook } from '../split/DragToNotebook';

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
  overridden,
  onSaveCrop,
  onResetCrop,
  note,
  handwriting,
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
  /** This equation's crop is a saved override. */
  overridden: boolean;
  onSaveCrop: (bbox: Rect) => void;
  onResetCrop: () => void;
  /** The note field (T1.3.4); null until the book's notes are loaded. */
  note: { initial: string; onChange: (text: string) => void; onFlush: () => void } | null;
  /** The note's handwriting (T2.3.2); null until the book's notes are loaded. */
  handwriting: Omit<NoteInkProps, 'label'> | null;
}) {
  const pageNo = usePageNumber();
  const el = useRef<HTMLDivElement>(null);
  const [adjusting, setAdjusting] = useState(false);

  function startAdjust() {
    if (!entry) return;
    // Grow the window to show the whole adjuster (the stack clamps it to the viewport).
    const need = adjusterSize(entry, pageSize);
    const width = Math.max(win.width, need.width + 24);
    const height = Math.max(win.height, need.height + 92);
    if (width !== win.width || height !== win.height) onResize(width, height);
    // Growing right or down may push it off screen: slide it back in whole.
    const x = Math.max(0, Math.min(win.x, window.innerWidth - width - 8));
    const y = Math.max(0, Math.min(win.y, window.innerHeight - height - 8));
    if (x !== win.x || y !== win.y) onMove(x, y);
    setAdjusting(true);
  }

  /** Handwriting opened (T2.3.2): grow by the pad's height, staying on screen. */
  function growForHandwriting() {
    const pad = Math.round(((win.width - 16) * NOTE_INK_HEIGHT) / NOTE_INK_WIDTH) + 48;
    const height = Math.min(window.innerHeight - 16, win.height + pad);
    if (height > win.height) onResize(win.width, height);
    const y = Math.max(0, Math.min(win.y, window.innerHeight - height - 8));
    if (y !== win.y) onMove(win.x, y);
  }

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
          ({win.label}){entry ? ` · ${pageNo(entry.page)}` : ''}
        </span>
        <IconButton
          className="tool-button eq-icon-button"
          icon="go-to"
          label="Go to"
          hint="Go to the equation"
          onClick={onGoTo}
          disabled={!entry}
        />
        <DragToNotebook entry={entry} />
        <IconButton
          className="tool-button eq-icon-button"
          icon="crop"
          label="Adjust"
          hint="Adjust the crop"
          aria-pressed={adjusting}
          onClick={() => (adjusting ? setAdjusting(false) : startAdjust())}
          disabled={!entry}
        />
        <IconButton
          className="tool-button eq-icon-button"
          icon="close"
          label={`Close equation (${win.label})`}
          hint="Close"
          onClick={onClose}
        />
      </div>
      <div className="eq-window__body">
        {entry && adjusting ? (
          <CropAdjuster
            entry={entry}
            pageSize={pageSize}
            scheduler={scheduler}
            filter={filter}
            filterKey={filterKey}
            overridden={overridden}
            onSave={(bbox) => {
              setAdjusting(false);
              onSaveCrop(bbox);
            }}
            onReset={() => {
              setAdjusting(false);
              onResetCrop();
            }}
            onCancel={() => setAdjusting(false)}
          />
        ) : entry ? (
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
      {!adjusting && (note || handwriting) && (
        // Its own scroll area: a short window keeps the equation and scrolls the note (T2.3.2).
        <div className="eq-window__notes">
          {note && (
            <NoteField
              label={win.label}
              initial={note.initial}
              onChange={note.onChange}
              onFlush={note.onFlush}
            />
          )}
          {handwriting && (
            <NoteInk label={win.label} {...handwriting} onShow={growForHandwriting} />
          )}
        </div>
      )}
      <div className="eq-window__resize" aria-hidden="true" onPointerDown={drag('resize')} />
    </div>
  );
}
