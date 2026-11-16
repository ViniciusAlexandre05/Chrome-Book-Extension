import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results',
  reporter: [['list']],
  fullyParallel: false,
  retries: 0,
  projects: [
    {
      name: 'web-harness',
      testMatch: /web-harness\/.*\.spec\.ts/,
      use: { baseURL: 'http://localhost:5173', browserName: 'chromium' },
    },
    {
      // Loads apps/chrome-ext/dist unpacked; `pnpm e2e` builds it first.
      name: 'extension',
      testMatch: /extension\/.*\.spec\.ts/,
    },
  ],
  webServer: {
    command: 'pnpm --filter @reader/web-harness dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
