import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { HandleStore } from './handle-store';

describe('HandleStore (IndexedDB)', () => {
  it('puts, gets and deletes entries', async () => {
    const store = new HandleStore(new IDBFactory());
    expect(await store.get('a')).toBeUndefined();

    await store.put('a', { kind: 'url', url: 'https://example.org/a.pdf' });
    expect(await store.get('a')).toEqual({ kind: 'url', url: 'https://example.org/a.pdf' });

    await store.put('a', { kind: 'url', url: 'https://example.org/b.pdf' });
    expect(await store.get('a')).toEqual({ kind: 'url', url: 'https://example.org/b.pdf' });

    await store.delete('a');
    expect(await store.get('a')).toBeUndefined();
  });

  it('persists across store instances sharing a database', async () => {
    const idb = new IDBFactory();
    await new HandleStore(idb).put('k', { kind: 'url', url: 'u' });
    expect(await new HandleStore(idb).get('k')).toEqual({ kind: 'url', url: 'u' });
  });
});
