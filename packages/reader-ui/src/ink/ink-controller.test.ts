import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeStrokes, type InkStroke } from '@reader/core';
import type { SyncStore } from '../book/position-journal';
import { InkController, INK_SAVE_DELAY_MS, type InkBackend } from './ink-controller';
import { InkJournal } from './ink-journal';

function memoryStore(): SyncStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const PRESETS = { pen: [{ slot: 0, width: 1 }], highlighter: [{ slot: 0, width: 10 }] };
const STYLE = { tool: 'pen' as const, slot: 0, width: 1 };
const line = (x: number) => new Float32Array([x, 10, 0.5, x + 20, 30, 0.5, x + 40, 10, 0.5]);
const stored = (...xs: number[]): Uint8Array =>
  encodeStrokes(xs.map((x): InkStroke => ({ ...STYLE, points: line(x) })));

function setup(initial: Record<number, Uint8Array> = {}, store = memoryStore()) {
  const db = new Map<number, Uint8Array>(Object.entries(initial).map(([k, v]) => [Number(k), v]));
  const saves: [number, number | null][] = [];
  const errors: unknown[] = [];
  let failSaves = false;
  let loadDelay = 0;
  const backend: InkBackend = {
    async load(page) {
      if (loadDelay) await new Promise((r) => setTimeout(r, loadDelay));
      return db.get(page) ?? null;
    },
    async save(page, bytes) {
      if (failSaves) throw new Error('disk full');
      saves.push([page, bytes ? bytes.length : null]);
      if (bytes) db.set(page, bytes);
      else db.delete(page);
    },
  };
  const journal = new InkJournal(store, 'book');
  const ink = new InkController(PRESETS, {
    backend,
    journal,
    onError: (e) => errors.push(e),
  });
  return {
    ink,
    db,
    saves,
    errors,
    store,
    journal,
    failSaves: (v: boolean) => (failSaves = v),
    slowLoads: (ms: number) => (loadDelay = ms),
  };
}

describe('InkController persistence', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('loads a page when a view shows it, and tells the views', async () => {
    const t = setup({ 3: stored(0, 100) });
    const seen: number[] = [];
    t.ink.subscribe((p, change) => change === null && seen.push(p));
    t.ink.show(3);
    await vi.runAllTimersAsync();
    expect(t.ink.strokes(3)).toHaveLength(2);
    expect(seen).toEqual([3]);
    expect(t.ink.dirty(3)).toBe(false);
  });

  it('journals a change right away and saves it once after a pause', async () => {
    const t = setup();
    t.ink.show(0);
    await vi.runAllTimersAsync();
    t.ink.commit(0, line(0), STYLE);
    t.ink.commit(0, line(50), STYLE);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.journal.entries().get(0)).toBeInstanceOf(Uint8Array);
    expect(t.saves).toEqual([]);
    await vi.advanceTimersByTimeAsync(INK_SAVE_DELAY_MS);
    expect(t.saves).toHaveLength(1);
    expect(t.journal.entries().size).toBe(0); // landed: the journal entry is gone
    expect(t.ink.dirty(0)).toBe(false);
  });

  it('a hidden page is saved and dropped; shown again it comes back from storage', async () => {
    const t = setup();
    t.ink.show(1);
    await vi.runAllTimersAsync();
    t.ink.commit(1, line(0), STYLE);
    t.ink.hide(1);
    await vi.runAllTimersAsync();
    expect(t.saves).toHaveLength(1); // saved at once, not after the pause
    expect(t.ink.strokes(1)).toHaveLength(0); // out of memory
    t.ink.show(1);
    await vi.runAllTimersAsync();
    expect(t.ink.strokes(1)).toHaveLength(1);
  });

  it('a page another pane still shows stays loaded', async () => {
    const t = setup({ 2: stored(0) });
    t.ink.show(2);
    t.ink.show(2);
    await vi.runAllTimersAsync();
    t.ink.hide(2);
    await vi.runAllTimersAsync();
    expect(t.ink.strokes(2)).toHaveLength(1);
  });

  it('journaled pages of a cut-off session are saved at open and loaded from there', async () => {
    const store = memoryStore();
    new InkJournal(store, 'book').set(4, stored(0, 30, 60));
    const t = setup({ 4: stored(0) }, store);
    t.ink.show(4);
    await vi.runAllTimersAsync();
    expect(t.ink.strokes(4)).toHaveLength(3);
    expect(t.saves).toEqual([[4, expect.any(Number)]]);
    expect(t.journal.entries().size).toBe(0);
  });

  it('a failed save stays journaled and dirty; the next flush saves it', async () => {
    const t = setup();
    t.ink.show(0);
    await vi.runAllTimersAsync();
    t.failSaves(true);
    t.ink.commit(0, line(0), STYLE);
    await vi.runAllTimersAsync();
    expect(t.errors).toHaveLength(1);
    expect(t.ink.dirty(0)).toBe(true);
    expect(t.journal.entries().size).toBe(1);
    t.failSaves(false);
    await t.ink.flush();
    expect(t.ink.dirty(0)).toBe(false);
    expect(t.db.has(0)).toBe(true);
    expect(t.journal.entries().size).toBe(0);
  });

  it('strokes written before the page finished loading go on top of the stored ones', async () => {
    const t = setup({ 5: stored(0, 30) });
    t.slowLoads(50);
    t.ink.show(5);
    t.ink.commit(5, line(200), STYLE);
    await vi.runAllTimersAsync();
    const strokes = t.ink.strokes(5);
    expect(strokes).toHaveLength(3);
    expect(strokes[2]?.points[0]).toBe(200);
    expect(t.db.get(5)?.length).toBeGreaterThan(stored(0, 30).length); // saved merged
  });

  it('erasing everything removes the page record', async () => {
    const t = setup({ 6: stored(0) });
    t.ink.show(6);
    await vi.runAllTimersAsync();
    const g = t.ink.beginErase(6);
    g.move(0, 10, 40, 10, 6);
    g.end();
    await vi.runAllTimersAsync();
    expect(t.saves).toEqual([[6, null]]);
    expect(t.db.has(6)).toBe(false);
  });

  it('an unreadable record is never overwritten', async () => {
    const t = setup({ 7: new Uint8Array([9, 9, 9]) });
    t.ink.show(7);
    await vi.runAllTimersAsync();
    expect(t.errors).toHaveLength(1);
    t.ink.commit(7, line(0), STYLE);
    await vi.runAllTimersAsync();
    await t.ink.flush();
    expect(t.saves).toEqual([]);
    expect([...(t.db.get(7) ?? [])]).toEqual([9, 9, 9]);
  });

  it('journalNow writes every unsaved page synchronously (pagehide)', async () => {
    const t = setup();
    t.ink.show(0);
    t.ink.show(1);
    await vi.runAllTimersAsync();
    t.ink.commit(0, line(0), STYLE);
    t.ink.commit(1, line(0), STYLE);
    t.ink.journalNow();
    expect([...t.journal.entries().keys()].sort()).toEqual([0, 1]);
  });

  it('undo is a change too (saved), and closing the book saves what is pending', async () => {
    const t = setup();
    t.ink.show(0);
    await vi.runAllTimersAsync();
    t.ink.commit(0, line(0), STYLE);
    await vi.runAllTimersAsync();
    t.ink.undo();
    await t.ink.close();
    expect(t.saves.at(-1)).toEqual([0, null]);
  });

  it('a page without ink loads silently (no repaint of plain pages)', async () => {
    const t = setup();
    const seen: number[] = [];
    t.ink.subscribe((p) => seen.push(p));
    t.ink.show(3);
    await vi.runAllTimersAsync();
    expect(seen).toEqual([]);
    expect(t.ink.dirty(3)).toBe(false);
  });

  it('keeps loading and saving after close (StrictMode closes and reuses the controller)', async () => {
    const t = setup({ 8: stored(0) });
    await t.ink.close();
    t.ink.show(8);
    await vi.runAllTimersAsync();
    expect(t.ink.strokes(8)).toHaveLength(1);
    t.ink.commit(8, line(50), STYLE);
    await vi.runAllTimersAsync();
    expect(t.saves).toEqual([[8, expect.any(Number) as number]]);
  });
});
