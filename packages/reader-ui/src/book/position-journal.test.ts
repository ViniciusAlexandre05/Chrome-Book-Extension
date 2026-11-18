import { describe, expect, it } from 'vitest';
import type { ViewPosition } from '@reader/core';
import { PositionJournal, type SyncStore } from './position-journal';

function memoryStore(): SyncStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const pos = (page: number): ViewPosition => ({ page, pageOffset: 0.25, zoom: 1.5 });

describe('PositionJournal', () => {
  it('writes and reads a position per book', () => {
    const j = new PositionJournal(memoryStore());
    j.write('a', pos(3));
    j.write('b', pos(9));
    expect(j.read('a')).toEqual(pos(3));
    expect(j.read('b')).toEqual(pos(9));
    expect(j.read('c')).toBeNull();
  });

  it('clears an entry only when IndexedDB saved that same position', () => {
    const j = new PositionJournal(memoryStore());
    j.write('a', pos(3));
    j.clear('a', pos(2)); // an older save landed: keep the newer journal entry
    expect(j.read('a')).toEqual(pos(3));
    j.clear('a', pos(3));
    expect(j.read('a')).toBeNull();
  });

  it('ignores corrupt or invalid entries', () => {
    const store = memoryStore();
    const j = new PositionJournal(store);
    for (const bad of [
      '{',
      '"x"',
      '{"page":-1,"pageOffset":0,"zoom":1}',
      '{"page":1.5,"pageOffset":0,"zoom":1}',
      '{"page":1,"pageOffset":0,"zoom":0}',
    ]) {
      store.data.set('reader.position.a', bad);
      expect(j.read('a')).toBeNull();
    }
  });

  it('never throws when storage is missing or broken', () => {
    const broken: SyncStore = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    for (const j of [new PositionJournal(null), new PositionJournal(broken)]) {
      expect(() => j.write('a', pos(1))).not.toThrow();
      expect(j.read('a')).toBeNull();
      expect(() => j.clear('a', pos(1))).not.toThrow();
    }
  });
});
