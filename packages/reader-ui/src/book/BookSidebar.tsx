import { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { loadOutline, type OutlineNode } from '../pdf/outline';
import { OutlineTree } from './OutlineTree';

/**
 * Sidebar (§13.2: Outline · Equations · Notes · Markers). Only the outline exists so far; the
 * other tabs arrive with their features (T1.2.6, T1.3.4, T1.4.3).
 */
export function BookSidebar({
  doc,
  onSelect,
}: {
  doc: PDFDocumentProxy;
  onSelect: (node: OutlineNode) => void;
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
    <nav className="book-sidebar" aria-label="Contents">
      <h2 className="book-sidebar__title">Contents</h2>
      {failed ? (
        <p className="book-sidebar__empty">The table of contents couldn&apos;t be read.</p>
      ) : outline === null ? (
        <p className="book-sidebar__empty">Loading…</p>
      ) : outline.length === 0 ? (
        <p className="book-sidebar__empty">This book has no table of contents.</p>
      ) : (
        <OutlineTree nodes={outline} onSelect={onSelect} />
      )}
    </nav>
  );
}
