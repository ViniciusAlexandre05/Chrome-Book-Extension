import type { Scenario } from '../lib/context.ts';

/**
 * Placeholder until the viewer exists (T1.0.6): loads the app, then samples an idle second.
 * Proves the whole pipeline: marks, frames, long tasks, heap, budget check.
 */
export const placeholder: Scenario = {
  name: 'placeholder',
  description: 'Load the web harness and stay idle for 1 s',
  async run(ctx) {
    await ctx.page.goto(ctx.baseUrl);
    const appReady = await ctx.markTime('app-ready');
    const frames = await ctx.measureFrames(() => ctx.page.waitForTimeout(1000));
    return {
      'mark:app-ready': appReady,
      ...frames,
      ...(await ctx.longTasks()),
      heapUsedMB: await ctx.heapUsedMB(),
    };
  },
};
