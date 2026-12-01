import { useEffect, useId, useRef, useState } from 'react';
import {
  entriesBetween,
  parseChanges,
  type AppRelease,
  type AppUpdates,
  type AppUpdateState,
  type ChangelogEntry,
} from '@reader/core';
import { ChangeEntry } from './ChangeEntry';
import { UpdatesPanel } from './UpdatesPanel';

type Tab = 'updates' | 'log';

/** A release's log: its own lists (T2.7.2), the bundled log's entry, or its plain notes. */
function releaseEntry(r: AppRelease, log: readonly ChangelogEntry[]): ChangelogEntry {
  if (r.changes) return { version: r.versionName, ...r.changes };
  return (
    log.find((e) => e.version === r.versionName) ?? {
      version: r.versionName,
      ...parseChanges(r.notes),
    }
  );
}

/**
 * The start screen's Updates window (T2.7.2, user request 2026-12-01): two tabs, Updates (check,
 * install, versions) and Update log (bundled, offline). Install first shows that version's log
 * with Install / Not now. Right after an in-app update it opens on what changed since the
 * version updated from.
 */
export function UpdatesWindow({
  updates,
  state,
  onClose,
}: {
  updates: AppUpdates;
  state: AppUpdateState;
  onClose: () => void;
}) {
  const id = useId();
  const [tab, setTab] = useState<Tab>('updates');
  const [confirm, setConfirm] = useState<AppRelease | null>(null);
  const [log, setLog] = useState<readonly ChangelogEntry[]>([]);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    updates.log().then(
      (l) => {
        if (live) setLog(l);
      },
      (e: unknown) => console.error(e),
    );
    return () => {
      live = false;
    };
  }, [updates]);

  // Focus moves into the window when it opens or its view changes; Esc steps back
  // (confirm → tabs) or closes.
  const view = state.updatedTo ? 'updated' : confirm ? 'confirm' : 'tabs';
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('button')?.focus();
  }, [view]);
  const done = () => void updates.dismissUpdated().catch((e: unknown) => console.error(e));
  // On window: focus may have left the dialog (a button that disappeared, e.g. Cancel).
  const escape = useRef(() => {});
  escape.current = () => {
    if (confirm) setConfirm(null);
    else if (state.updatedTo) done();
    else onClose();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      escape.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Only released versions up to the installed one (CHANGELOG may already hold the next).
  const shown = entriesBetween(log, null, state.versionName);
  const updated = state.updatedTo;
  let body: React.ReactNode;
  let title: string;
  if (updated) {
    title = `Updated to ${updated.version}`;
    const between = entriesBetween(log, updated.from, updated.version);
    const entries = between.length
      ? between
      : [{ version: updated.version, ...parseChanges(updated.notes) }];
    body = (
      <>
        {updated.from && <p className="app-updates__note">What changed since {updated.from}:</p>}
        <div className="updates-window__scroll">
          {entries.map((e) => (
            <ChangeEntry key={e.version} entry={e} />
          ))}
        </div>
        <div className="updates-window__actions">
          <button type="button" className="app-updates__primary" onClick={done}>
            OK
          </button>
        </div>
      </>
    );
  } else if (confirm) {
    const older = confirm.versionCode < state.versionCode;
    title = `Version ${confirm.versionName}${confirm.prerelease ? ' (test)' : ''}`;
    body = (
      <>
        <div className="updates-window__scroll">
          <ChangeEntry entry={releaseEntry(confirm, log)} title="What’s new" />
        </div>
        {older && (
          <p className="app-updates__note">
            This is older than the installed version: it is saved to Downloads, with the steps to go
            back.
          </p>
        )}
        <div className="updates-window__actions">
          <button type="button" onClick={() => setConfirm(null)}>
            Not now
          </button>
          <button
            type="button"
            className="app-updates__primary"
            onClick={() => {
              const tag = confirm.tag;
              setConfirm(null);
              void updates.install(tag).catch((e: unknown) => console.error(e));
            }}
          >
            {older ? 'Save to Downloads' : 'Install'}
          </button>
        </div>
      </>
    );
  } else {
    title = 'Updates';
    body = (
      <>
        <div className="updates-window__tabs" role="tablist" aria-label="Updates">
          {(
            [
              ['updates', 'Updates'],
              ['log', 'Update log'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`${id}-tab-${value}`}
              aria-selected={tab === value}
              aria-controls={`${id}-panel`}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          id={`${id}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${tab}`}
          className="updates-window__scroll"
        >
          {tab === 'updates' ? (
            <UpdatesPanel updates={updates} state={state} onInstall={setConfirm} />
          ) : shown.length ? (
            shown.map((e) => (
              <ChangeEntry
                key={e.version}
                entry={e}
                {...(e.version === state.versionName ? { note: 'installed' } : {})}
              />
            ))
          ) : (
            <p className="app-updates__note">No update log in this version.</p>
          )}
        </div>
        <div className="updates-window__actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </>
    );
  }

  return (
    <div
      className="updates-window__backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && !updated && !confirm && onClose()}
    >
      <div
        ref={panel}
        className="updates-window"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
      >
        <h2 id={`${id}-title`}>{title}</h2>
        {body}
      </div>
    </div>
  );
}
