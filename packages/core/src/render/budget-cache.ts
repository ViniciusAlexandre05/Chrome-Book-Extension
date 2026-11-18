/**
 * LRU cache with a size budget (PLAN.md §4 "Memory-budgeted render cache"). Pure data structure:
 * values are opaque (page bitmaps in the app), each entry declares its `size` (pixels), and
 * `onEvict` frees it. Pinned keys are never evicted (pages on screen); the budget may then be
 * exceeded temporarily, never silently.
 */
export interface BudgetCacheOptions<V> {
  /** Total size allowed for unpinned + pinned entries, plus external usage. */
  budget: number;
  onEvict: (key: string, value: V) => void;
}

interface Entry<V> {
  value: V;
  size: number;
}

export class BudgetCache<V> {
  // Map iteration order is insertion order: re-inserting on use makes it an LRU for free.
  private readonly entries = new Map<string, Entry<V>>();
  private readonly pinned = new Set<string>();
  private used = 0;
  private external = 0;
  private budget: number;
  private readonly onEvict: (key: string, value: V) => void;

  constructor(opts: BudgetCacheOptions<V>) {
    this.budget = opts.budget;
    this.onEvict = opts.onEvict;
  }

  get size(): number {
    return this.used;
  }

  get count(): number {
    return this.entries.size;
  }

  /** Room left under the budget (negative when over, e.g. too much pinned). */
  get free(): number {
    return this.budget - this.used - this.external;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  /** The value, marking it most recently used. */
  get(key: string): V | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    this.entries.delete(key);
    this.entries.set(key, e);
    return e.value;
  }

  /** The value without touching recency (for scans). */
  peek(key: string): V | undefined {
    return this.entries.get(key)?.value;
  }

  keys(): string[] {
    return [...this.entries.keys()];
  }

  /** Adds or replaces an entry (the replaced value is evicted), then trims to the budget. */
  set(key: string, value: V, size: number): void {
    if (!(size >= 0)) throw new RangeError(`bad size ${size}`);
    const old = this.entries.get(key);
    if (old) {
      this.entries.delete(key);
      this.used -= old.size;
      if (old.value !== value) this.onEvict(key, old.value);
    }
    this.entries.set(key, { value, size });
    this.used += size;
    this.trim();
  }

  delete(key: string): boolean {
    const e = this.entries.get(key);
    if (!e) return false;
    this.entries.delete(key);
    this.used -= e.size;
    this.pinned.delete(key);
    this.onEvict(key, e.value);
    return true;
  }

  /** Exactly these keys are protected from eviction from now on. */
  setPinned(keys: Iterable<string>): void {
    this.pinned.clear();
    for (const k of keys) this.pinned.add(k);
    this.trim();
  }

  /** Memory used outside the cache that shares its budget (e.g. on-screen canvases). */
  setExternalUsage(size: number): void {
    this.external = Math.max(0, size);
    this.trim();
  }

  setBudget(budget: number): void {
    this.budget = budget;
    this.trim();
  }

  clear(): void {
    for (const [k, e] of this.entries) this.onEvict(k, e.value);
    this.entries.clear();
    this.pinned.clear();
    this.used = 0;
  }

  /** Evicts least recently used, unpinned entries until within budget (or nothing is evictable). */
  private trim(): void {
    if (this.free >= 0) return;
    for (const [k, e] of this.entries) {
      if (this.free >= 0) break;
      if (this.pinned.has(k)) continue;
      this.entries.delete(k);
      this.used -= e.size;
      this.onEvict(k, e.value);
    }
  }
}
