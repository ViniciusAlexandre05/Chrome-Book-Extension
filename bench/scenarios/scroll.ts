import type { Page } from '@playwright/test';
import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import { encodeStrokes } from '../../packages/core/src/ink/codec.ts';
import { denseInkPage } from '../../packages/core/src/ink/test-strokes.ts';
import type { BenchContext, Scenario } from '../lib/context.ts';

/** Pages 1–200 of the long book carry dense ink in `scroll-1000-inked` (§5.4). */
const INKED_PAGES = 200;

/**
 * Writes dense ink on the first `INKED_PAGES` pages straight into IndexedDB, the way the app
 * stores it (one `pageInk` record per page), for the book that is open. Returns the stored MB.
 */
async function seedInk(page: Page): Promise<number> {
  // 20 distinct pages, cycled: encoding all 200 in node adds nothing but transfer time.
  const pages = Array.from({ length: 20 }, (_, s) => [...encodeStrokes(denseInkPage(s))]);
  return page.evaluate(
    async ({ pages, count }) => {
      type Req<T> = { result: T; onsuccess: (() => void) | null; onerror: (() => void) | null };
      const g = globalThis as unknown as {
        indexedDB: { open(name: string): Req<IDB> };
        crypto: { randomUUID(): string };
      };
      type Store = { getAll(): Req<{ id: string }[]>; put(v: unknown): Req<unknown> };
      type Tx = {
        objectStore(n: string): Store;
        oncomplete: (() => void) | null;
        onerror: (() => void) | null;
      };
      type IDB = { transaction(s: string[], mode: string): Tx; close(): void };
      const done = <T>(r: Req<T>) =>
        new Promise<T>((res, rej) => {
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(new Error('idb request failed'));
        });
      const db = await done(g.indexedDB.open('reader'));
      const books = await done(db.transaction(['books'], 'readonly').objectStore('books').getAll());
      const bookId = books[0]?.id;
      if (!bookId || books.length !== 1) throw new Error('expected exactly one book');
      const tx = db.transaction(['pageInk'], 'readwrite');
      const store = tx.objectStore('pageInk');
      const now = Date.now();
      let bytes = 0;
      for (let p = 0; p < count; p++) {
        const strokes = Uint8Array.from(pages[p % pages.length] ?? []);
        bytes += strokes.length;
        store.put({
          id: g.crypto.randomUUID(),
          bookId,
          page: p,
          strokes,
          createdAt: now,
          updatedAt: now,
          deleted: false,
        });
      }
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(new Error('idb write failed'));
      });
      db.close();
      return bytes / (1024 * 1024);
    },
    { pages, count: INKED_PAGES },
  );
}

async function openLongBook(ctx: BenchContext, theme?: string): Promise<void> {
  const themeParam = theme ? `theme=${theme}&` : '';
  await ctx.page.goto(
    `${ctx.baseUrl}?${themeParam}file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`,
  );
  await ctx.markTime('first-page-rendered');
  await ctx.markTime('book-settled', 30_000); // page sizes measured: final layout
}

/**
 * §4/§5.4: scroll the 1,000-page book continuously, at reading speed then a fast fling (which
 * exercises the low-res first stage), then jump to the end. Frame times are sampled during the
 * scrolling; heap after the end of the book has rendered.
 */
function scrollScenario(name: string, { theme, inked }: { theme?: string; inked?: boolean } = {}): Scenario {
  const what = [theme && ` in ${theme}`, inked && ` with dense ink on pages 1–${INKED_PAGES}`]
    .filter(Boolean)
    .join('');
  return {
    name,
    description: `Scroll the 1,000-page book${what}: 3 s at 800 px/s, 3 s at 4,000 px/s, jump to end`,
    async run(ctx) {
      await servePdf(ctx.page, 'long-book');
      await openLongBook(ctx, theme);
      let inkStoredMB: number | undefined;
      if (inked) {
        // Ink comes from storage, as after a real reload (§5.1 "loaded when a page is visible").
        inkStoredMB = await seedInk(ctx.page);
        await openLongBook(ctx, theme);
        await ctx.page
          .locator('.page-scroller__page[data-page="0"][data-ink-strokes]')
          .first()
          .waitFor({ timeout: 10_000 });
      }
      let maxNodes = 0;
      const frames = await ctx.measureFrames(async () => {
        maxNodes = await ctx.page.evaluate(async () => {
          type El = { scrollTop: number; scrollHeight: number };
          const doc = (
            globalThis as unknown as {
              document: {
                querySelector(s: string): El | null;
                querySelectorAll(s: string): { length: number };
              };
            }
          ).document;
          const raf = (
            globalThis as unknown as { requestAnimationFrame(cb: (t: number) => void): number }
          ).requestAnimationFrame;
          const el = doc.querySelector('.page-scroller');
          if (!el) throw new Error('no scroller');
          let nodes = 0;
          const run = (pxPerSec: number, ms: number) =>
            new Promise<void>((resolve) => {
              const start = performance.now();
              let last = start;
              const step = (t: number) => {
                el.scrollTop += (pxPerSec * (t - last)) / 1000;
                last = t;
                nodes = Math.max(nodes, doc.querySelectorAll('.page-scroller__page').length);
                if (t - start < ms) raf(step);
                else resolve();
              };
              raf(step);
            });
          await run(800, 3000);
          await run(4000, 3000);
          return nodes;
        });
      });
      // End of the book: jump there and let the full-quality pass finish.
      await ctx.page.evaluate(() => {
        const doc = (
          globalThis as unknown as {
            document: {
              querySelector(s: string): { scrollTop: number; scrollHeight: number } | null;
            };
          }
        ).document;
        const el = doc.querySelector('.page-scroller');
        if (el) el.scrollTop = el.scrollHeight;
      });
      await ctx.page.waitForTimeout(1500);
      return {
        ...frames,
        ...(await ctx.longTasks()),
        heapUsedMB: await ctx.heapUsedMB(),
        pageNodesMax: maxNodes,
        ...(inkStoredMB === undefined ? {} : { inkStoredMB }),
      };
    },
  };
}

export const scroll1000 = scrollScenario('scroll-1000');
/** T1.1.6: the scroll budgets hold in the Night theme (recolor filter on every page draw). */
export const scroll1000Night = scrollScenario('scroll-1000-night', { theme: 'night' });
/** T1.5.5: the scroll budgets hold with ink loaded from storage on 200 pages (§5.4). */
export const scroll1000Inked = scrollScenario('scroll-1000-inked', { inked: true });
