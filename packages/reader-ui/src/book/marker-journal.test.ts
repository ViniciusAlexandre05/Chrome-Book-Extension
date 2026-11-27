import { describe, expect, it } from 'vitest';
import type { Marker } from '@reader/core';
import { MarkerJournal, mergeMarkerJournal } from './marker-journal';
import type { SyncStore } from './position-journal';

function memoryStore(): SyncStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const marker = (id: string, patch: Partial<Marker> = {}): Marker => ({
  id,
  bookId: 'b',
  name: `p. ${id}`,
  colorSlot: 0,
  order: 0,
  page: 1,
  pageOffset: 0,
  zoom: 1,
  createdAt: 1,
  updatedAt: 10,
  deleted: false,
  ...patch,
});

describe('MarkerJournal', () => {
  it('keeps one entry per marker, the latest edit', () => {
    const j = new MarkerJournal(memoryStore(), 'b');
    j.record(marker('a', { name: 'x' }), 100);
    j.record(marker('a', { name: 'y' }), 101);
    j.record(marker('c'), 102);
    expect(j.entries().map((e) => [e.marker.id, e.marker.name])).toEqual([
      ['a', 'y'],
      ['c', 'p. c'],
    ]);
  });

  it('drops an entry when its write landed, not when an older one did', () => {
    const store = memoryStore();
    const j = new MarkerJournal(store, 'b');
    j.record(marker('a'), 100);
    j.record(marker('a', { name: 'newer' }), 101);
    j.landed('a', 100);
    expect(j.entries()).toHaveLength(1);
    j.landed('a', 101);
    expect(j.entries()).toHaveLength(0);
    expect(store.data.size).toBe(0); // nothing left behind
  });

  it('is per book and survives garbage in storage', () => {
    const store = memoryStore();
    new MarkerJournal(store, 'b').record(marker('a'), 100);
    expect(new MarkerJournal(store, 'other').entries()).toEqual([]);
    store.setItem('reader.markers.b', '{not json');
    expect(new MarkerJournal(store, 'b').entries()).toEqual([]);
  });

  it('works without storage', () => {
    const j = new MarkerJournal(null, 'b');
    j.record(marker('a'), 1);
    expect(j.entries()).toEqual([]);
  });
});

describe('mergeMarkerJournal', () => {
  it('replays a delete that IndexedDB lost', () => {
    const r = mergeMarkerJournal(
      [marker('a')],
      [{ marker: marker('a', { deleted: true }), at: 50 }],
    );
    expect(r.markers).toEqual([]);
    expect(r.replay).toHaveLength(1);
  });

  it('replays an edit newer than IndexedDB, ignores one already saved', () => {
    const newer = { marker: marker('a', { colorSlot: 3 }), at: 50 };
    expect(mergeMarkerJournal([marker('a')], [newer]).markers[0]?.colorSlot).toBe(3);
    const older = { marker: marker('a', { colorSlot: 3 }), at: 5 };
    const r = mergeMarkerJournal([marker('a')], [older]);
    expect(r.markers[0]?.colorSlot).toBe(0);
    expect(r.replay).toEqual([]);
  });

  it('brings back a restored marker whose restore did not land', () => {
    const r = mergeMarkerJournal([], [{ marker: marker('a'), at: 50 }]);
    expect(r.markers.map((m) => m.id)).toEqual(['a']);
    expect(r.replay).toHaveLength(1);
  });

  it('ignores a delete of a marker IndexedDB no longer shows', () => {
    const r = mergeMarkerJournal([], [{ marker: marker('a', { deleted: true }), at: 50 }]);
    expect(r).toEqual({ markers: [], replay: [] });
  });
});
