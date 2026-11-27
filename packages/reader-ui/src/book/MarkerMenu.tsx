import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { MARKER_SLOTS, markerDotSlot, type Marker } from '@reader/core';
import { markerColor } from './MarkerBar';

/** Changes a marker menu can make; the caller saves them. */
export interface MarkerChanges {
  name?: string;
  colorSlot?: number;
  dotSlot?: number;
}

/**
 * Marker menu (§6): opened from a chip by long-press, right-click or the context-menu key.
 * Rename, marker color, dot color, delete. Esc or a tap outside closes it; focus returns to the
 * chip.
 */
export function MarkerMenu({
  marker,
  anchor,
  onChange,
  onDelete,
  onClose,
}: {
  marker: Marker;
  /** The chip it opened from (positioning, and focus on close). */
  anchor: HTMLElement;
  onChange: (marker: Marker, changes: MarkerChanges) => void;
  onDelete: (marker: Marker) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    // Below the chip, kept inside the window (the bar is at the bottom on touch: then above).
    const a = anchor.getBoundingClientRect();
    const p = panel.current?.getBoundingClientRect();
    const w = p?.width ?? 280;
    const h = p?.height ?? 240;
    const left = Math.max(8, Math.min(a.left, window.innerWidth - w - 8));
    const below = a.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, a.top - h - 6) : below;
    setPos({ left, top });
  }, [anchor]);

  useEffect(() => {
    const close = () => {
      onClose();
      anchor.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.contains(t)) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown);
    panel.current?.querySelector<HTMLElement>('input')?.focus();
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [anchor, onClose]);

  const rename = (input: HTMLInputElement) => {
    const name = input.value.trim();
    if (name && name !== marker.name) onChange(marker, { name });
    else input.value = marker.name;
  };
  const dot = markerDotSlot(marker);

  const swatches = (label: string, current: number, pick: (slot: number) => void) => (
    <div className="marker-menu__swatches" role="radiogroup" aria-label={label}>
      {Array.from({ length: MARKER_SLOTS }, (_, slot) => (
        <button
          key={slot}
          type="button"
          role="radio"
          aria-checked={current === slot}
          aria-label={`${label}: color ${slot + 1}`}
          className="markers-list__swatch"
          style={markerColor(slot)}
          onClick={() => pick(slot)}
        />
      ))}
    </div>
  );

  return (
    <div
      ref={panel}
      id={id}
      className="marker-menu"
      role="dialog"
      aria-label={`Marker ${marker.name}`}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
    >
      <label className="marker-menu__field">
        <span>Name</span>
        <input
          defaultValue={marker.name}
          key={marker.name}
          onBlur={(e) => rename(e.currentTarget)}
          onKeyDown={(e) => {
            e.stopPropagation(); // typing isn't a book shortcut
            if (e.key === 'Enter') rename(e.currentTarget);
          }}
        />
      </label>
      <div className="marker-menu__group">
        <span>Marker color</span>
        {/* A dot never set apart (no dotSlot) follows the marker color. */}
        {swatches('Marker color', marker.colorSlot, (colorSlot) => onChange(marker, { colorSlot }))}
      </div>
      <div className="marker-menu__group">
        <span>Dot color</span>
        {swatches('Dot color', dot, (dotSlot) => onChange(marker, { dotSlot }))}
      </div>
      <button
        type="button"
        className="marker-menu__delete"
        onClick={() => {
          onDelete(marker);
          onClose();
        }}
      >
        Delete marker
      </button>
    </div>
  );
}
