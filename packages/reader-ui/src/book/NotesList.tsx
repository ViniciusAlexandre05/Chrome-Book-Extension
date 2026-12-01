import { useMemo, useState } from 'react';
import { noteExcerpt, sortNotes, type NoteOrder, type NoteRow } from '@reader/core';
import { VirtualList } from './VirtualList';
import { usePageNumber } from './page-number-context';

const ROW = 48;

/** Notes sidebar tab (T1.3.4): every equation note of the book, by label or most recent. */
export function NotesList({
  notes,
  pageOf,
  onSelect,
}: {
  notes: readonly NoteRow[];
  /** Page of a label's equation (0-based), if the index knows it. */
  pageOf: (label: string) => number | undefined;
  onSelect: (label: string) => void;
}) {
  const pageNo = usePageNumber();
  const [order, setOrder] = useState<NoteOrder>('label');
  const shown = useMemo(() => sortNotes(notes, order), [notes, order]);
  return (
    <div className="equation-list">
      <label className="notes-list__order">
        Sort by{' '}
        <select value={order} onChange={(e) => setOrder(e.currentTarget.value as NoteOrder)}>
          <option value="label">Label</option>
          <option value="date">Last edited</option>
        </select>
      </label>
      {shown.length === 0 ? (
        <p className="book-sidebar__empty">
          No notes yet. Open an equation and type in its note field.
        </p>
      ) : (
        <VirtualList
          items={shown}
          rowHeight={ROW}
          label="Notes"
          renderRow={(n) => {
            const page = pageOf(n.label);
            return (
              <button
                type="button"
                className="equation-list__row notes-list__row"
                onClick={() => onSelect(n.label)}
              >
                <span className="notes-list__head">
                  <span>({n.label})</span>
                  {page !== undefined && (
                    <span className="equation-list__page">{pageNo(page)}</span>
                  )}
                </span>
                <span className="notes-list__text">
                  {n.handwritten && (
                    <span className="notes-list__hand" title="Has handwriting">
                      ✎{n.text.trim() ? ' ' : ''}
                    </span>
                  )}
                  {n.text.trim() ? noteExcerpt(n.text) : n.handwritten ? 'Handwritten note' : ''}
                </span>
              </button>
            );
          }}
        />
      )}
    </div>
  );
}
