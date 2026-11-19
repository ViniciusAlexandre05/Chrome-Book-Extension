import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { Scenario } from '../lib/context.ts';

/** The few IndexedDB calls used below, typed structurally (no DOM lib in bench/). */
interface IDBFactoryLike {
  open(name: string): {
    result: {
      transaction(
        store: string,
        mode: 'readwrite',
      ): {
        objectStore(name: string): { clear(): void };
        oncomplete: (() => void) | null;
        onerror: (() => void) | null;
        error: unknown;
      };
    };
    onsuccess: (() => void) | null;
    onerror: (() => void) | null;
    error: unknown;
  };
}

/**
 * §3.5: the chapter being read gets its links within about a second. Opens the 1,000-page book
 * in the middle (p. 500) and measures from the first page on screen to the first index batch
 * (the pages around it); long tasks must stay at zero while indexing runs.
 */
export const indexNearby: Scenario = {
  name: 'index-nearby',
  description: 'Open the 1,000-page book at p. 500; time until the pages around it are indexed',
  async run(ctx) {
    await servePdf(ctx.page, 'long-book');
    const url = `${ctx.baseUrl}?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`;
    // First visit stores the book; jump to p. 500 so the measured open starts mid-book.
    await ctx.page.goto(url);
    await ctx.markTime('first-page-rendered');
    await ctx.page.keyboard.press('g');
    await ctx.page.keyboard.type('500');
    await ctx.page.keyboard.press('Enter');
    await ctx.page.waitForTimeout(1500); // the position is saved
    // Fresh index: drop what the first visit built, then reopen.
    await ctx.page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        // Typed via globalThis: bench/ is typechecked without the DOM lib.
        const idb = (globalThis as unknown as { indexedDB: IDBFactoryLike }).indexedDB;
        const req = idb.open('reader');
        req.onsuccess = () => {
          const tx = req.result.transaction('equationIndex', 'readwrite');
          tx.objectStore('equationIndex').clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });
    await ctx.page.reload();
    const firstPage = await ctx.markTime('first-page-rendered');
    const nearby = await ctx.markTime('index-nearby', 15_000);
    return { nearbyIndexedMs: nearby - firstPage, ...(await ctx.longTasks()) };
  },
};
