import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { BenchContext, Scenario } from '../lib/context.ts';

const url = (ctx: BenchContext) =>
  `${ctx.baseUrl}?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`;

/** §10.2: first open of the 1,000-page book (empty database), app load included. */
export const openCold: Scenario = {
  name: 'open-cold',
  description: 'Open the 1,000-page synthetic book for the first time',
  async run(ctx) {
    await servePdf(ctx.page, 'long-book');
    await ctx.page.goto(url(ctx));
    const firstPage = await ctx.markTime('first-page-rendered');
    return { 'mark:first-page-rendered': firstPage, ...(await ctx.longTasks()) };
  },
};

/** §10.2: reopen a book read before (record and page sizes already stored). */
export const openWarm: Scenario = {
  name: 'open-warm',
  description: 'Reopen the 1,000-page synthetic book',
  async run(ctx) {
    await servePdf(ctx.page, 'long-book');
    await ctx.page.goto(url(ctx));
    await ctx.markTime('book-settled', 30_000); // page sizes and hash stored
    await ctx.page.reload();
    const firstPage = await ctx.markTime('first-page-rendered');
    return { 'mark:first-page-rendered': firstPage, ...(await ctx.longTasks()) };
  },
};
