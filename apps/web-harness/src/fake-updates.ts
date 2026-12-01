import {
  parseChangelog,
  type AppRelease,
  type AppUpdates,
  type AppUpdateState,
} from '@reader/core';

const LOG = `## 0.3.0

### Significant
- Update log window

### Minor
- Small fix

## 0.2.1

### Minor
- Version bump

## 0.2.0

- In-app updates
`;

/**
 * `?updates=fake` (or `?updates=updated`): a scripted stand-in for the Android updater (T2.7.1),
 * so e2e can drive the App updates UI in a browser. No network.
 */
export function createFakeUpdates(justUpdated: boolean): AppUpdates {
  const next: AppRelease = {
    tag: 'v0.3.0',
    versionName: '0.3.0',
    versionCode: 3,
    date: '2026-12-02',
    notes: 'New things:\n- one\n- two',
    size: 10_000_000,
    prerelease: false,
    changes: { structured: true, significant: ['Update log window'], minor: ['Small fix'] },
  };
  let state: AppUpdateState = {
    versionName: justUpdated ? '0.3.0' : '0.2.0',
    versionCode: justUpdated ? 3 : 2,
    checking: false,
    status: null,
    available: null,
    loadingVersions: false,
    versions: null,
    download: null,
    installing: false,
    error: null,
    info: null,
    updatedTo: justUpdated
      ? { version: '0.3.0', notes: 'What changed in 0.3.0', from: '0.2.0' }
      : null,
  };
  const listeners = new Set<(s: AppUpdateState) => void>();
  const set = (patch: Partial<AppUpdateState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l(state);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    state: async () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async check(includeTest) {
      set({ checking: true, error: null, info: null });
      timer = setTimeout(() => {
        set({
          checking: false,
          available: includeTest
            ? { ...next, tag: 'v0.3.1-test1', versionName: '0.3.1-test1', prerelease: true }
            : next,
        });
      }, 50);
    },
    async loadVersions(includeTest) {
      set({ loadingVersions: true });
      timer = setTimeout(() => {
        set({
          loadingVersions: false,
          versions: [
            ...(includeTest
              ? [
                  {
                    ...next,
                    tag: 'v0.3.1-test1',
                    versionName: '0.3.1-test1',
                    prerelease: true,
                    relation: 'newer' as const,
                  },
                ]
              : []),
            { ...next, relation: 'newer' },
            { ...next, tag: 'v0.2.0', versionName: '0.2.0', versionCode: 2, relation: 'installed' },
            { ...next, tag: 'v0.1.0', versionName: '0.1.0', versionCode: 1, relation: 'older' },
          ],
        });
      }, 50);
    },
    async clearResults() {
      set({ available: null, versions: null, status: null, error: null, info: null });
    },
    async install(tag) {
      const total = 10_000_000;
      set({ download: { tag, done: 0, total }, error: null, info: null });
      // Slow enough for e2e to see the progress and press Cancel.
      let done = 0;
      const tick = () => {
        done += 1_000_000;
        if (done >= total) {
          set({ download: null, info: 'Update installed.' });
          return;
        }
        set({ download: { tag, done, total } });
        timer = setTimeout(tick, 150);
      };
      timer = setTimeout(tick, 150);
    },
    async cancel() {
      clearTimeout(timer);
      set({
        download: null,
        info: 'Download stopped. What arrived is kept; the next try continues from there.',
      });
    },
    log: async () => parseChangelog(LOG),
    async dismissUpdated() {
      set({ updatedTo: null });
    },
  };
}
