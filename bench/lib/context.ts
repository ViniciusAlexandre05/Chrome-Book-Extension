import type { CDPSession, Page } from '@playwright/test';
import type { ProbeState } from './probe.ts';
import { frameStats, type FrameStats } from './stats.ts';
import type { Metrics } from './budgets.ts';

/** What a scenario gets to drive the page and read measurements. */
export class BenchContext {
  // Plain fields, not parameter properties: Node runs bench/ with type stripping only.
  readonly page: Page;
  readonly baseUrl: string;
  private readonly cdp: CDPSession;

  constructor(page: Page, cdp: CDPSession, baseUrl: string) {
    this.page = page;
    this.cdp = cdp;
    this.baseUrl = baseUrl;
  }

  /** Samples rAF deltas while `action` runs. */
  async measureFrames(action: () => Promise<void>): Promise<FrameStats> {
    await this.page.evaluate(() => {
      const s = (globalThis as unknown as { __bench: ProbeState }).__bench;
      s.frames = [];
      s.sampling = true;
    });
    await action();
    const frames = await this.page.evaluate(() => {
      const s = (globalThis as unknown as { __bench: ProbeState }).__bench;
      s.sampling = false;
      return s.frames;
    });
    return frameStats(frames);
  }

  /**
   * Long tasks (all are ≥ 50 ms) since the page loaded, or since `since` (a page
   * `performance.now()` time) for scenarios that budget only one phase.
   */
  async longTasks(since = 0): Promise<{ longTaskCount: number; longTaskMaxMs: number }> {
    const all = await this.page.evaluate(
      () => (globalThis as unknown as { __bench: ProbeState }).__bench.longTasks,
    );
    const tasks = all.filter((t) => t.start >= since);
    return {
      longTaskCount: tasks.length,
      longTaskMaxMs: tasks.reduce((m, t) => Math.max(m, t.duration), 0),
    };
  }

  /** JS heap in use after a forced GC, in MB (via CDP, so it's the real number, not a bucket). */
  async heapUsedMB(): Promise<number> {
    await this.cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await this.cdp.send('Performance.getMetrics');
    const used = metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? Number.NaN;
    return used / 2 ** 20;
  }

  /**
   * Time of a `performance.mark(name)` set by the app, in ms since navigation start. Waits for it,
   * so a mark that never comes fails the scenario instead of hanging the run.
   */
  async markTime(name: string, timeoutMs = 10_000): Promise<number> {
    await this.page.waitForFunction(
      (n) => performance.getEntriesByName(n, 'mark').length > 0,
      name,
      { timeout: timeoutMs },
    );
    return this.page.evaluate(
      (n) => performance.getEntriesByName(n, 'mark')[0]?.startTime ?? NaN,
      name,
    );
  }
}

export interface Scenario {
  name: string;
  description: string;
  /** Returns metrics; names must match `bench/budgets.json`. Marks are reported as `mark:<name>`. */
  run(ctx: BenchContext): Promise<Metrics>;
}
