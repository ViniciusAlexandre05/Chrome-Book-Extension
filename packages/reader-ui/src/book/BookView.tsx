import { useEffect, useRef, useState } from 'react';
import { themePageRecolor } from '@reader/core';
import { useTheme } from '../app-context';
import { createPdfRenderBackend } from '../pdf/pdf-render-backend';
import { RenderScheduler } from '../render/render-scheduler';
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
  cacheBytes,
}: {
  session: BookSession;
  originalColors: boolean;
  /** Render cache budget (settings `memory.renderCacheMB`, or automatic by device). */
  cacheBytes: number;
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
    const scheduler = new RenderScheduler(createPdfRenderBackend(session.doc), cacheBytes);
    scheduler.onError = (err) => {
      if (import.meta.env.DEV) console.error(err);
      setError('Some pages couldn’t be displayed.');
    };
    const scroller = new PageScroller(container, {
      sizes: session.pageSizes(),
      scheduler,
      filter: initialFilter.current,
      onFirstPaint: () => {
        if (performance.getEntriesByName('first-page-rendered', 'mark').length === 0) {
          performance.mark('first-page-rendered');
        }
      },
    });
    scrollerRef.current = scroller;
    const unsubscribe = session.onPageSizes((sizes) => scroller.setSizes(sizes));
    return () => {
      unsubscribe();
      scroller.destroy();
      scheduler.destroy();
      scrollerRef.current = null;
    };
    // The cache budget is fixed for a session; a change applies on the next open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
