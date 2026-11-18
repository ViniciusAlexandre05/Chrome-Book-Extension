import { useEffect, useRef, useState } from 'react';
import { themePageRecolor } from '@reader/core';
import { useTheme } from '../app-context';
import { createPdfPageSource } from '../pdf/pdf-page-source';
import { pageColorsFilter } from '../theme/page-colors-filter';
import { PageScroller } from '../viewer/page-scroller';
import type { BookSession } from './open-book';

/**
 * The open book: a header and the virtualized page list. The scroller is imperative and owned by
 * a ref; React only creates and destroys it (and passes theme changes), never per frame.
 */
export function BookView({
  session,
  originalColors,
}: {
  session: BookSession;
  originalColors: boolean;
}) {
  const theme = useTheme();
  const pagesRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<PageScroller | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The filter at creation time; later theme changes go through setFilter (no re-creation).
  const filter = pageColorsFilter(themePageRecolor(theme, originalColors));
  const initialFilter = useRef(filter);

  useEffect(() => {
    const container = pagesRef.current;
    if (!container) return;
    const scroller = new PageScroller(container, {
      sizes: session.pageSizes(),
      source: createPdfPageSource(session.doc),
      filter: initialFilter.current,
      onFirstPaint: () => {
        if (performance.getEntriesByName('first-page-rendered', 'mark').length === 0) {
          performance.mark('first-page-rendered');
        }
      },
      onError: (err) => {
        if (import.meta.env.DEV) console.error(err);
        setError('Some pages couldn’t be displayed.');
      },
    });
    scrollerRef.current = scroller;
    const unsubscribe = session.onPageSizes((sizes) => scroller.setSizes(sizes));
    return () => {
      unsubscribe();
      scroller.destroy();
      scrollerRef.current = null;
    };
  }, [session]);

  useEffect(() => {
    scrollerRef.current?.setFilter(filter);
  }, [filter]);

  return (
    <main className="book-view" aria-label={session.book.title}>
      <header className="book-view__bar">
        <h1>{session.book.title}</h1>
        <span>{session.pageCount} pages</span>
        {error && <span role="status">{error}</span>}
      </header>
      <div ref={pagesRef} className="book-view__pages page-scroller" tabIndex={0} />
    </main>
  );
}
