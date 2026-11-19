import {
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

export type CropBox = [x0: number, y0: number, x1: number, y1: number];
type Edge = 'top' | 'right' | 'bottom' | 'left';
type Rect = { left: number; top: number; width: number; height: number };

/** Smallest crop, as a fraction of the page each way (matches the setting's validation). */
const MIN_SIZE = 0.2;
const NUDGE = 0.005;

/** `crop` with one edge moved to `value` (a page fraction), kept inside the page and ≥ MIN_SIZE. */
export function moveEdge(crop: CropBox, edge: Edge, value: number): CropBox {
  const [x0, y0, x1, y1] = crop;
  const v = Math.min(1, Math.max(0, value));
  switch (edge) {
    case 'left':
      return [Math.min(v, x1 - MIN_SIZE), y0, x1, y1];
    case 'right':
      return [x0, y0, Math.max(v, x0 + MIN_SIZE), y1];
    case 'top':
      return [x0, Math.min(v, y1 - MIN_SIZE), x1, y1];
    case 'bottom':
      return [x0, y0, x1, Math.max(v, y0 + MIN_SIZE)];
  }
}

/**
 * Manual trim (T1.1.7b): the current page uncropped, with a crop box whose four edges can be
 * dragged (or nudged with the arrow keys). One crop for the whole book. Dragging moves DOM
 * nodes directly; React only mounts and unmounts the editor.
 */
export function TrimEditor({
  initial,
  pageRect,
  onDone,
  onCancel,
}: {
  initial: CropBox;
  /** The whole page's on-screen rectangle (client coordinates). */
  pageRect: () => Rect;
  onDone: (crop: CropBox) => void;
  onCancel: () => void;
}) {
  const crop = useRef<CropBox>(initial);
  const box = useRef<HTMLDivElement>(null);
  const page = useRef<Rect>(pageRect());
  const doneButton = useRef<HTMLButtonElement>(null);

  const paint = () => {
    const el = box.current;
    if (!el) return;
    const p = page.current;
    const [x0, y0, x1, y1] = crop.current;
    el.style.left = `${p.left + x0 * p.width}px`;
    el.style.top = `${p.top + y0 * p.height}px`;
    el.style.width = `${(x1 - x0) * p.width}px`;
    el.style.height = `${(y1 - y0) * p.height}px`;
  };

  useEffect(() => {
    paint();
    doneButton.current?.focus();
    const onResize = () => {
      page.current = pageRect();
      paint();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter' && (e.target as HTMLElement | null)?.tagName !== 'BUTTON') {
        e.preventDefault();
        onDone(crop.current);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
    // Mount-only: the editor captures the page position when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startDrag = (edge: Edge) => (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const p = page.current;
      const value =
        edge === 'left' || edge === 'right'
          ? (ev.clientX - p.left) / p.width
          : (ev.clientY - p.top) / p.height;
      crop.current = moveEdge(crop.current, edge, value);
      paint();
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

  const nudge = (edge: Edge) => (e: ReactKeyboardEvent<HTMLElement>) => {
    const horizontal = edge === 'left' || edge === 'right';
    const delta =
      (horizontal && e.key === 'ArrowLeft') || (!horizontal && e.key === 'ArrowUp')
        ? -NUDGE
        : (horizontal && e.key === 'ArrowRight') || (!horizontal && e.key === 'ArrowDown')
          ? NUDGE
          : 0;
    if (!delta) return;
    e.preventDefault();
    const i = ({ left: 0, top: 1, right: 2, bottom: 3 } as const)[edge];
    crop.current = moveEdge(crop.current, edge, crop.current[i] + delta);
    paint();
  };

  return (
    <div className="trim-editor" role="dialog" aria-label="Adjust trim">
      <div ref={box} className="trim-editor__box">
        {(['top', 'right', 'bottom', 'left'] as const).map((edge) => (
          <button
            key={edge}
            type="button"
            className={`trim-editor__handle trim-editor__handle--${edge}`}
            aria-label={`Move ${edge} edge`}
            onPointerDown={startDrag(edge)}
            onKeyDown={nudge(edge)}
          />
        ))}
      </div>
      <div className="trim-editor__bar">
        <span>Drag the edges to the text. Applies to every page.</span>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button ref={doneButton} type="button" onClick={() => onDone(crop.current)}>
          Done
        </button>
      </div>
    </div>
  );
}
