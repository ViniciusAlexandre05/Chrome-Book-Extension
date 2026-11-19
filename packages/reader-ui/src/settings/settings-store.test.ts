import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncStore } from '../book/position-journal';
import { SettingsStore, type EditableScope, type SettingsLevels } from './settings-store';

function fakeLevels(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  const saves: string[] = [];
  const levels: SettingsLevels = {
    getLevel: async (scope: EditableScope, id = '') => data.get(`${scope}:${id}`),
    saveLevel: async (scope: EditableScope, id: string, values: unknown) => {
      data.set(`${scope}:${id}`, values);
      saves.push(`${scope}:${id}`);
    },
  };
  return { levels, data, saves };
}

function memoryJournal(): SyncStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe('SettingsStore', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resolves global, book and override levels', async () => {
    const { levels } = fakeLevels({
      'global:': { theme: { preset: 'sepia' }, ui: { scale: 1.2 } },
      'book:b1': { theme: { originalColors: true } },
    });
    const store = new SettingsStore(levels, memoryJournal());
    await store.loadGlobal();
    expect(store.getSnapshot().theme.preset).toBe('sepia');
    await store.openBook('b1');
    expect(store.getSnapshot().theme.originalColors).toBe(true);
    await store.closeBook();
    expect(store.getSnapshot().theme.originalColors).toBe(false);

    const overridden = new SettingsStore(levels, null, [{ theme: { preset: 'night' } }]);
    await overridden.loadGlobal();
    expect(overridden.getSnapshot().theme.preset).toBe('night');
  });

  it('applies changes at once, notifies, and saves after a pause', async () => {
    const { levels, saves, data } = fakeLevels();
    const store = new SettingsStore(levels, memoryJournal());
    await store.loadGlobal();
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getSnapshot().theme.preset));
    store.update('global', { theme: { preset: 'dusk' } });
    store.update('global', { theme: { preset: 'night' } });
    expect(seen).toEqual(['dusk', 'night']);
    expect(saves).toEqual([]);
    await vi.advanceTimersByTimeAsync(600);
    expect(saves).toEqual(['global:']);
    expect(data.get('global:')).toEqual({ theme: { preset: 'night' } });
  });

  it('keeps the snapshot object stable until something changes', async () => {
    const store = new SettingsStore(fakeLevels().levels, null);
    await store.loadGlobal();
    const a = store.getSnapshot();
    expect(store.getSnapshot()).toBe(a);
    store.update('global', { ui: { scale: 1.1 } });
    expect(store.getSnapshot()).not.toBe(a);
  });

  it('journals every change synchronously and clears it once saved', async () => {
    const journal = memoryJournal();
    const store = new SettingsStore(fakeLevels().levels, journal);
    await store.loadGlobal();
    store.update('global', { theme: { preset: 'dusk' } });
    expect(journal.data.get('reader.settings.global.')).toBe(
      JSON.stringify({ theme: { preset: 'dusk' } }),
    );
    await store.flush();
    expect(journal.data.size).toBe(0);
  });

  it('recovers a change whose save never landed (immediate reload)', async () => {
    const journal = memoryJournal();
    journal.data.set('reader.settings.global.', JSON.stringify({ theme: { preset: 'night' } }));
    const { levels, data } = fakeLevels({ 'global:': { theme: { preset: 'paper' } } });
    const store = new SettingsStore(levels, journal);
    await store.loadGlobal();
    expect(store.getSnapshot().theme.preset).toBe('night');
    await vi.advanceTimersByTimeAsync(600); // and persists it
    expect(data.get('global:')).toEqual({ theme: { preset: 'night' } });
    expect(journal.data.size).toBe(0);
  });

  it('ignores book-level changes when no book is open', async () => {
    const { levels, saves } = fakeLevels();
    const store = new SettingsStore(levels, memoryJournal());
    await store.loadGlobal();
    store.update('book', { theme: { originalColors: true } });
    expect(store.getSnapshot().theme.originalColors).toBe(false);
    await store.flush();
    expect(saves).toEqual([]);
  });

  it('flushes the previous book when switching books', async () => {
    const { levels, data } = fakeLevels();
    const store = new SettingsStore(levels, memoryJournal());
    await store.openBook('a');
    store.update('book', { theme: { originalColors: true } });
    await store.openBook('b');
    expect(data.get('book:a')).toEqual({ theme: { originalColors: true } });
    expect(store.getSnapshot().theme.originalColors).toBe(false);
  });

  it('reset removes a setting so the global value applies again', async () => {
    const { levels } = fakeLevels({ 'global:': { theme: { preset: 'sepia' } } });
    const store = new SettingsStore(levels, null);
    await store.loadGlobal();
    await store.openBook('a');
    store.update('book', { theme: { preset: 'night' } });
    expect(store.getSnapshot().theme.preset).toBe('night');
    store.reset('book', 'theme.preset');
    expect(store.getSnapshot().theme.preset).toBe('sepia');
  });

  it('reports a failed save instead of throwing', async () => {
    const errors: unknown[] = [];
    const store = new SettingsStore(
      {
        getLevel: async () => undefined,
        saveLevel: async () => {
          throw new Error('quota');
        },
      },
      null,
    );
    store.onError = (e) => errors.push(e);
    await store.loadGlobal();
    store.update('global', { ui: { scale: 1.3 } });
    await expect(store.flush()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
  });
});
