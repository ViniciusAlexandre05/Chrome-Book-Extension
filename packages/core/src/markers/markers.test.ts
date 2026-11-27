import { describe, expect, it } from 'vitest';
import {
  markerForShortcut,
  markerName,
  nextColorSlot,
  nextOrder,
  prerenderPages,
  reorderMarkers,
  sortMarkers,
  markerDotSlot,
} from './markers.ts';
import { MARKER_SLOTS } from '../theme/presets.ts';

describe('markers', () => {
  it('names a marker by its 1-based page', () => {
    expect(markerName(73)).toBe('p. 74');
  });

  it('picks the least used color slot, lowest first', () => {
    expect(nextColorSlot([])).toBe(0);
    expect(nextColorSlot([{ colorSlot: 0 }, { colorSlot: 1 }])).toBe(2);
    const all = Array.from({ length: MARKER_SLOTS }, (_, i) => ({ colorSlot: i }));
    expect(nextColorSlot([...all, { colorSlot: 0 }])).toBe(1);
    // Garbage slots (from a newer version, say) are ignored.
    expect(nextColorSlot([{ colorSlot: 99 }, { colorSlot: -1 }])).toBe(0);
  });

  it('appends to the end of the bar', () => {
    expect(nextOrder([])).toBe(0);
    expect(nextOrder([{ order: 3 }, { order: 1 }])).toBe(4);
  });

  it('sorts by order, then creation', () => {
    const sorted = sortMarkers([
      { id: 'b', order: 1, createdAt: 5 },
      { id: 'a', order: 0, createdAt: 9 },
      { id: 'c', order: 1, createdAt: 2 },
    ]);
    expect(sorted.map((m) => m.id)).toEqual(['a', 'c', 'b']);
  });

  it('reorders by moving one marker', () => {
    expect(reorderMarkers(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(reorderMarkers(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(reorderMarkers(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
    expect(reorderMarkers(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  it('maps Alt+1…9 to the first nine markers', () => {
    const bar = ['m1', 'm2', 'm3'];
    expect(markerForShortcut(bar, 1)).toBe('m1');
    expect(markerForShortcut(bar, 3)).toBe('m3');
    expect(markerForShortcut(bar, 4)).toBeNull();
    expect(markerForShortcut(bar, 0)).toBeNull();
    expect(
      markerForShortcut(
        Array.from({ length: 12 }, (_, i) => i),
        10,
      ),
    ).toBeNull();
  });

  it('pre-renders marker pages and Return targets once each', () => {
    expect(
      prerenderPages([{ page: 5 }, { page: 9 }, { page: 5 }], [{ page: 9 }, { page: 2 }]),
    ).toEqual([5, 9, 2]);
  });
});

describe('markerDotSlot', () => {
  it('uses the dot slot when set', () => {
    expect(markerDotSlot({ colorSlot: 1, dotSlot: 4 })).toBe(4);
  });
  it('falls back to the marker color for older records and bad values', () => {
    expect(markerDotSlot({ colorSlot: 2 })).toBe(2);
    expect(markerDotSlot({ colorSlot: 2, dotSlot: 9 })).toBe(2);
    expect(markerDotSlot({ colorSlot: 2, dotSlot: -1 })).toBe(2);
  });
});
