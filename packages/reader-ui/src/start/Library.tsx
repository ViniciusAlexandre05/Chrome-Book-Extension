import { useEffect, useState } from 'react';
import { DEFAULT_PAGE_IMAGE, pageFilterSpec, themePageRecolor, type Book } from '@reader/core';
import { useRepos, useSettings, useTheme } from '../app-context';
import { pageColorsFilter } from '../theme/page-colors-filter';

/** How many recent books the Library lists (bounded: no virtualization needed). */
const RECENT = 50;

function lastOpened(ms: number): string {
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(ms).toLocaleDateString();
}

/** Recent books (§13.1 "Library page"): thumbnail, title, where the reader left off. */
export function Library({ onOpen }: { onOpen: (book: Book) => void }) {
  const repos = useRepos();
  const theme = useTheme();
  const settings = useSettings();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [thumbs, setThumbs] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    let cancelled = false;
    const urls = new Map<string, string>();
    repos.books.recent(RECENT).then(
      (list) => {
        if (cancelled) return;
        for (const b of list) {
          if (b.thumbnail) urls.set(b.id, URL.createObjectURL(b.thumbnail as Blob));
        }
        setBooks(list);
        setThumbs(urls);
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (!cancelled) setBooks([]);
      },
    );
    return () => {
      cancelled = true;
      for (const u of urls.values()) URL.revokeObjectURL(u);
    };
  }, [repos]);

  if (books === null || books.length === 0) return null;
  // Thumbnails are stored in the page's own colors; show them in the reading theme, like pages.
  // Thumbnails: the theme only (page-image adjustments are per book).
  const filter = pageColorsFilter(
    pageFilterSpec(themePageRecolor(theme, settings.theme.originalColors), DEFAULT_PAGE_IMAGE),
  );
  return (
    <section className="library" aria-labelledby="library-title">
      <h2 id="library-title">Recent books</h2>
      <ul className="library__list">
        {books.map((b) => {
          const page = (b.lastPosition?.page ?? 0) + 1;
          const thumb = thumbs.get(b.id);
          return (
            <li key={b.id}>
              <button type="button" className="library__book" onClick={() => onOpen(b)}>
                <span className="library__thumb" aria-hidden="true">
                  {thumb && <img src={thumb} alt="" style={{ filter }} />}
                </span>
                <span className="library__title">{b.title}</span>
                <span className="library__meta">
                  p. {page} of {b.pageCount} · {lastOpened(b.lastOpenedAt)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
