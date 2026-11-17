/**
 * `pnpm fixtures`: regenerate the synthetic PDFs and their ground truth in fixtures/synthetic/.
 * Output is deterministic (seeded PRNG, no timestamps), so re-running yields identical bytes.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CASES } from './fixtures/cases.ts';
import type { ExpectedFixture } from './fixtures/types.ts';

export const FIXTURE_DIR = fileURLToPath(new URL('../fixtures/synthetic/', import.meta.url));

/** Pretty JSON with number arrays (boxes) kept on one line, so diffs stay readable. */
export function serializeExpected(expected: ExpectedFixture): string {
  return (
    JSON.stringify(expected, null, 2).replace(
      /\[\s+([-\d.,\s]+?)\s+\]/g,
      (_, inner: string) => `[${inner.split(/,\s*/).join(', ')}]`,
    ) + '\n'
  );
}

async function main() {
  await mkdir(FIXTURE_DIR, { recursive: true });
  for (const c of CASES) {
    const started = performance.now();
    const { pdf, expected } = await c.build();
    await writeFile(path.join(FIXTURE_DIR, `${c.name}.pdf`), pdf);
    await writeFile(path.join(FIXTURE_DIR, `${c.name}.expected.json`), serializeExpected(expected));
    const ms = Math.round(performance.now() - started);
    console.log(
      `${c.name}: ${expected.pageCount} pages, ${expected.equations.length} equations, ` +
        `${expected.references.length} references, ${(pdf.length / 1024).toFixed(0)} KB (${ms} ms)`,
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
