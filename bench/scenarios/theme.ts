import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { Scenario } from '../lib/context.ts';

/**
 * §10.2 "Switch theme ≤ 200 ms": from choosing Night in the Appearance menu to the visible
 * pages being redrawn in it (marks `theme-switch-start` → `theme-applied`).
 */
export const themeSwitch: Scenario = {
  name: 'theme-switch',
  description: 'Paper → Night from the Appearance menu, with the 1,000-page book open',
  async run(ctx) {
    await servePdf(ctx.page, 'long-book');
    await ctx.page.goto(`${ctx.baseUrl}?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
    await ctx.markTime('first-page-rendered');
    await ctx.page.getByRole('button', { name: 'Appearance' }).click();
    await ctx.page.getByRole('radio', { name: 'Night' }).check();
    const applied = await ctx.markTime('theme-applied');
    const start = await ctx.markTime('theme-switch-start');
    return { themeSwitchMs: applied - start, ...(await ctx.longTasks()) };
  },
};
