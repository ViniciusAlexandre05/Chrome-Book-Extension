import { useId } from 'react';
import type { AppUpdates, AppUpdateState } from '@reader/core';

/** Shown once after an in-app update (T2.7.1): the new version and what's new. */
export function UpdatedNotice({ updates, state }: { updates: AppUpdates; state: AppUpdateState }) {
  const id = useId();
  if (!state.updatedTo) return null;
  return (
    <section className="app-updates app-updates--done" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Updated to {state.updatedTo.version}</h2>
      {state.updatedTo.notes && <p className="app-updates__notes">{state.updatedTo.notes}</p>}
      <button
        type="button"
        onClick={() => void updates.dismissUpdated().catch((e: unknown) => console.error(e))}
      >
        OK
      </button>
    </section>
  );
}
