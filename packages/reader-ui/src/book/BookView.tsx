import { useEffect, useRef, useState } from 'react';
import { themePageRecolor } from '@reader/core';
import { useRepos, useTheme } from '../app-context';
import { createPdfRenderBackend } from '../pdf/pdf-render-backend';
import { RenderScheduler } from '../render/render-scheduler';
import { SHORTCUTS, isTypingTarget, matchesShortcut } from '../shortcuts';
import { pageColorsFilter } from '../theme/page-colors-filter';
import { PageScroller } from '../viewer/page-scroller';
import type { BookSession } from './open-book';
import { PageNumberBox, type PageNumberBoxHandle } from './PageNumberBox';
import { PositionJournal, browserJournalStore } from './position-journal';
import { PositionSaver } from './position-saver';

const GO_TO_PAGE = SHORTCUTS.find((s) => s.id === 'go-to-page');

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
  const repos = useRepos();
  const pagesRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<PageScroller | null>(null);
  const pageBox = useRef<PageNumberBoxHandle>(null);
  const [error, setError] = useState<string | null>(null);
  // The filter at creation time; later theme changes go through setFilter (no re-creation).
  const filter = pageColorsFilter(themePageRecolor(theme, originalColors));
  const initialFilter = useRef(filter);

  useEffect(() => {
    const container = pagesRef.current;
    if (!container) return;
    const bookId = session.book.id;
    const scheduler = new RenderScheduler(createPdfRenderBackend(session.doc), cacheBytes);
    scheduler.onError = (err) => {
      if (import.meta.env.DEV) console.error(err);
      setError('Some pages couldn’t be displayed.');
    };
    const journal = new PositionJournal(browserJournalStore());
    // A journal entry means the last IndexedDB save was cut off by unload: it is the newest.
    const journaled = journal.read(bookId);
    const startPosition = journaled ?? session.book.lastPosition;
    const saver = new PositionSaver(
      async (lastPosition) => {
        await repos.books.update(bookId, { lastPosition });
        journal.clear(bookId, lastPosition);
      },
      session.book.lastPosition,
      (err) => {
        if (import.meta.env.DEV) console.error(err);
      },
    );
    const scroller = new PageScroller(container, {
      sizes: session.pageSizes(),
      scheduler,
      filter: initialFilter.current,
      initialPosition: startPosition,
      onPosition: (pos) => saver.update(pos),
      onPageChange: (page) => pageBox.current?.setPage(page),
      onFirstPaint: () => {
        if (performance.getEntriesByName('first-page-rendered', 'mark').length === 0) {
          performance.mark('first-page-rendered');
        }
      },
    });
    scrollerRef.current = scroller;
    // Keyboard scrolling (arrows, PgUp/PgDn, Space, Home/End) is native on the focused list.
    container.focus({ preventScroll: true });

    if (journaled) saver.update(journaled); // persist what the journal recovered

    // Never lose the place: when the tab is hidden or the page goes away, journal it
    // synchronously (survives unload), then save to IndexedDB.
    const flushNow = () => {
      const pos = scroller.position();
      journal.write(bookId, pos);
      saver.update(pos);
      void saver.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);

    const unsubscribe = session.onPageSizes((sizes) => scroller.setSizes(sizes));
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribe();
      flushNow();
      scroller.destroy();
      scheduler.destroy();
      scrollerRef.current = null;
    };
    // The cache budget is fixed for a session; a change applies on the next open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, repos]);

  useEffect(() => {
    scrollerRef.current?.setFilter(filter);
  }, [filter]);

  // `g`: go to page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || !GO_TO_PAGE || !matchesShortcut(e, GO_TO_PAGE)) return;
      e.preventDefault();
      pageBox.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <main className="book-view" aria-label={session.book.title}>
      <header className="book-view__bar">
        <h1>{session.book.title}</h1>
        <PageNumberBox
          ref={pageBox}
          pageCount={session.pageCount}
          onGoTo={(page) => scrollerRef.current?.scrollToPosition({ page, pageOffset: 0 })}
          onDone={() => pagesRef.current?.focus({ preventScroll: true })}
        />
        {error && <span role="status">{error}</span>}
      </header>
      <div
        ref={pagesRef}
        className="book-view__pages page-scroller"
        tabIndex={0}
        aria-label="Pages"
      />
    </main>
  );
}
