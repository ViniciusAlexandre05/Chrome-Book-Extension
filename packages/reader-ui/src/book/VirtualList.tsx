import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Rows rendered above and below the visible ones. */
const OVERSCAN = 6;

/**
 * A list of fixed-height rows that renders only the visible ones (CLAUDE.md: virtualize what
 * scales with the book, e.g. thousands of equations). It re-renders only when the first visible
 * row changes, never per scrolled pixel.
 */
export function VirtualList<T>({
  items,
  rowHeight,
  renderRow,
  label,
}: {
  items: readonly T[];
  /** CSS px. */
  rowHeight: number;
  renderRow: (item: T, index: number) => ReactNode;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState(0);
  const [height, setHeight] = useState(400);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight);
    measure();
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setFirst(Math.floor(el.scrollTop / rowHeight)); // bails out when unchanged
      });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      el.removeEventListener('scroll', onScroll);
    };
  }, [rowHeight]);

  const start = Math.max(0, first - OVERSCAN);
  const end = Math.min(items.length, first + Math.ceil(height / rowHeight) + OVERSCAN);
  return (
    <div ref={box} className="virtual-list" role="list" aria-label={label}>
      <div style={{ height: items.length * rowHeight, position: 'relative' }}>
        {items.slice(start, end).map((item, i) => (
          <div
            key={start + i}
            role="listitem"
            className="virtual-list__row"
            style={{ transform: `translateY(${(start + i) * rowHeight}px)`, height: rowHeight }}
          >
            {renderRow(item, start + i)}
          </div>
        ))}
      </div>
    </div>
  );
}
