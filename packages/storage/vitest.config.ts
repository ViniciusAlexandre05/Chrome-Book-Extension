import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'storage',
    environment: 'node',
    // Before any test module loads: Dexie captures the IndexedDB globals when it is imported.
    setupFiles: ['fake-indexeddb/auto'],
  },
});
