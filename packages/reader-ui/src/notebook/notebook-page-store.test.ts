import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Embed, TextBox } from '@reader/core';
import type { SyncStore } from '../book/position-journal';
import { NotebookEmbedStore, NotebookTextStore, type TextBackend } from './notebook-page-store';

const box = (id: string, text: string): TextBox => ({ id, x: 10, y: 10, w: 200, h: 20, text });

function memoryStore(): SyncStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function fakeBackend(initial: Record<number, TextBox[]> = {}) {
  const db = new Map<number, TextBox[]>(Object.entries(initial).map(([k, v]) => [Number(k), v]));
  let fail = false;
  const backend: TextBackend & { db: Map<number, TextBox[]>; fail: (f: boolean) => void } = {
    db,
    fail: (f) => (fail = f),
    load: (page) => Promise.resolve(db.get(page) ?? []),
    save: (page, boxes) => {
      if (fail) return Promise.reject(new Error('disk'));
      db.set(page, boxes);
      return Promise.resolve();
    },
  };
  return backend;
}

describe('NotebookTextStore', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  async function loaded(store: NotebookTextStore, page: number) {
    store.show(page);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.boxes(page)).not.toBeNull();
  }

  it('loads a page when shown and tells listeners', async () => {
    const backend = fakeBackend({ 2: [box('a', 'hi')] });
    const store = new NotebookTextStore(backend, memoryStore(), 'nb');
    const heard: number[] = [];
    store.subscribe((p) => heard.push(p));
    expect(store.boxes(2)).toBeNull();
    await loaded(store, 2);
    expect(store.boxes(2)).toEqual([box('a', 'hi')]);
    expect(heard).toEqual([2]);
  });

  it('journals at once and saves after a pause, then clears the journal', async () => {
    const backend = fakeBackend();
    const local = memoryStore();
    const store = new NotebookTextStore(backend, local, 'nb');
    await loaded(store, 0);
    store.set(0, [box('a', 'x')]);
    expect(JSON.parse(local.map.get('reader.nbtext.nb') ?? '{}')).toEqual({ 0: [box('a', 'x')] });
    expect(backend.db.get(0)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(600);
    expect(backend.db.get(0)).toEqual([box('a', 'x')]);
    expect(local.map.has('reader.nbtext.nb')).toBe(false);
  });

  it('never saves or journals a blank box', async () => {
    const backend = fakeBackend();
    const local = memoryStore();
    const store = new NotebookTextStore(backend, local, 'nb');
    await loaded(store, 0);
    store.set(0, [box('a', 'kept'), box('b', '   ')]);
    expect(store.boxes(0)).toHaveLength(2); // the blank one is still being typed in
    await store.flush();
    expect(backend.db.get(0)).toEqual([box('a', 'kept')]);
  });

  it('replays an unsaved journal entry at open, over IndexedDB', async () => {
    const backend = fakeBackend({ 0: [box('a', 'old')] });
    const local = memoryStore();
    local.setItem('reader.nbtext.nb', JSON.stringify({ 0: [box('a', 'new')], junk: 1 }));
    const store = new NotebookTextStore(backend, local, 'nb');
    await loaded(store, 0);
    expect(store.boxes(0)).toEqual([box('a', 'new')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(backend.db.get(0)).toEqual([box('a', 'new')]);
    expect(local.map.has('reader.nbtext.nb')).toBe(false);
  });

  it('ignores changes to a page that has not loaded', () => {
    const backend = fakeBackend();
    const local = memoryStore();
    const store = new NotebookTextStore(backend, local, 'nb');
    store.set(5, [box('a', 'x')]);
    expect(store.boxes(5)).toBeNull();
    expect(local.map.size).toBe(0);
  });

  it('keeps a failed save journaled, reports it, and saves on the next flush', async () => {
    const backend = fakeBackend();
    const local = memoryStore();
    const errors: unknown[] = [];
    const store = new NotebookTextStore(backend, local, 'nb', (e) => errors.push(e));
    await loaded(store, 0);
    backend.fail(true);
    store.set(0, [box('a', 'x')]);
    await vi.advanceTimersByTimeAsync(600);
    expect(errors).toHaveLength(1);
    expect(local.map.has('reader.nbtext.nb')).toBe(true);
    await expect(store.flush()).rejects.toThrow('disk');
    backend.fail(false);
    await store.flush();
    expect(backend.db.get(0)).toEqual([box('a', 'x')]);
    expect(local.map.has('reader.nbtext.nb')).toBe(false);
  });

  it('keeps the journal when newer text was typed during a save', async () => {
    const backend = fakeBackend();
    const local = memoryStore();
    const store = new NotebookTextStore(backend, local, 'nb');
    await loaded(store, 0);
    let release = () => {};
    const save = backend.save;
    backend.save = (page, boxes) =>
      new Promise((resolve) => (release = () => resolve(save(page, boxes))));
    store.set(0, [box('a', 'x')]);
    const saving = store.flush();
    await vi.advanceTimersByTimeAsync(0); // the save of 'x' is under way
    store.set(0, [box('a', 'xy')]);
    release();
    await saving;
    backend.save = save;
    expect(JSON.parse(local.map.get('reader.nbtext.nb') ?? '{}')).toEqual({ 0: [box('a', 'xy')] });
    await store.flush();
    expect(backend.db.get(0)).toEqual([box('a', 'xy')]);
  });
});

describe('NotebookEmbedStore', () => {
  it('keeps every embed, journals under its own key, and validates the journal', async () => {
    const embed = {
      kind: 'equation' as const,
      bookId: 'b',
      page: 3,
      bbox: [1, 2, 30, 40] as [number, number, number, number],
      label: '3.6',
      x: 10,
      y: 10,
      w: 60,
      h: 20,
    };
    const db = new Map<number, Embed[]>();
    const local = new Map<string, string>([
      ['reader.nbembed.nb', JSON.stringify({ 1: [embed, { kind: 'nope' }] })],
    ]);
    const store = new NotebookEmbedStore(
      {
        load: (p) => Promise.resolve(db.get(p) ?? []),
        save: (p, list) => {
          db.set(p, list);
          return Promise.resolve();
        },
      },
      {
        getItem: (k) => local.get(k) ?? null,
        setItem: (k, v) => void local.set(k, v),
        removeItem: (k) => void local.delete(k),
      },
      'nb',
    );
    expect(store.items(1)).toEqual([embed]); // the malformed one is dropped
    await store.flush();
    expect(db.get(1)).toEqual([embed]);
    expect(local.has('reader.nbembed.nb')).toBe(false);
  });
});
