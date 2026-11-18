import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { THEME_PRESETS, themeCssVars } from '../packages/core/src/index.ts';
import { checkDir, findHardCodedColors } from './check-color-tokens.ts';

const uiSrc = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/reader-ui/src',
);
const matches = (file: string, src: string) => findHardCodedColors(file, src).map((v) => v.match);

describe('findHardCodedColors', () => {
  it('flags hex colors of every length', () => {
    expect(matches('a.css', 'a { color: #fff; background: #FAF8F3; }')).toEqual([
      '#fff',
      '#FAF8F3',
    ]);
    expect(matches('a.ts', "const c = '#11223344'; const d = '#abcd';")).toEqual([
      '#11223344',
      '#abcd',
    ]);
  });

  it('flags functional notations', () => {
    expect(matches('a.tsx', "style={{ color: 'rgb(1, 2, 3)' }}")).toEqual(['rgb(']);
    expect(matches('a.css', 'b { color: hsla(0 0% 0% / 0.5); fill: oklch(0.5 0.1 20); }')).toEqual([
      'hsla(',
      'oklch(',
    ]);
  });

  it('ignores ids, anchors and HTML entities that look like hex', () => {
    expect(matches('a.tsx', "document.querySelector('#root'); href='#add-note'; '&#123;'")).toEqual(
      [],
    );
    expect(matches('a.ts', "const id = '#deadbeef01';")).toEqual([]);
  });

  it('allows var() tokens and color-mix of tokens', () => {
    expect(
      matches(
        'a.css',
        'a { color: var(--color-text); border-color: color-mix(in srgb, var(--color-text) 20%, transparent); }',
      ),
    ).toEqual([]);
  });

  it('allows tokens.css itself and opted-out lines', () => {
    expect(matches('styles/tokens.css', ':root { --color-page-bg: #faf8f3; }')).toEqual([]);
    expect(matches('a.ts', "const debug = '#f00'; // color-token-ok: dev-only overlay")).toEqual(
      [],
    );
  });

  it('reports line numbers', () => {
    expect(findHardCodedColors('a.css', 'a {}\nb { color: #123456; }')).toEqual([
      { file: 'a.css', line: 2, match: '#123456' },
    ]);
  });
});

describe('reader-ui', () => {
  it('has no hard-coded colors outside tokens.css', async () => {
    expect(await checkDir(uiSrc)).toEqual([]);
  });

  it("tokens.css first-paint colors equal core's Paper preset", async () => {
    const css = await readFile(path.join(uiSrc, 'styles/tokens.css'), 'utf8');
    const declared = new Map(
      [...css.matchAll(/^\s*(--[\w-]+|color-scheme):\s*([^;]+);/gm)].map((m) => [
        m[1],
        m[2]!.trim(),
      ]),
    );
    for (const [name, value] of Object.entries(themeCssVars(THEME_PRESETS.paper))) {
      expect(declared.get(name), name).toBe(value);
    }
  });
});
