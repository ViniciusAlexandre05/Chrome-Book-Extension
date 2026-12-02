import { useEffect, useRef, useState } from 'react';
import type { AppUpdates, AppUpdateState } from '@reader/core';
import { UpdatesWindow } from './UpdatesWindow';
import { ToolbarIcon } from '../book/ToolbarIcon';

/**
 * The start screen's top-right Updates button (T2.7.2, user request 2026-12-01). A dot marks an
 * available update or a download in progress. The window opens by itself once after an in-app
 * update, to show what changed.
 */
export function UpdatesButton({ updates, state }: { updates: AppUpdates; state: AppUpdateState }) {
  const [open, setOpen] = useState(state.updatedTo !== null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (state.updatedTo) setOpen(true);
  }, [state.updatedTo]);
  const badge = state.available !== null || state.download !== null || state.installing;
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="updates-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <ToolbarIcon name="update" />
        Updates
        {badge && <span className="updates-button__dot" aria-label="(update available)" />}
      </button>
      {open && <UpdatesWindow updates={updates} state={state} onClose={close} />}
    </>
  );
}
