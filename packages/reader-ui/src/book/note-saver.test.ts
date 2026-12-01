import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTE_SAVE_DELAY_MS, NoteSaver } from './note-saver';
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

const KEY = 'reader.notes.book';

describe('NoteSaver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('saves each note once after typing pauses', async () => {
    const saved: [string, string][] = [];
    const s = new NoteSaver(async (l, t) => void saved.push([l, t]), memoryStore(), 'book');
    s.update('3.6', 'r');
    s.update('3.6', 'ro');
    s.update('4.1', 'x');
    s.update('3.6', 'rot');
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS);
    expect(saved).toEqual([
      ['4.1', 'x'],
      ['3.6', 'rot'],
    ]);
  });

  it('journals every keystroke synchronously and clears it once saved', async () => {
    const store = memoryStore();
    const s = new NoteSaver(async () => {}, store, 'book');
    s.update('3.6', 'rotation');
    expect(JSON.parse(store.data.get(KEY) ?? '{}')).toEqual({ '3.6': 'rotation' });
    await s.flush('3.6');
    expect(store.data.has(KEY)).toBe(false);
  });

  it('flush(label) saves that note now; flush() saves all', async () => {
    const saved: string[] = [];
    const s = new NoteSaver(async (l) => void saved.push(l), memoryStore(), 'book');
    s.update('1.1', 'a');
    s.update('1.2', 'b');
    await s.flush('1.2');
    expect(saved).toEqual(['1.2']);
    await s.flush();
    expect(saved).toEqual(['1.2', '1.1']);
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS * 2);
    expect(saved).toHaveLength(2);
  });

  it('keeps a draft typed during a save in the journal', async () => {
    const store = memoryStore();
    let release = () => {};
    const s = new NoteSaver(() => new Promise<void>((r) => (release = r)), store, 'book');
    s.update('3.6', 'one');
    const pending = s.flush('3.6');
    s.update('3.6', 'one two');
    release();
    await pending;
    expect(s.draft('3.6')).toBe('one two');
    expect(JSON.parse(store.data.get(KEY) ?? '{}')).toEqual({ '3.6': 'one two' });
  });

  it('a failed save keeps the draft and reports the error', async () => {
    const store = memoryStore();
    const errors: unknown[] = [];
    const s = new NoteSaver(
      () => Promise.reject(new Error('quota')),
      store,
      'book',
      (e) => errors.push(e),
    );
    s.update('3.6', 'keep me');
    await s.flush();
    expect(errors).toHaveLength(1);
    expect(s.draft('3.6')).toBe('keep me');
    expect(store.data.has(KEY)).toBe(true);
  });

  it('recovers drafts an unload cut off, and saves them again', async () => {
    const store = memoryStore();
    store.data.set(KEY, JSON.stringify({ '3.6': 'from last time', bad: 7 }));
    const saved: [string, string][] = [];
    const s = new NoteSaver(async (l, t) => void saved.push([l, t]), store, 'book');
    expect(s.recover()).toEqual({ '3.6': 'from last time' });
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS);
    expect(saved).toEqual([['3.6', 'from last time']]);
  });

  it('ignores an unreadable journal', () => {
    const store = memoryStore();
    store.data.set(KEY, '{not json');
    const s = new NoteSaver(async () => {}, store, 'book');
    expect(s.recover()).toEqual({});
  });

  it('works without storage (private mode)', async () => {
    const saved: string[] = [];
    const s = new NoteSaver(async (_l, t) => void saved.push(t), null, 'book');
    s.update('3.6', 'x');
    await s.flush();
    expect(saved).toEqual(['x']);
  });

  it('text and handwriting journals are separate (T2.3.2)', () => {
    const store = memoryStore();
    const text = new NoteSaver(async () => {}, store, 'book');
    const ink = new NoteSaver(
      async () => {},
      store,
      'book',
      () => {},
      'noteInk',
    );
    text.update('1.1', 'typed');
    ink.update('1.1', 'AQID');
    expect(new NoteSaver(async () => {}, store, 'book').recover()).toEqual({ '1.1': 'typed' });
    expect(
      new NoteSaver(
        async () => {},
        store,
        'book',
        () => {},
        'noteInk',
      ).recover(),
    ).toEqual({
      '1.1': 'AQID',
    });
  });
});
