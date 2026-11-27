import { useEffect, useMemo, useRef, useState } from 'react';
import { searchLabels, type EquationEntry } from '@reader/core';
import { usePageNumber } from './page-number-context';

const SHOWN = 8;

/**
 * Ctrl+E (§13.2): type `3.6`; Enter jumps to it, Shift+Enter opens its window (the windows come
 * with T1.3.2; until then it jumps too). Arrow keys pick another match; Esc closes.
 */
export function EquationPalette({
  entries,
  onGo,
  onOpenWindow,
  onClose,
}: {
  entries: readonly EquationEntry[];
  onGo: (entry: EquationEntry) => void;
  onOpenWindow: (entry: EquationEntry) => void;
  onClose: () => void;
}) {
  const pageNo = usePageNumber();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const matches = useMemo(
    () => (query ? searchLabels(entries, query, SHOWN) : []),
    [entries, query],
  );

  useEffect(() => {
    input.current?.focus();
  }, []);

  const choose = (shift: boolean) => {
    const entry = matches[selected];
    if (!entry) return;
    if (shift) onOpenWindow(entry);
    else onGo(entry);
  };

  return (
    <div
      className="palette-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="palette" role="dialog" aria-label="Go to equation">
        <input
          ref={input}
          className="palette__input"
          aria-label="Equation number"
          placeholder="Equation number, e.g. 4.43"
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setSelected(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(e.shiftKey);
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const n = matches.length;
              if (n) setSelected((selected + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
            }
          }}
        />
        {query && (
          <ul className="palette__results" role="listbox" aria-label="Matching equations">
            {matches.length === 0 && (
              <li className="palette__empty">No equation with that number.</li>
            )}
            {matches.map((m, i) => (
              <li
                key={`${m.label}@${m.page}`}
                role="option"
                aria-selected={i === selected}
                className="palette__result"
                onPointerDown={(e) => {
                  e.preventDefault();
                  onGo(m);
                }}
              >
                <span>({m.label})</span>
                <span className="equation-list__page">{pageNo(m.page)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
