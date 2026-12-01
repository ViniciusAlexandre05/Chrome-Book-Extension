import { useSyncExternalStore } from 'react';
import type { InkToolChoice } from '@reader/core';
import { ToolbarIcon } from '../book/ToolbarIcon';
import type { InkController } from './ink-controller';
import type { InkPalette } from './ink-paint';

const TOOLS: { tool: InkToolChoice; label: string }[] = [
  { tool: 'pen', label: 'Pen' },
  { tool: 'highlighter', label: 'Highlighter' },
  { tool: 'eraser', label: 'Eraser' },
];

const COLOR_NAMES = ['Color 1', 'Color 2', 'Color 3', 'Color 4'];

/**
 * The ink toolbar (§5.3, T1.5.6): pen, highlighter, eraser, 4 palette colors, 2 widths, undo and
 * redo, and the mouse draw toggle. A strip docked on the `ink.toolbarSide` side. It reads the
 * controller through useSyncExternalStore: it re-renders on tool changes and once per finished
 * stroke (undo availability), never per pen sample.
 */
export function InkToolbar({
  ink,
  palette,
  drawKey,
}: {
  ink: InkController;
  palette: InkPalette;
  drawKey: string;
}) {
  const s = useSyncExternalStore(
    (cb) => {
      const off = ink.onStateChange(cb);
      return () => void off();
    },
    () => ink.toolbar(),
  );
  // Colors come from the theme (strokes store slots, §10.1); the swatches show the writing tool's.
  const colors = s.writing === 'pen' ? palette.ink : palette.highlight;
  const choose = (tool: InkToolChoice) => {
    ink.setTool(tool);
    ink.setDrawMode(true); // picking a tool means "write now", with the mouse too
  };
  return (
    <div className="ink-toolbar" role="group" aria-label="Ink tools">
      <button
        type="button"
        className="tool-button"
        title={`Draw with the mouse (${drawKey.toUpperCase()})`}
        aria-label="Draw with the mouse"
        aria-pressed={s.drawMode}
        onClick={() => ink.setDrawMode(!s.drawMode)}
      >
        <ToolbarIcon name="mouse-draw" />
      </button>
      <span className="ink-toolbar__sep" aria-hidden="true" />
      {TOOLS.map(({ tool, label }) => (
        <button
          key={tool}
          type="button"
          className="tool-button"
          title={label}
          aria-label={label}
          aria-pressed={s.tool === tool}
          onClick={() => choose(tool)}
        >
          <ToolbarIcon name={tool} />
        </button>
      ))}
      <span className="ink-toolbar__sep" aria-hidden="true" />
      {colors.slice(0, 4).map((color, slot) => (
        <button
          key={slot}
          type="button"
          className="tool-button ink-toolbar__swatch"
          title={COLOR_NAMES[slot]}
          aria-label={`${s.writing === 'pen' ? 'Pen' : 'Highlighter'} ${COLOR_NAMES[slot] ?? ''}`}
          aria-pressed={s.slot === slot}
          onClick={() => ink.setColor(slot)}
        >
          <span style={{ background: color }} />
        </button>
      ))}
      <span className="ink-toolbar__sep" aria-hidden="true" />
      {(['Thin', 'Thick'] as const).map((label, size) => (
        <button
          key={label}
          type="button"
          className="tool-button"
          title={label}
          aria-label={label}
          aria-pressed={s.size === size}
          onClick={() => ink.setSize(size === 0 ? 0 : 1)}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M4 13c3-5 6 1 12-5"
              fill="none"
              stroke="currentColor"
              strokeWidth={size === 0 ? 1.25 : 3.5}
              strokeLinecap="round"
            />
          </svg>
        </button>
      ))}
      <span className="ink-toolbar__sep" aria-hidden="true" />
      <button
        type="button"
        className="tool-button"
        title="Undo ink (Ctrl+Z)"
        aria-label="Undo ink"
        disabled={!s.canUndo}
        onClick={() => ink.undo()}
      >
        <ToolbarIcon name="undo" />
      </button>
      <button
        type="button"
        className="tool-button"
        title="Redo ink (Ctrl+Y)"
        aria-label="Redo ink"
        disabled={!s.canRedo}
        onClick={() => ink.redo()}
      >
        <ToolbarIcon name="redo" />
      </button>
    </div>
  );
}
