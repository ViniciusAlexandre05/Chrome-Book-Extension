import { useState } from 'react';
import type { OutlineNode } from '../pdf/outline';

/**
 * The book's table of contents. Collapsed below the top level, so only what the reader opens is
 * rendered (outlines grow with the book).
 */
export function OutlineTree({
  nodes,
  onSelect,
}: {
  nodes: OutlineNode[];
  onSelect: (node: OutlineNode) => void;
}) {
  return (
    <ul className="outline" role="tree" aria-label="Table of contents">
      {nodes.map((n, i) => (
        <OutlineItem key={i} node={n} level={1} onSelect={onSelect} />
      ))}
    </ul>
  );
}

function OutlineItem({
  node,
  level,
  onSelect,
}: {
  node: OutlineNode;
  level: number;
  onSelect: (node: OutlineNode) => void;
}) {
  const [open, setOpen] = useState(false);
  const hasChildren = node.items.length > 0;
  return (
    <li
      role="treeitem"
      aria-level={level}
      aria-expanded={hasChildren ? open : undefined}
      aria-selected={false}
    >
      <div className="outline__row">
        {hasChildren ? (
          <button
            type="button"
            className="outline__toggle"
            aria-label={open ? `Collapse ${node.title}` : `Expand ${node.title}`}
            onClick={() => setOpen(!open)}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="outline__toggle" aria-hidden="true" />
        )}
        <button
          type="button"
          className="outline__title"
          disabled={!node.dest}
          onClick={() => onSelect(node)}
        >
          {node.title}
        </button>
      </div>
      {hasChildren && open && (
        <ul role="group">
          {node.items.map((c, i) => (
            <OutlineItem key={i} node={c} level={level + 1} onSelect={onSelect} />
          ))}
        </ul>
      )}
    </li>
  );
}
