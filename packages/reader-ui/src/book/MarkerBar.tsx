import type { CSSProperties } from 'react';
import { MARKER_SHORTCUTS, type Marker } from '@reader/core';

/** A marker's theme color, as a CSS variable (palette slot, never a color: §10.1). */
export const markerColor = (slot: number): CSSProperties =>
  ({ '--marker-color': `var(--color-marker-${slot + 1})` }) as CSSProperties;

/**
 * Marker bar (§6, §13.2): under the toolbar, one chip per marker plus ↩ Return. Acts on the
 * focused pane.
 */
export function MarkerBar({
  markers,
  returnable,
  onJump,
  onAdd,
  onReturn,
}: {
  /** In bar order. */
  markers: readonly Marker[];
  returnable: boolean;
  onJump: (marker: Marker) => void;
  onAdd: () => void;
  onReturn: () => void;
}) {
  return (
    <nav className="marker-bar" aria-label="Markers">
      <button
        type="button"
        className="marker-bar__return"
        disabled={!returnable}
        title="Return to where you were before the jump (Alt+Backspace)"
        onClick={onReturn}
      >
        ↩ Return
      </button>
      <ul className="marker-bar__chips">
        {markers.map((m, i) => (
          <li key={m.id}>
            <button
              type="button"
              className="marker-chip"
              style={markerColor(m.colorSlot)}
              title={i < MARKER_SHORTCUTS ? `${m.name} (Alt+${i + 1})` : m.name}
              onClick={() => onJump(m)}
            >
              <span className="marker-chip__dot" aria-hidden="true" />
              {m.name}
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="marker-bar__add"
        title="Add a marker here (Alt+M)"
        onClick={onAdd}
      >
        + Marker
      </button>
    </nav>
  );
}
