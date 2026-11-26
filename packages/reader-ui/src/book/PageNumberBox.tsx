import { forwardRef, useImperativeHandle, useRef } from 'react';

export interface PageNumberBoxHandle {
  /** Show the current page (0-based) unless the reader is typing in the box. */
  setPage(page: number): void;
  /** Focus and select the box (the `g` shortcut). */
  focus(): void;
}

/**
 * "12 / 408" page box. Its value is set imperatively as the reader scrolls (no React render per
 * page change); Enter jumps to the typed page, Esc restores the current one.
 */
export const PageNumberBox = forwardRef<
  PageNumberBoxHandle,
  { pageCount: number; onGoTo: (page: number) => void; onDone: () => void }
>(function PageNumberBox({ pageCount, onGoTo, onDone }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const current = useRef(0);

  useImperativeHandle(ref, () => ({
    setPage(page) {
      current.current = page;
      const el = input.current;
      if (el && document.activeElement !== el) el.value = String(page + 1);
    },
    focus() {
      input.current?.focus();
      input.current?.select();
    },
  }));

  const restore = () => {
    if (input.current) input.current.value = String(current.current + 1);
  };

  return (
    <label className="page-number">
      <span className="visually-hidden">Page</span>
      <input
        ref={input}
        aria-label="Page number"
        inputMode="numeric"
        defaultValue="1"
        size={Math.max(2, String(pageCount).length)}
        // As wide as the longest page number, so "12 / 1000" sits together.
        style={{ width: `${Math.max(2, String(pageCount).length) + 1}ch` }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const n = Number.parseInt(e.currentTarget.value, 10);
            if (Number.isFinite(n)) {
              const page = Math.min(pageCount, Math.max(1, n)) - 1;
              current.current = page;
              onGoTo(page);
            }
            restore();
            onDone();
          } else if (e.key === 'Escape') {
            restore();
            onDone();
          }
        }}
        onBlur={restore}
      />
      <span aria-hidden="true">/ {pageCount}</span>
    </label>
  );
});
