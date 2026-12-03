import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  clampSplitRatio,
  SPLIT_KEY_STEP,
  splitRatioAt,
  type Book,
  type Notebook,
} from '@reader/core';
import { NotebookView } from '../notebook/NotebookView';

export type SplitPane = 'book' | 'notebook';

/** A second tap on the divider within this long is a double tap (→ 50/50). */
const DOUBLE_TAP_MS = 350;
/** A divider press that moves less than this (CSS px) is a tap, not a drag. */
const TAP_SLOP_PX = 6;

const portraitQuery = '(orientation: portrait)';

function usePortrait(): boolean {
  const [portrait, setPortrait] = useState(() => window.matchMedia(portraitQuery).matches);
  useEffect(() => {
    const mq = window.matchMedia(portraitQuery);
    const on = () => setPortrait(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return portrait;
}

/**
 * A folder's book + notebook split screen (§9.3, T2.5.3): the book on the left (top in portrait),
 * the notebook on the right (bottom), a divider between them. Each pane has a picker to swap in
 * another of the folder's books or notebooks. Dragging the divider moves a guide line only; the
 * panes resize once, when it's let go (a relayout of the book per frame would blow the 16 ms
 * frame budget, §10.2). Double-tap the divider (or Enter on it) for 50/50.
 */
export function FolderSplitView({
  ratio,
  bookId,
  books,
  notebook,
  notebooks,
  bookPane,
  activePane,
  onRatio,
  onPickBook,
  onPickNotebook,
  onCloseNotebook,
}: {
  ratio: number;
  bookId: string;
  books: readonly Book[];
  notebook: Notebook;
  notebooks: readonly Notebook[];
  /** The book's view (BookView), built by the shell, which owns the book session. */
  bookPane: ReactNode;
  /** Which pane keyboard shortcuts go to: the one last touched or focused. */
  activePane: React.MutableRefObject<SplitPane>;
  onRatio: (ratio: number) => void;
  onPickBook: (book: Book) => void;
  onPickNotebook: (notebook: Notebook) => void;
  onCloseNotebook: () => void;
}) {
  const portrait = usePortrait();
  const root = useRef<HTMLDivElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const drag = useRef<{
    id: number;
    start: number;
    size: number;
    from: number;
    ratio: number;
    moved: boolean;
  } | null>(null);

  const along = (e: { clientX: number; clientY: number }) => (portrait ? e.clientY : e.clientX);

  function onDown(e: React.PointerEvent<HTMLDivElement>) {
    const el = root.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect(); // once per drag, not per move
    drag.current = {
      id: e.pointerId,
      start: portrait ? r.top : r.left,
      size: portrait ? r.height : r.width,
      from: along(e),
      ratio,
      moved: false,
    };
  }

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    if (Math.abs(along(e) - d.from) > TAP_SLOP_PX) d.moved = true;
    if (!d.moved) return;
    d.ratio = splitRatioAt(along(e), d.start, d.size);
    const g = guide.current;
    if (g) {
      // The guide is the only thing that moves while dragging (a transform, §4).
      g.style.display = 'block';
      g.style.transform = portrait
        ? `translateY(${d.ratio * d.size}px)`
        : `translateX(${d.ratio * d.size}px)`;
    }
  }

  function onUp(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (guide.current) guide.current.style.display = 'none';
    if (d.moved) {
      onRatio(d.ratio);
      lastTap.current = 0;
      return;
    }
    const now = e.timeStamp;
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      onRatio(0.5);
    } else lastTap.current = now;
  }

  function onKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const back = portrait ? 'ArrowUp' : 'ArrowLeft';
    const forward = portrait ? 'ArrowDown' : 'ArrowRight';
    if (e.key === back || e.key === forward) {
      e.preventDefault();
      onRatio(clampSplitRatio(ratio + (e.key === forward ? SPLIT_KEY_STEP : -SPLIT_KEY_STEP)));
    } else if (e.key === 'Enter' || e.key === 'Home') {
      e.preventDefault();
      onRatio(0.5);
    }
  }

  const track = (pane: SplitPane) => ({
    onPointerDownCapture: () => (activePane.current = pane),
    onFocusCapture: () => (activePane.current = pane),
  });

  return (
    <div
      ref={root}
      className="folder-split"
      data-orientation={portrait ? 'portrait' : 'landscape'}
      style={{ ['--split' as string]: String(ratio) }}
    >
      <div className="folder-split__pane" data-pane="book" {...track('book')}>
        <label className="folder-split__picker">
          <span aria-hidden="true">Book</span>
          <select
            aria-label="Choose the book"
            value={bookId}
            onChange={(e) => {
              const b = books.find((x) => x.id === e.target.value);
              if (b) onPickBook(b);
            }}
          >
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title || b.fileName}
              </option>
            ))}
          </select>
        </label>
        {bookPane}
      </div>
      <div
        className="folder-split__divider"
        role="separator"
        tabIndex={0}
        aria-label="Resize the book and notebook (double-tap for half and half)"
        aria-orientation={portrait ? 'horizontal' : 'vertical'}
        aria-valuemin={20}
        aria-valuemax={80}
        aria-valuenow={Math.round(ratio * 100)}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      />
      <div className="folder-split__pane" data-pane="notebook" {...track('notebook')}>
        <label className="folder-split__picker">
          <span aria-hidden="true">Notebook</span>
          <select
            aria-label="Choose the notebook"
            value={notebook.id}
            onChange={(e) => {
              const n = notebooks.find((x) => x.id === e.target.value);
              if (n) onPickNotebook(n);
            }}
          >
            {notebooks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </label>
        <NotebookView
          key={notebook.id}
          notebook={notebook}
          onClose={onCloseNotebook}
          embedded
          keysActive={() => activePane.current === 'notebook'}
        />
      </div>
      <div ref={guide} className="folder-split__guide" aria-hidden="true" />
    </div>
  );
}
