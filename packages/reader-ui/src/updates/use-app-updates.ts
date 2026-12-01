import { useEffect, useState } from 'react';
import type { AppUpdates, AppUpdateState } from '@reader/core';

/** The updater's live state (T2.7.1), or null until the host answered / without an updater. */
export function useAppUpdates(updates: AppUpdates | undefined): AppUpdateState | null {
  const [state, setState] = useState<AppUpdateState | null>(null);
  useEffect(() => {
    if (!updates) return;
    let live = true;
    const off = updates.subscribe((s) => {
      if (live) setState(s);
    });
    updates.state().then(
      (s) => {
        if (live) setState(s);
      },
      (e: unknown) => console.error(e),
    );
    return () => {
      live = false;
      off();
    };
  }, [updates]);
  return state;
}
