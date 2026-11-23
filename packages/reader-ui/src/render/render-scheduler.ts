import {
  BudgetCache,
  bestCachedWidth,
  parseRenderKey,
  renderKey,
  type RenderClip,
  type WantedRender,
} from '@reader/core';

/** Produces page bitmaps (PDF.js in the app, a fake in tests). */
export interface RenderBackend {
  /**
   * A bitmap of `page` rendered `width` device px wide, in the page's own colors; only the
   * `clip` rectangle of it when given (high-zoom detail).
   */
  render(page: number, width: number, signal: AbortSignal, clip?: RenderClip): Promise<ImageBitmap>;
  /** Frees the backend's resources for a page no longer cached anywhere (PDF.js page.cleanup). */
  cleanupPage(page: number): void;
}

/** Renders at once: enough to overlap work, few enough that visible pages finish first. */
const CONCURRENCY = 2;

interface Job {
  key: string;
  page: number;
  width: number;
  clip: RenderClip | undefined;
  abort: AbortController;
}

/**
 * Render scheduler + memory-budgeted cache (PLAN.md §4, T1.1.4). The scroller declares what it
 * wants each frame (`setWanted`, highest priority first); the scheduler cancels work that's no
 * longer wanted, runs the rest in order, and keeps results in an LRU of ImageBitmaps bounded by a
 * pixel budget. Wanted entries are pinned; on-screen canvases count against the same budget.
 */
export class RenderScheduler {
  private readonly backend: RenderBackend;
  private readonly cache: BudgetCache<ImageBitmap>;
  /** Cached widths per page, to find the best available bitmap quickly. */
  private readonly widths = new Map<number, Set<number>>();
  private readonly running = new Map<string, Job>();
  private queue: WantedRender[] = [];
  private readonly listeners = new Set<(page: number, width: number) => void>();
  /** Detail (clipped) renders cached per page, so a page is cleaned up only when all are gone. */
  private readonly tiles = new Map<number, number>();
  private destroyed = false;
  private failures = 0;
  onError: ((err: unknown) => void) | null = null;

  constructor(backend: RenderBackend, budgetBytes: number) {
    this.backend = backend;
    this.cache = new BudgetCache<ImageBitmap>({
      budget: budgetBytes / 4, // RGBA: 4 bytes per pixel
      onEvict: (key, bitmap) => this.evicted(key, bitmap),
    });
  }

  /** Called when a render lands in the cache. Returns an unsubscribe function. */
  onReady(listener: (page: number, width: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The renders that should exist now, in priority order. Replaces the previous set. */
  /**
   * What a page scroller wants this frame; replaces that scroller's previous list. With split
   * panes (T1.4.1) each scroller is its own `owner` and the lists are merged by priority.
   */
  setWanted(wanted: readonly WantedRender[], owner = 'primary'): void {
    if (wanted.length) this.primary.set(owner, wanted);
    else this.primary.delete(owner);
    this.apply();
  }

  /**
   * Renders another consumer needs (equation popups, crop prefetch), kept across the scroller's
   * per-frame `setWanted`; replaces that owner's previous list. Merged by priority.
   */
  setExtra(owner: string, wanted: readonly WantedRender[]): void {
    if (wanted.length) this.extras.set(owner, wanted);
    else this.extras.delete(owner);
    this.apply();
  }

  /** Cached bitmap for an exact request (page, width, optional clip), or null. */
  exact(page: number, width: number, clip?: RenderClip): ImageBitmap | null {
    return this.cache.get(renderKey(page, width, clip)) ?? null;
  }

  private readonly primary = new Map<string, readonly WantedRender[]>();
  private readonly external = new Map<string, number>();
  private readonly extras = new Map<string, readonly WantedRender[]>();

  private apply(): void {
    if (this.destroyed) return;
    // Stable merge by priority: the scroller's order within a priority is kept.
    const wanted = [...this.primary.values(), ...this.extras.values()]
      .flat()
      .map((w, i) => ({ w, i }))
      .sort((a, b) => a.w.priority - b.w.priority || a.i - b.i)
      .map((x) => x.w);
    const keys = new Set(wanted.map((w) => renderKey(w.page, w.width, w.clip)));
    this.cache.setPinned(keys);
    for (const [key, job] of this.running) {
      if (!keys.has(key)) {
        job.abort.abort();
        this.running.delete(key);
      }
    }
    this.queue = wanted.filter((w) => {
      const key = renderKey(w.page, w.width, w.clip);
      return !this.cache.has(key) && !this.running.has(key);
    });
    this.pump();
  }

  /** Best bitmap available for `page` near `width` (exact, larger, else smaller), or null. */
  best(page: number, width: number): { bitmap: ImageBitmap; width: number } | null {
    const available = this.widths.get(page);
    if (!available?.size) return null;
    const w = bestCachedWidth([...available], width);
    if (w === null) return null;
    const bitmap = this.cache.get(renderKey(page, w));
    return bitmap ? { bitmap, width: w } : null;
  }

  /** A cached detail render, exactly as requested, or null. */
  detail(page: number, width: number, clip: RenderClip): ImageBitmap | null {
    return this.cache.get(renderKey(page, width, clip)) ?? null;
  }

  /** Pixels held outside the cache that share its budget (the visible page canvases). */
  setExternalPixels(pixels: number, owner = 'primary'): void {
    if (pixels > 0) this.external.set(owner, pixels);
    else this.external.delete(owner);
    let total = 0;
    for (const px of this.external.values()) total += px;
    this.cache.setExternalUsage(total);
  }

  /** Bytes held by cached bitmaps (for the bench and dev overlay). */
  cachedBytes(): number {
    return this.cache.size * 4;
  }

  destroy(): void {
    this.destroyed = true;
    for (const job of this.running.values()) job.abort.abort();
    this.running.clear();
    this.queue = [];
    this.listeners.clear();
    this.cache.clear();
  }

  private pump(): void {
    while (!this.destroyed && this.running.size < CONCURRENCY && this.queue.length > 0) {
      const next = this.queue.shift();
      if (!next) break;
      const key = renderKey(next.page, next.width, next.clip);
      if (this.cache.has(key) || this.running.has(key)) continue;
      this.start({
        key,
        page: next.page,
        width: next.width,
        clip: next.clip,
        abort: new AbortController(),
      });
    }
  }

  private start(job: Job): void {
    this.running.set(job.key, job);
    this.backend.render(job.page, job.width, job.abort.signal, job.clip).then(
      (bitmap) => {
        const current = this.running.get(job.key) === job;
        if (current) this.running.delete(job.key);
        if (!current || this.destroyed) {
          bitmap.close();
        } else {
          this.failures = 0;
          if (job.clip) {
            this.tiles.set(job.page, (this.tiles.get(job.page) ?? 0) + 1);
          } else {
            let set = this.widths.get(job.page);
            if (!set) this.widths.set(job.page, (set = new Set()));
            set.add(job.width);
          }
          this.cache.set(job.key, bitmap, bitmap.width * bitmap.height);
          // It may have been evicted at once if the budget is exhausted by pinned pages.
          if (this.cache.has(job.key)) for (const l of this.listeners) l(job.page, job.width);
        }
        this.pump();
      },
      (err: unknown) => {
        if (this.running.get(job.key) === job) this.running.delete(job.key);
        if (!job.abort.signal.aborted) {
          // Report, but don't retry in a tight loop: the next scroll asks again.
          if (this.failures++ < 3) this.onError?.(err);
        }
        this.pump();
      },
    );
  }

  private evicted(key: string, bitmap: ImageBitmap): void {
    bitmap.close();
    const parsed = parseRenderKey(key);
    if (!parsed) return;
    if (parsed.clipped) {
      const n = (this.tiles.get(parsed.page) ?? 1) - 1;
      if (n > 0) this.tiles.set(parsed.page, n);
      else this.tiles.delete(parsed.page);
    } else {
      this.widths.get(parsed.page)?.delete(parsed.width);
    }
    const set = this.widths.get(parsed.page);
    if (set?.size === 0) this.widths.delete(parsed.page);
    if (!this.widths.has(parsed.page) && !this.tiles.has(parsed.page)) {
      const busy = [...this.running.values()].some((j) => j.page === parsed.page);
      if (!busy) this.backend.cleanupPage(parsed.page);
    }
  }
}
