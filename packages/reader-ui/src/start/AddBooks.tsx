import { useEffect, useState } from 'react';
import type { Book } from '@reader/core';
import { useRepos } from '../app-context';

/** Library books to add to the folder (those not in it yet), several at once. */
export function AddBooks({
  exclude,
  onAdd,
  onCancel,
}: {
  exclude: ReadonlySet<string>;
  onAdd: (ids: string[]) => void;
  onCancel: () => void;
}) {
  const repos = useRepos();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    repos.books.recent(500).then(
      (list) => {
        if (!cancelled) setBooks(list.filter((b) => !exclude.has(b.id)));
      },
      () => {
        if (!cancelled) setBooks([]);
      },
    );
    return () => {
      cancelled = true;
    };
    // Loaded once per opening of the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repos]);
  return (
    <div
      className="folder-form"
      role="dialog"
      aria-labelledby="add-books-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <h3 id="add-books-title">Add books from library</h3>
      {books === null ? null : books.length === 0 ? (
        <p>Every book in your library is already here.</p>
      ) : (
        <ul className="add-books">
          {books.map((b) => (
            <li key={b.id}>
              <label>
                <input
                  type="checkbox"
                  checked={chosen.has(b.id)}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.currentTarget.checked) next.add(b.id);
                    else next.delete(b.id);
                    setChosen(next);
                  }}
                />
                {b.title}
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="folder-form__actions">
        <button type="button" disabled={chosen.size === 0} onClick={() => onAdd([...chosen])}>
          {chosen.size > 1 ? `Add ${chosen.size} books` : 'Add'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
