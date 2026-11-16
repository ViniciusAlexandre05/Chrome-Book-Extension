import type { FsFileHandle } from './fs-access';

/**
 * Persisted reopenable file references. These are local, per-device platform state (a file
 * handle can't be transferred), so they live in their own tiny database rather than in the
 * synced Dexie schema; `Book` records only keep the key.
 */
export type StoredHandle =
  | { readonly kind: 'fs'; readonly handle: FsFileHandle }
  | { readonly kind: 'url'; readonly url: string };

const DB_NAME = 'reader-platform';
const STORE = 'handles';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export interface HandleStorage {
  put(key: string, value: StoredHandle): Promise<void>;
  get(key: string): Promise<StoredHandle | undefined>;
  delete(key: string): Promise<void>;
}

export class HandleStore implements HandleStorage {
  private db: Promise<IDBDatabase> | null = null;

  constructor(private readonly idb: IDBFactory) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const req = this.idb.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error(`Can't open ${DB_NAME}`));
    });
    return this.db;
  }

  private async store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    const db = await this.open();
    return db.transaction(STORE, mode).objectStore(STORE);
  }

  async put(key: string, value: StoredHandle): Promise<void> {
    await request((await this.store('readwrite')).put(value, key));
  }

  async get(key: string): Promise<StoredHandle | undefined> {
    return request((await this.store('readonly')).get(key)) as Promise<StoredHandle | undefined>;
  }

  async delete(key: string): Promise<void> {
    await request((await this.store('readwrite')).delete(key));
  }
}
