/**
 * Fails when reader-ui hard-codes a color outside styles/tokens.css (CLAUDE.md "Eye comfort &
 * theming": every color must come from a theme token, or theme switching misses it).
 * Part of `pnpm lint`. A line can opt out with a `color-token-ok` comment, with a reason.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ColorViolation {
  file: string;
  line: number;
  match: string;
}

// #rgb, #rgba, #rrggbb, #rrggbbaa not followed by more word characters (so `#root`, `#add-x` and
// ids like `#a1b2c3d4e5` don't match), plus functional color notations.
const HEX = /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
const FUNC = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
const ALLOWED_FILES = new Set(['styles/tokens.css']);
const SCANNED = /\.(?:tsx?|css)$/;

/** Violations in one file's source. `file` is relative to the scanned root, with `/`. */
export function findHardCodedColors(file: string, source: string): ColorViolation[] {
  if (ALLOWED_FILES.has(file)) return [];
  const out: ColorViolation[] = [];
  source.split(/\r?\n/).forEach((text, i) => {
    if (text.includes('color-token-ok')) return;
    for (const re of [HEX, FUNC]) {
      for (const m of text.matchAll(re)) out.push({ file, line: i + 1, match: m[0] });
    }
  });
  return out;
}

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (SCANNED.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) yield full;
  }
}

export async function checkDir(root: string): Promise<ColorViolation[]> {
  const out: ColorViolation[] = [];
  for await (const full of walk(root)) {
    const rel = path.relative(root, full).split(path.sep).join('/');
    out.push(...findHardCodedColors(rel, await readFile(full, 'utf8')));
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../packages/reader-ui/src',
  );
  const violations = await checkDir(root);
  for (const v of violations) {
    console.error(`packages/reader-ui/src/${v.file}:${v.line}  hard-coded color ${v.match}`);
  }
  if (violations.length) {
    console.error(
      `\n${violations.length} hard-coded color(s): use a var(--color-…) token from styles/tokens.css.`,
    );
    process.exitCode = 1;
  }
}
