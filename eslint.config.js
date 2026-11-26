// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

/**
 * Import boundaries (CLAUDE.md "Repository layout & boundaries").
 * Each package may only import the packages below it; relative paths that
 * climb into a sibling package are blocked too, so the rule can't be bypassed.
 */
const PKG_DIRS = 'core|storage|reader-ui|platform-web|chrome-ext|web-harness|android';
const siblingRelative = (allowed) => ({
  regex: `^(\\.\\./)+(packages/|apps/)?(${PKG_DIRS})(/|$)`,
  message: `Import other packages by name (${allowed || 'none allowed'}), never by relative path.`,
});
const platformApis = {
  group: ['@capacitor/*', 'webextension-polyfill'],
  message: 'Platform APIs belong in apps/*. Add a method to the Platform interface instead.',
};
const forbidPkgs = (names, why) => ({
  group: names,
  message: why,
});
const noChromeGlobal = [
  {
    name: 'chrome',
    message: 'Use the Platform interface; chrome.* is only allowed in apps/chrome-ext.',
  },
  { name: 'browser', message: 'Use the Platform interface instead of extension APIs.' },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      'fixtures/**',
      'bench/results/**',
      'test-results/**',
      'playwright-report/**',
      // The native Android project (Gradle, and the web build Capacitor copies into it).
      'apps/android/android/**',
      // Ad-hoc CommonJS scripts run against the tablet's WebView (see docs/status.md).
      'scripts/device/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  {
    // Tests assert shapes right after checking them; `!` keeps them readable.
    files: ['**/*.test.{ts,tsx}'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },

  // ---- Browser code ----
  {
    files: [
      'packages/reader-ui/**',
      'packages/storage/**',
      'packages/platform-web/**',
      'apps/**/src/**',
    ],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['packages/reader-ui/**/*.{ts,tsx}', 'apps/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },

  // ---- Boundaries ----
  {
    files: ['packages/core/**/*.{ts,tsx}'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            forbidPkgs(['@reader/*'], 'core imports no other workspace package.'),
            forbidPkgs(
              ['react', 'react-*', 'dexie', 'dexie-*', 'pdfjs-dist', 'pdfjs-dist/*'],
              'core is pure TS: no DOM, UI, storage or PDF.js. Pass plain data in instead.',
            ),
            platformApis,
            siblingRelative(''),
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...noChromeGlobal,
        { name: 'window', message: 'core has no DOM.' },
        { name: 'document', message: 'core has no DOM.' },
        { name: 'navigator', message: 'core has no DOM.' },
        { name: 'localStorage', message: 'core has no DOM.' },
        { name: 'indexedDB', message: 'core has no storage; use packages/storage.' },
      ],
    },
  },
  {
    files: ['packages/storage/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            forbidPkgs(['@reader/*', '!@reader/core'], 'storage may import @reader/core only.'),
            forbidPkgs(['react', 'react-*'], 'storage has no UI.'),
            platformApis,
            siblingRelative('@reader/core'),
          ],
        },
      ],
      'no-restricted-globals': ['error', ...noChromeGlobal],
    },
  },
  {
    files: ['packages/reader-ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            forbidPkgs(
              ['@reader/*', '!@reader/core', '!@reader/storage'],
              'reader-ui may import @reader/core and @reader/storage only.',
            ),
            platformApis,
            siblingRelative('@reader/core, @reader/storage'),
          ],
        },
      ],
      // Host capabilities go through Platform (T1.0.3), never straight to the browser.
      'no-restricted-globals': [
        'error',
        ...noChromeGlobal,
        ...['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker'].map((name) => ({
          name,
          message: 'Use usePlatform().openFile / saveFile instead.',
        })),
      ],
      'no-restricted-properties': [
        'error',
        ...['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker'].map((property) => ({
          object: 'window',
          property,
          message: 'Use usePlatform().openFile / saveFile instead.',
        })),
        ...['wakeLock', 'share', 'canShare'].map((property) => ({
          object: 'navigator',
          property,
          message: 'Use usePlatform().keepAwake / shareFile instead.',
        })),
      ],
    },
  },
  {
    // Shared standard-web Platform implementation used by both browser apps.
    files: ['packages/platform-web/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            forbidPkgs(
              ['@reader/*', '!@reader/core'],
              'platform-web may import @reader/core only.',
            ),
            forbidPkgs(['react', 'react-*'], 'platform-web has no UI.'),
            platformApis,
            siblingRelative('@reader/core'),
          ],
        },
      ],
      'no-restricted-globals': ['error', ...noChromeGlobal],
    },
  },

  prettier,
);
