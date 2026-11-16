import { test as base, chromium, type BrowserContext } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const EXT_DIST = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../apps/chrome-ext/dist',
);

/** A persistent Chromium context with the unpacked extension loaded. */
export const test = base.extend<{ context: BrowserContext; extensionId: string }>({
  // Playwright fixtures must destructure their first argument, even when unused.
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXT_DIST}`, `--load-extension=${EXT_DIST}`],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    await use(id);
  },
});

export const expect = test.expect;
