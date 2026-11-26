/** Toolbar icons: 20 px line drawings in `currentColor`, so every theme colors them (§10.1). */
export type ToolbarIconName = 'library' | 'contents' | 'chevron-down';

const PATHS: Record<ToolbarIconName, string> = {
  // Two books standing and one leaning.
  library: 'M3.5 4h3v12h-3zM8.5 4h3v12h-3zM13.2 5.3l2.8-.8 2.9 11-2.8.8z',
  // A panel with a sidebar and list lines.
  contents: 'M3.5 4.5h13v11h-13zM8 4.5v11M10.5 8h3.5M10.5 11h3.5',
  'chevron-down': 'M6 8l4 4 4-4',
};

export function ToolbarIcon({ name }: { name: ToolbarIconName }) {
  return (
    <svg
      className="tool-icon"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
