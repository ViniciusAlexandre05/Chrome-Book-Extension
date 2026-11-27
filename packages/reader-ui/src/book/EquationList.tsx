import { useMemo, useState } from 'react';
import { searchLabels, type EquationEntry } from '@reader/core';
import { VirtualList } from './VirtualList';
import { usePageNumber } from './page-number-context';

const ROW = 30;

/** Equations sidebar tab (§13.2): every equation found, searchable, virtualized. */
export function EquationList({
  entries,
  complete,
  onSelect,
}: {
  entries: readonly EquationEntry[];
  complete: boolean;
  onSelect: (entry: EquationEntry) => void;
}) {
  const pageNo = usePageNumber();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => searchLabels(entries, query, Infinity), [entries, query]);
  return (
    <div className="equation-list">
      <input
        type="search"
        className="equation-list__search"
        aria-label="Find equation"
        placeholder="Find equation, e.g. 3.6"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      {shown.length === 0 ? (
        <p className="book-sidebar__empty">
          {entries.length === 0
            ? complete
              ? 'No numbered equations were found in this book.'
              : 'Looking for equations…'
            : 'No equation with that number.'}
        </p>
      ) : (
        <VirtualList
          items={shown}
          rowHeight={ROW}
          label="Equations"
          renderRow={(e) => (
            <button type="button" className="equation-list__row" onClick={() => onSelect(e)}>
              <span>({e.label})</span>
              <span className="equation-list__page">{pageNo(e.page)}</span>
            </button>
          )}
        />
      )}
    </div>
  );
}
