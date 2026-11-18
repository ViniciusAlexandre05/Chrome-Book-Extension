import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      // Repo tooling (fixture generator, bench helpers) lives at the root.
      { test: { name: 'scripts', include: ['scripts/**/*.test.ts', 'bench/**/*.test.ts'], environment: 'node' } },
      // Each package/app with its own vitest.config.ts becomes a project.
      'packages/*/vitest.config.ts',
      'apps/*/vitest.config.ts',
    ],
    passWithNoTests: true,
  },
});
