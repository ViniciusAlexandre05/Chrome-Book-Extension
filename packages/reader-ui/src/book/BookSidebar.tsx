import { useEffect, useState } from 'react';
import type { EquationEntry } from '@reader/core';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { loadOutline, type OutlineNode } from '../pdf/outline';
import { EquationList } from './EquationList';
import { OutlineTree } from './OutlineTree';

export type SidebarTab = 'contents' | 'equations';

const TABS: { id: SidebarTab; name: string }[] = [
  { id: 'contents', name: 'Contents' },
  { id: 'equations', name: 'Equations' },
];

/**
 * Sidebar (§13.2: Outline · Equations · Notes · Markers). Notes and Markers arrive with their
 * features (T1.3.4, T1.4.3).
 */
export function BookSidebar({
  doc,
  tab,
  onTab,
  onSelectOutline,
  equations,
  equationsComplete,
  onSelectEquation,
  onAddEquation,
}: {
  doc: PDFDocumentProxy;
  tab: SidebarTab;
  onTab: (tab: SidebarTab) => void;
  onSelectOutline: (node: OutlineNode) => void;
  equations: readonly EquationEntry[];
  equationsComplete: boolean;
  onSelectEquation: (entry: EquationEntry) => void;
  /** "Add equation manually" (T1.3.3): draw its box on the page. */
  onAddEquation: () => void;
}) {
  const [outline, setOutline] = useState<OutlineNode[] | null>(null);
  const [failed, setFailed] = useState(false);

  // Loaded when the sidebar first opens, not with the book (keeps opening fast).
  useEffect(() => {
    let cancelled = false;
    loadOutline(doc).then(
      (nodes) => {
        if (!cancelled) setOutline(nodes);
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [doc]);

  return (
    <nav className="book-sidebar" aria-label="Sidebar">
      <div className="book-sidebar__tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className="book-sidebar__tab"
            onClick={() => onTab(t.id)}
          >
            {t.name}
          </button>
        ))}
      </div>
      {tab === 'equations' ? (
        <>
          <button type="button" className="book-sidebar__action" onClick={onAddEquation}>
            Add equation manually…
          </button>
          <EquationList
            entries={equations}
            complete={equationsComplete}
            onSelect={onSelectEquation}
          />
        </>
      ) : failed ? (
        <p className="book-sidebar__empty">The table of contents couldn&apos;t be read.</p>
      ) : outline === null ? (
        <p className="book-sidebar__empty">Loading…</p>
      ) : outline.length === 0 ? (
        <p className="book-sidebar__empty">This book has no table of contents.</p>
      ) : (
        <OutlineTree nodes={outline} onSelect={onSelectOutline} />
      )}
    </nav>
  );
}
