import type { PaneLayout } from '@reader/core';
import { IconButton } from '../controls/IconButton';

const OPTIONS: { layout: PaneLayout; name: string; rects: [number, number, number, number][] }[] = [
  { layout: '1', name: 'One pane', rects: [[1, 1, 14, 10]] },
  {
    layout: '2h',
    name: 'Two panes side by side',
    rects: [
      [1, 1, 6.5, 10],
      [8.5, 1, 6.5, 10],
    ],
  },
  {
    layout: '2v',
    name: 'Two panes stacked',
    rects: [
      [1, 1, 14, 4.5],
      [1, 6.5, 14, 4.5],
    ],
  },
  {
    layout: '4',
    name: 'Four panes',
    rects: [
      [1, 1, 6.5, 4.5],
      [8.5, 1, 6.5, 4.5],
      [1, 6.5, 6.5, 4.5],
      [8.5, 6.5, 6.5, 4.5],
    ],
  },
];

/** Split view buttons (§13.2): 1 / 2 side by side / 2 stacked / 4 panes. */
export function LayoutPicker({
  layout,
  onLayout,
}: {
  layout: PaneLayout;
  onLayout: (layout: PaneLayout) => void;
}) {
  return (
    <div className="layout-picker" role="group" aria-label="Split view">
      {OPTIONS.map((o) => (
        <IconButton
          key={o.layout}
          className="layout-picker__button"
          aria-pressed={layout === o.layout}
          label={o.name}
          onClick={() => onLayout(o.layout)}
        >
          <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
            {o.rects.map(([x, y, w, h], i) => (
              <rect
                key={i}
                x={x}
                y={y}
                width={w}
                height={h}
                rx="1"
                fill="none"
                stroke="currentColor"
              />
            ))}
          </svg>
        </IconButton>
      ))}
    </div>
  );
}
