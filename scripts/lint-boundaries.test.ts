import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// Boundary rules from CLAUDE.md, checked against the real eslint.config.js.
const eslint = new ESLint();

async function ruleIds(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? m.message);
}

const cases: { file: string; code: string; allowed: boolean }[] = [
  // core: no other packages, no DOM/UI/storage/PDF.js
  { file: 'packages/core/src/x.ts', code: "export * from '@reader/storage';", allowed: false },
  { file: 'packages/core/src/x.ts', code: "export * from '@reader/reader-ui';", allowed: false },
  { file: 'packages/core/src/x.ts', code: "export * from 'react';", allowed: false },
  { file: 'packages/core/src/x.ts', code: "export * from 'dexie';", allowed: false },
  {
    file: 'packages/core/src/x.ts',
    code: "export * from '../../storage/src/index';",
    allowed: false,
  },
  { file: 'packages/core/src/x.ts', code: 'export const w = window.innerWidth;', allowed: false },
  { file: 'packages/core/src/x.ts', code: 'export const id = chrome.runtime.id;', allowed: false },
  { file: 'packages/core/src/a/x.ts', code: "export * from '../y';", allowed: true },
  // storage: core only
  { file: 'packages/storage/src/x.ts', code: "export * from '@reader/core';", allowed: true },
  { file: 'packages/storage/src/x.ts', code: "export * from '@reader/reader-ui';", allowed: false },
  { file: 'packages/storage/src/x.ts', code: "export * from 'react';", allowed: false },
  // reader-ui: core + storage, never chrome.* or Capacitor
  { file: 'packages/reader-ui/src/x.ts', code: "export * from '@reader/core';", allowed: true },
  { file: 'packages/reader-ui/src/x.ts', code: "export * from '@reader/storage';", allowed: true },
  {
    file: 'packages/reader-ui/src/x.ts',
    code: "export * from '@reader/chrome-ext';",
    allowed: false,
  },
  { file: 'packages/reader-ui/src/x.ts', code: "export * from '@capacitor/core';", allowed: false },
  {
    file: 'packages/reader-ui/src/x.ts',
    code: "export * from '../../../apps/chrome-ext/src/platform';",
    allowed: false,
  },
  {
    file: 'packages/reader-ui/src/x.ts',
    code: 'export const id = chrome.runtime.id;',
    allowed: false,
  },
  // apps: everything
  { file: 'apps/chrome-ext/src/x.ts', code: "export * from '@reader/reader-ui';", allowed: true },
  { file: 'apps/chrome-ext/src/x.ts', code: 'export const id = chrome.runtime.id;', allowed: true },
];

describe('import boundaries', () => {
  it.each(cases)('$file: $code → allowed=$allowed', async ({ file, code, allowed }) => {
    const ids = await ruleIds(file, code);
    const boundary = ids.filter(
      (id) => id === 'no-restricted-imports' || id === 'no-restricted-globals',
    );
    if (allowed) expect(boundary).toEqual([]);
    else expect(boundary.length).toBeGreaterThan(0);
  });
});
