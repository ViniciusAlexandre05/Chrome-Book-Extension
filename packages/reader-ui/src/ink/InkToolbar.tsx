import { useSyncExternalStore } from 'react';
import type { InkToolChoice } from '@reader/core';
import type { InkController } from './ink-controller';
import type { InkPalette } from './ink-paint';
import { IconButton } from '../controls/IconButton';

const TOOLS: { tool: InkToolChoice; label: string }[] = [
  { tool: 'pen', label: 'Pen' },
  { tool: 'highlighter', label: 'Highlighter' },
  { tool: 'eraser', label: 'Eraser' },
];

/** Tools that take something from the page instead of writing on it (T2.8.5–T2.8.6). */
const SELECT_TOOLS: { tool: InkToolChoice; label: string; hint: string }[] = [
  { tool: 'text', label: 'Copy text', hint: 'Copy text: drag over the words' },
  { tool: 'snip', label: 'Snip', hint: 'Snip: drag a box around a part of the page' },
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
  selectTools = true,
  typeTool = false,
}: {
  ink: InkController;
  palette: InkPalette;
  drawKey: string;
  /** Copy text and snip (T2.8.5–T2.8.6): only where there is a page to take them from. */
  selectTools?: boolean;
  /** Typed text boxes (a notebook, T2.5.2): the 'text' tool places them instead of copying. */
  typeTool?: boolean;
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
      <IconButton
        className="tool-button"
        icon="mouse-draw"
        label="Draw with the mouse"
        hint={`Draw with the mouse (${drawKey.toUpperCase()})`}
        aria-pressed={s.drawMode}
        onClick={() => ink.setDrawMode(!s.drawMode)}
      />
      <span className="ink-toolbar__sep" aria-hidden="true" />
      {TOOLS.map(({ tool, label }) => (
        <IconButton
          key={tool}
          className="tool-button"
          icon={tool === 'pen' ? 'pen' : tool === 'highlighter' ? 'highlighter' : 'eraser'}
          label={label}
          aria-pressed={s.tool === tool}
          onClick={() => choose(tool)}
        />
      ))}
      {selectTools && <span className="ink-toolbar__sep" aria-hidden="true" />}
      {(selectTools ? SELECT_TOOLS : []).map(({ tool, label, hint }) => (
        <IconButton
          key={tool}
          className="tool-button"
          icon={tool === 'text' ? 'text' : 'snip'}
          label={label}
          hint={hint}
          aria-pressed={s.tool === tool}
          onClick={() => choose(tool)}
        />
      ))}
      {typeTool && (
        <>
          <span className="ink-toolbar__sep" aria-hidden="true" />
          <IconButton
            className="tool-button"
            icon="type"
            label="Type text"
            hint="Type text: tap the page where it goes"
            aria-pressed={s.tool === 'text'}
            onClick={() => choose('text')}
          />
        </>
      )}
      <span className="ink-toolbar__sep" aria-hidden="true" />
      {colors.slice(0, 4).map((color, slot) => (
        <IconButton
          key={slot}
          className="tool-button ink-toolbar__swatch"
          label={`${s.writing === 'pen' ? 'Pen' : 'Highlighter'} ${COLOR_NAMES[slot] ?? ''}`}
          hint={COLOR_NAMES[slot]}
          aria-pressed={s.slot === slot}
          onClick={() => ink.setColor(slot)}
        >
          <span style={{ background: color }} />
        </IconButton>
      ))}
      <span className="ink-toolbar__sep" aria-hidden="true" />
      {(['Thin', 'Thick'] as const).map((label, size) => (
        <IconButton
          key={label}
          className="tool-button"
          label={label}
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
        </IconButton>
      ))}
      <span className="ink-toolbar__sep" aria-hidden="true" />
      <IconButton
        className="tool-button"
        icon="undo"
        label="Undo ink"
        hint="Undo ink (Ctrl+Z)"
        disabled={!s.canUndo}
        onClick={() => ink.undo()}
      />
      <IconButton
        className="tool-button"
        icon="redo"
        label="Redo ink"
        hint="Redo ink (Ctrl+Y)"
        disabled={!s.canRedo}
        onClick={() => ink.redo()}
      />
    </div>
  );
}
