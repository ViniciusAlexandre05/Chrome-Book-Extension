/**
 * `pnpm bench [scenario…]`: builds the web harness, serves the production build, runs each
 * scenario in a fresh Chromium page, checks bench/budgets.json and writes bench/results/.
 * Exits non-zero on any budget miss (CLAUDE.md: a miss is a failing test, not a note).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { checkRun, parseBudgets, type Metrics, type RunResult } from './lib/budgets.ts';
import { BenchContext } from './lib/context.ts';
import { installProbe } from './lib/probe.ts';
import { scenarios } from './scenarios/index.ts';

const benchDir = path.dirname(fileURLToPath(import.meta.url));
const harnessDir = path.resolve(benchDir, '../apps/web-harness');

function format(run: RunResult): string {
  const lines: string[] = [];
  for (const [name, s] of Object.entries(run.scenarios)) {
    lines.push(`${s.ok ? 'PASS' : 'FAIL'}  ${name}${s.error ? ` (${s.error})` : ''}`);
    for (const c of s.checks) {
      const limit = [
        c.limit.min !== undefined && `≥ ${c.limit.min}`,
        c.limit.max !== undefined && `≤ ${c.limit.max}`,
      ]
        .filter(Boolean)
        .join(', ');
      lines.push(`  ${c.ok ? '✓' : '✗'} ${c.metric} = ${round(c.value)}  (budget ${limit})`);
    }
    for (const [k, v] of Object.entries(s.info)) lines.push(`    ${k} = ${round(v)}`);
  }
  if (run.pending.length) lines.push(`pending (no scenario yet): ${run.pending.join(', ')}`);
  return lines.join('\n');
}

const round = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : String(v));

async function main(): Promise<number> {
  const only = process.argv.slice(2);
  const unknown = only.filter((n) => !scenarios.some((s) => s.name === n));
  if (unknown.length) throw new Error(`unknown scenario(s): ${unknown.join(', ')}`);
  const selected = only.length ? scenarios.filter((s) => only.includes(s.name)) : scenarios;
  const budgets = parseBudgets(
    JSON.parse(await readFile(path.join(benchDir, 'budgets.json'), 'utf8')),
  );

  // Production build: dev-mode React and unbundled modules would distort every number.
  await build({ root: harnessDir, logLevel: 'warn' });
  const server = await preview({
    root: harnessDir,
    logLevel: 'warn',
    preview: { port: 4174, strictPort: true },
  });
  const baseUrl = server.resolvedUrls?.local[0] ?? 'http://localhost:4174/';
  const browser = await chromium.launch();
  const results: Record<string, Metrics | Error> = {};
  try {
    for (const scenario of selected) {
      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      const page = await context.newPage();
      await page.addInitScript(installProbe);
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      try {
        results[scenario.name] = await scenario.run(new BenchContext(page, cdp, baseUrl));
      } catch (e) {
        results[scenario.name] = e instanceof Error ? e : new Error(String(e));
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }

  const run = checkRun(budgets, results);
  console.log(format(run));
  const resultsDir = path.join(benchDir, 'results');
  await mkdir(resultsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.join(resultsDir, `${stamp}.json`);
  await writeFile(out, JSON.stringify({ date: new Date().toISOString(), ...run }, null, 2) + '\n');
  console.log(`results: ${path.relative(process.cwd(), out)}`);
  return run.ok ? 0 : 1;
}

process.exitCode = await main();
