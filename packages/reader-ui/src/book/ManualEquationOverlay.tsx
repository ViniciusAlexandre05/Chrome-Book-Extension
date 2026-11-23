import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { boxFromDrag, parseLabelInput, type Rect } from '@reader/core';

interface ClientRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * "Add equation manually" (PLAN.md §3.4 "Missing equation", T1.3.3): drag a box around the
 * equation on the page, then type its label. The rubber band moves imperatively.
 */
export function ManualEquationOverlay({
  pages,
  pageRect,
  pageSize,
  onScroll,
  onAdd,
  onCancel,
}: {
  /** Pages that may be on screen (around the view's center). */
  pages: () => readonly number[];
  /** Where a whole page is on screen, client px. */
  pageRect: (page: number) => ClientRect;
  pageSize: (page: number) => readonly [number, number] | undefined;
  /** Wheel over the overlay still scrolls the book. */
  onScroll: (dx: number, dy: number) => void;
  onAdd: (label: string, page: number, bbox: Rect) => void;
  onCancel: () => void;
}) {
  const band = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<{ page: number; bbox: Rect; at: ClientRect } | null>(null);
  const [label, setLabel] = useState('');
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  useEffect(() => {
    if (picked) input.current?.focus();
  }, [picked]);

  /** The page under a client point, and the point in its page space (points). */
  function hit(x: number, y: number): { page: number; pt: [number, number] } | null {
    for (const page of pages()) {
      const r = pageRect(page);
      const size = pageSize(page);
      if (!size || x < r.left || x > r.left + r.width || y < r.top || y > r.top + r.height) {
        continue;
      }
      return {
        page,
        pt: [((x - r.left) / r.width) * size[0], ((y - r.top) / r.height) * size[1]],
      };
    }
    return null;
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || picked) return;
    const start = hit(e.clientX, e.clientY);
    if (!start) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let x1 = x0;
    let y1 = y0;
    const draw = () => {
      const el = band.current;
      if (!el) return;
      el.hidden = false;
      el.style.transform = `translate(${Math.min(x0, x1)}px, ${Math.min(y0, y1)}px)`;
      el.style.width = `${Math.abs(x1 - x0)}px`;
      el.style.height = `${Math.abs(y1 - y0)}px`;
    };
    const move = (ev: PointerEvent) => {
      x1 = ev.clientX;
      y1 = ev.clientY;
      draw();
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      const size = pageSize(start.page);
      const r = pageRect(start.page);
      if (!size) return;
      const end: [number, number] = [
        ((x1 - r.left) / r.width) * size[0],
        ((y1 - r.top) / r.height) * size[1],
      ];
      const bbox = boxFromDrag(start.pt, end, size[0], size[1]);
      if (!bbox) {
        if (band.current) band.current.hidden = true;
        return;
      }
      setPicked({
        page: start.page,
        bbox,
        at: {
          left: Math.min(x0, x1),
          top: Math.min(y0, y1),
          width: Math.abs(x1 - x0),
          height: Math.abs(y1 - y0),
        },
      });
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const submit = () => {
    const parsed = parseLabelInput(label);
    if (!parsed || !picked) {
      setInvalid(true);
      return;
    }
    onAdd(parsed, picked.page, picked.bbox);
  };

  const formTop = picked
    ? Math.min(picked.at.top + picked.at.height + 8, window.innerHeight - 64)
    : 0;
  return (
    <div
      className="manual-eq"
      role="dialog"
      aria-label="Add equation"
      onPointerDown={onPointerDown}
      onWheel={(e) => {
        if (!picked) onScroll(e.deltaX, e.deltaY);
      }}
    >
      <p className="manual-eq__hint">
        {picked
          ? 'Type the equation’s number.'
          : 'Drag a box around the equation, label included. Esc cancels.'}
      </p>
      <div ref={band} className="manual-eq__band" hidden />
      {picked && (
        <form
          className="manual-eq__form"
          style={{ left: Math.max(8, picked.at.left), top: formTop }}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <label>
            Label{' '}
            <input
              ref={input}
              value={label}
              placeholder="3.6"
              aria-invalid={invalid}
              aria-describedby={invalid ? 'manual-eq-error' : undefined}
              onChange={(e) => {
                setLabel(e.currentTarget.value);
                setInvalid(false);
              }}
            />
          </label>
          <button type="submit">Add</button>
          <button
            type="button"
            onClick={() => {
              setPicked(null);
              setLabel('');
              if (band.current) band.current.hidden = true;
            }}
          >
            Redraw
          </button>
          {invalid && (
            <span id="manual-eq-error" className="manual-eq__error" role="alert">
              Use a number like 3.6 or (A.2).
            </span>
          )}
        </form>
      )}
    </div>
  );
}
