import { useState } from 'react';
import type { AppRelease, AppUpdates, AppUpdateState } from '@reader/core';
import { formatMb, formatProgress } from './update-text';
import { VersionRow } from './VersionRow';

const TEST_KEY = 'reader.updates.showTest';

function readShowTest(): boolean {
  try {
    return localStorage.getItem(TEST_KEY) === '1';
  } catch {
    return false;
  }
}

function writeShowTest(on: boolean): void {
  try {
    localStorage.setItem(TEST_KEY, on ? '1' : '0');
  } catch {
    // A per-device convenience: without storage the switch just starts off next time.
  }
}

/**
 * Updates window › Updates tab (T2.7.1, docs/github-updates/GUIDE.md §8): the installed version,
 * "Check for updates", the newest release with an Install button, progress with Cancel, a
 * test-version switch and every released version. Online only when the user taps. Install hands
 * the release to `onInstall`, which shows its update log first (T2.7.2).
 */
export function UpdatesPanel({
  updates,
  state,
  onInstall,
}: {
  updates: AppUpdates;
  state: AppUpdateState;
  onInstall: (release: AppRelease) => void;
}) {
  const [showTest, setShowTest] = useState(readShowTest);
  const busy =
    state.checking || state.loadingVersions || state.download !== null || state.installing;
  const run = (p: Promise<void>) => void p.catch((e: unknown) => console.error(e));

  return (
    <div className="app-updates">
      <div className="app-updates__row">
        <span>Version {state.versionName}</span>
        <button type="button" disabled={busy} onClick={() => run(updates.check(showTest))}>
          {state.checking ? 'Checking…' : 'Check for updates'}
        </button>
      </div>

      {state.status && <p className="app-updates__note">{state.status}</p>}
      {state.error && (
        <p className="app-updates__error" role="alert">
          {state.error}
        </p>
      )}
      {state.info && (
        <p className="app-updates__note" role="status">
          {state.info}
        </p>
      )}

      {state.download && (
        <div className="app-updates__progress">
          <progress
            value={state.download.done}
            max={Math.max(1, state.download.total)}
            aria-label="Download progress"
          />
          <span>{formatProgress(state.download.done, state.download.total)}</span>
          <button type="button" onClick={() => run(updates.cancel())}>
            Cancel
          </button>
        </div>
      )}
      {state.installing && (
        <p className="app-updates__note" role="status">
          Android is asking to install the update. Your books, notes and ink are kept.
        </p>
      )}

      {state.available && !state.download && (
        <div className="app-updates__available">
          <h3>
            Version {state.available.versionName} is available
            {state.available.prerelease ? ' (test)' : ''}
          </h3>
          <p className="app-updates__note">
            {[state.available.date, formatMb(state.available.size)].filter(Boolean).join(' · ')}
          </p>
          <button
            type="button"
            className="app-updates__primary"
            disabled={busy}
            onClick={() => state.available && onInstall(state.available)}
          >
            What’s new and install…
          </button>
        </div>
      )}

      <div className="app-updates__row">
        <label className="app-updates__switch">
          <input
            type="checkbox"
            checked={showTest}
            disabled={busy}
            onChange={(e) => {
              setShowTest(e.target.checked);
              writeShowTest(e.target.checked);
              run(updates.clearResults());
            }}
          />
          Show test versions
        </label>
        <button type="button" disabled={busy} onClick={() => run(updates.loadVersions(showTest))}>
          {state.loadingVersions ? 'Loading…' : 'All versions…'}
        </button>
      </div>

      {state.versions && state.versions.length > 0 && (
        <ul className="app-updates__versions">
          {state.versions.map((v) => (
            <VersionRow key={v.tag} v={v} disabled={busy} onInstall={() => onInstall(v)} />
          ))}
        </ul>
      )}
    </div>
  );
}
