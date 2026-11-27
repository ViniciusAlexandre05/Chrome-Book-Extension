import { useCallback, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { MARKER_SHORTCUTS, markerDotSlot, type Marker } from '@reader/core';
import { MarkerMenu, type MarkerChanges } from './MarkerMenu';
import { ToolbarIcon } from './ToolbarIcon';

/**
 * A marker's theme colors as CSS variables (palette slots, never colors: §10.1): the chip tint,
 * and its dot when that differs.
 */
export const markerColor = (slot: number, dotSlot?: number): CSSProperties =>
  ({
    '--marker-color': `var(--color-marker-${slot + 1})`,
    ...(dotSlot !== undefined ? { '--marker-dot': `var(--color-marker-${dotSlot + 1})` } : {}),
  }) as CSSProperties;

/** Long-press length that opens a chip's menu on touch. */
const LONG_PRESS_MS = 500;
/** A finger moving this far (CSS px) is scrolling the bar, not pressing. */
const LONG_PRESS_SLOP = 10;

/**
 * Marker bar (§6, §13.2): under the toolbar, one chip per marker plus ↩ Return. Acts on the
 * focused pane. A chip's menu (rename, colors, delete) opens by long-press, right-click or the
 * context-menu key.
 */
export function MarkerBar({
  markers,
  returnable,
  onJump,
  onAdd,
  onReturn,
  onChange,
  onDelete,
  undo,
}: {
  /** In bar order. */
  markers: readonly Marker[];
  returnable: boolean;
  onJump: (marker: Marker) => void;
  onAdd: () => void;
  onReturn: () => void;
  onChange: (marker: Marker, changes: MarkerChanges) => void;
  onDelete: (marker: Marker) => void;
  /** A just-deleted marker that can come back. */
  undo: { name: string; restore: () => void } | null;
}) {
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  /** Set when a long-press opened the menu: the click that ends the press must not jump. */
  const swallowClick = useRef(false);
  const closeMenu = useCallback(() => setMenu(null), []);

  const cancelPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  const onPointerDown = (id: string) => (e: PointerEvent<HTMLButtonElement>) => {
    // A new press: a long-press that ended without a click must not swallow this one.
    swallowClick.current = false;
    if (e.pointerType !== 'touch') return;
    cancelPress();
    const anchor = e.currentTarget;
    press.current = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        press.current = null;
        swallowClick.current = true;
        setMenu({ id, anchor });
      }, LONG_PRESS_MS),
    };
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > LONG_PRESS_SLOP) cancelPress();
  };

  const open = menu ? markers.find((m) => m.id === menu.id) : undefined;

  return (
    <nav className="marker-bar" aria-label="Markers">
      <button
        type="button"
        className="tool-button marker-bar__return"
        disabled={!returnable}
        title="Return to where you were before the jump (Alt+Backspace)"
        onClick={onReturn}
      >
        <ToolbarIcon name="return" />
        <span>Return</span>
      </button>
      <ul className="marker-bar__chips">
        {markers.map((m, i) => (
          <li key={m.id}>
            <button
              type="button"
              className="marker-chip"
              style={markerColor(m.colorSlot, markerDotSlot(m))}
              title={`${i < MARKER_SHORTCUTS ? `${m.name} (Alt+${i + 1})` : m.name} · hold or right-click to edit`}
              aria-haspopup="dialog"
              aria-expanded={menu?.id === m.id}
              onClick={() => {
                if (swallowClick.current) {
                  swallowClick.current = false;
                  return;
                }
                onJump(m);
              }}
              onPointerDown={onPointerDown(m.id)}
              onPointerMove={onPointerMove}
              onPointerUp={cancelPress}
              onPointerCancel={cancelPress}
              onContextMenu={(e) => {
                // Right-click, the context-menu key / Shift+F10, and the browser's own
                // long-press: one menu either way.
                e.preventDefault();
                cancelPress();
                setMenu({ id: m.id, anchor: e.currentTarget });
              }}
            >
              <span className="marker-chip__dot" aria-hidden="true" />
              {m.name}
            </button>
          </li>
        ))}
        {undo && (
          <li className="marker-bar__undo" role="status">
            <span>“{undo.name}” deleted</span>
            <button type="button" className="tool-button" onClick={undo.restore}>
              Undo
            </button>
          </li>
        )}
      </ul>
      <button
        type="button"
        className="tool-button marker-bar__add"
        aria-label="Add marker"
        title="Add a marker here (Alt+M)"
        onClick={onAdd}
      >
        <ToolbarIcon name="marker-add" />
        <span className="tool-button__label">Marker</span>
      </button>
      {menu && open && (
        <MarkerMenu
          marker={open}
          anchor={menu.anchor}
          onChange={onChange}
          onDelete={onDelete}
          onClose={closeMenu}
        />
      )}
    </nav>
  );
}
