import { useRef } from 'react';

export type FolderTab = 'files' | 'notebooks' | 'annotations';

const TABS: readonly (readonly [FolderTab, string])[] = [
  ['files', 'Files'],
  ['notebooks', 'Notebooks'],
  ['annotations', 'Annotations'],
];

/**
 * Files · Notebooks · Annotations inside a folder (§9.2, T2.4.4). Arrow keys, Home and End move
 * between tabs (the ARIA tabs pattern); only the selected tab is in the Tab order.
 */
export function FolderTabs({ tab, onTab }: { tab: FolderTab; onTab: (tab: FolderTab) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const select = (index: number) => {
    const next = TABS[(index + TABS.length) % TABS.length];
    if (!next) return;
    onTab(next[0]);
    list.current?.querySelector<HTMLElement>(`#folder-tab-${next[0]}`)?.focus();
  };
  const current = TABS.findIndex(([value]) => value === tab);
  return (
    <div
      ref={list}
      className="folder-tabs"
      role="tablist"
      aria-label="Folder contents"
      onKeyDown={(e) => {
        const moves: Record<string, number> = {
          ArrowRight: current + 1,
          ArrowLeft: current - 1,
          Home: 0,
          End: TABS.length - 1,
        };
        const to = moves[e.key];
        if (to === undefined) return;
        e.preventDefault();
        select(to);
      }}
    >
      {TABS.map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="tab"
          id={`folder-tab-${value}`}
          aria-selected={tab === value}
          aria-controls="folder-panel"
          tabIndex={tab === value ? 0 : -1}
          onClick={() => onTab(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
