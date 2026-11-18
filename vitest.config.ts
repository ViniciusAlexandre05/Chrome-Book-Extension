import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      // Repo tooling (fixture generator, bench helpers) lives at the root.
      {
        test: {
          name: 'scripts',
          include: ['scripts/**/*.test.ts', 'bench/**/*.test.ts'],
          environment: 'node',
          // Repo tooling runs ESLint programs, PDF.js and OCR: slow to warm up under parallel load.
          testTimeout: 30_000,
        },
      },
      // Each package/app with its own vitest.config.ts becomes a project.
      'packages/*/vitest.config.ts',
      'apps/*/vitest.config.ts',
    ],
    passWithNoTests: true,
  },
});
