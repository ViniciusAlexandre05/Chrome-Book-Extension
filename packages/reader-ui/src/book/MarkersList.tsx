import { useState, type DragEvent } from 'react';
import { MARKER_SLOTS, markerDotSlot, type Marker } from '@reader/core';
import { markerColor } from './MarkerBar';
import { VirtualList } from './VirtualList';
import { usePageNumber } from './page-number-context';

const ROW = 92;

/**
 * Markers sidebar tab (§6, T1.4.3): rename, recolor (marker and dot), reorder (drag, or the arrow buttons from
 * the keyboard) and delete.
 */
export function MarkersList({
  markers,
  onJump,
  onRename,
  onRecolor,
  onRedot,
  onMove,
  onDelete,
}: {
  /** In bar order. */
  markers: readonly Marker[];
  onJump: (marker: Marker) => void;
  onRename: (marker: Marker, name: string) => void;
  onRecolor: (marker: Marker, slot: number) => void;
  onRedot: (marker: Marker, slot: number) => void;
  /** Move the marker at index `from` to index `to`. */
  onMove: (from: number, to: number) => void;
  onDelete: (marker: Marker) => void;
}) {
  const pageNo = usePageNumber();
  const [dragging, setDragging] = useState<number | null>(null);
  if (markers.length === 0) {
    return (
      <p className="book-sidebar__empty">
        No markers yet. Press Alt+M (or “+ Marker”) to save your place.
      </p>
    );
  }
  const drop = (to: number) => (e: DragEvent) => {
    e.preventDefault();
    if (dragging !== null) onMove(dragging, to);
    setDragging(null);
  };
  return (
    <div className="equation-list">
      <VirtualList
        items={markers}
        rowHeight={ROW}
        label="Markers"
        renderRow={(m, i) => (
          <div
            className={`markers-list__row${dragging === i ? ' markers-list__row--dragging' : ''}`}
            style={markerColor(m.colorSlot, markerDotSlot(m))}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              setDragging(i);
            }}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={drop(i)}
          >
            <div className="markers-list__head">
              <button
                type="button"
                className="marker-chip"
                aria-label={`Go to marker ${m.name}`}
                onClick={() => onJump(m)}
              >
                <span className="marker-chip__dot" aria-hidden="true" />
                {pageNo(m.page)}
              </button>
              <input
                className="markers-list__name"
                aria-label={`Name of marker ${m.name}`}
                defaultValue={m.name}
                key={m.name}
                onBlur={(e) => {
                  const name = e.currentTarget.value.trim();
                  if (name && name !== m.name) onRename(m, name);
                  else e.currentTarget.value = m.name;
                }}
                onKeyDown={(e) => {
                  e.stopPropagation(); // typing isn't a book shortcut
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') {
                    e.currentTarget.value = m.name;
                    e.currentTarget.blur();
                  }
                }}
              />
              <button
                type="button"
                aria-label={`Move ${m.name} up`}
                disabled={i === 0}
                onClick={() => onMove(i, i - 1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move ${m.name} down`}
                disabled={i === markers.length - 1}
                onClick={() => onMove(i, i + 1)}
              >
                ↓
              </button>
              <button
                type="button"
                aria-label={`Delete marker ${m.name}`}
                onClick={() => onDelete(m)}
              >
                ×
              </button>
            </div>
            <div
              className="markers-list__colors"
              role="radiogroup"
              aria-label={`Color of ${m.name}`}
            >
              {Array.from({ length: MARKER_SLOTS }, (_, slot) => (
                <button
                  key={slot}
                  type="button"
                  role="radio"
                  aria-checked={m.colorSlot === slot}
                  aria-label={`Color ${slot + 1}`}
                  className="markers-list__swatch"
                  style={markerColor(slot)}
                  onClick={() => onRecolor(m, slot)}
                />
              ))}
            </div>
            <div
              className="markers-list__colors markers-list__colors--dot"
              role="radiogroup"
              aria-label={`${m.name} dot color`}
            >
              <span className="markers-list__colors-label" aria-hidden="true">
                Dot
              </span>
              {Array.from({ length: MARKER_SLOTS }, (_, slot) => (
                <button
                  key={slot}
                  type="button"
                  role="radio"
                  aria-checked={markerDotSlot(m) === slot}
                  aria-label={`Dot color ${slot + 1}`}
                  className="markers-list__swatch markers-list__swatch--dot"
                  style={markerColor(slot)}
                  onClick={() => onRedot(m, slot)}
                />
              ))}
            </div>
          </div>
        )}
      />
    </div>
  );
}
