import type { AppReleaseChoice } from '@reader/core';

/** One released version in App updates › All versions (T2.7.1). */
export function VersionRow({
  v,
  disabled,
  onInstall,
}: {
  v: AppReleaseChoice;
  disabled: boolean;
  onInstall: () => void;
}) {
  return (
    <li className="app-updates__version">
      <span className="app-updates__version-name">
        {v.versionName}
        {v.prerelease && <span className="app-updates__tag">test</span>}
      </span>
      <span className="app-updates__note">{v.date ?? ''}</span>
      {v.relation === 'installed' ? (
        <span className="app-updates__note">Installed</span>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={onInstall}
          title={
            v.relation === 'older'
              ? 'Going back needs an uninstall, which deletes the app’s data: the file is saved to Downloads with the steps.'
              : undefined
          }
        >
          {v.relation === 'newer' ? 'Install' : 'Save to Downloads'}
        </button>
      )}
    </li>
  );
}
