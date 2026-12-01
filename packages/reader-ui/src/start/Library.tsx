import { useEffect, useState } from 'react';
import type { Book } from '@reader/core';
import { useRepos } from '../app-context';
import { lastOpened, useBookThumbs, useThumbFilter } from './book-thumbs';

/** How many recent books the Library lists (bounded: no virtualization needed). */
const RECENT = 50;

/** Recent books (§13.1 "Library page"): thumbnail, title, where the reader left off. */
export function Library({ onOpen }: { onOpen: (book: Book) => void }) {
  const repos = useRepos();
  const [books, setBooks] = useState<Book[] | null>(null);
  const thumbs = useBookThumbs(books);
  const filter = useThumbFilter();

  useEffect(() => {
    let cancelled = false;
    repos.books.recent(RECENT).then(
      (list) => {
        if (!cancelled) setBooks(list);
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (!cancelled) setBooks([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [repos]);

  if (books === null || books.length === 0) return null;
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
