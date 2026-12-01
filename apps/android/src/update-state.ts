import type {
  ChangeLists,
  AppRelease,
  AppReleaseChoice,
  AppUpdateState,
  ReleaseRelation,
} from '@reader/core';

/**
 * Narrows the `ReaderUpdater` plugin's JSON (UpdaterPlugin.kt `toJs`) into `AppUpdateState`.
 * The native side drops null keys, so a missing key means null / false.
 */
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (o: Obj, k: string): string | null => (typeof o[k] === 'string' ? o[k] : null);
const num = (o: Obj, k: string): number => {
  const v = o[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
};
const bool = (o: Obj, k: string): boolean => o[k] === true;

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** The manifest's update log (T2.7.2); absent before it. */
function changes(o: Obj): ChangeLists | null {
  const significant = strings(o['significant']);
  const minor = strings(o['minor']);
  return significant.length + minor.length > 0 ? { structured: true, significant, minor } : null;
}

function release(v: unknown): AppRelease | null {
  if (!isObj(v)) return null;
  const tag = str(v, 'tag');
  if (!tag) return null;
  return {
    tag,
    versionName: str(v, 'versionName') ?? tag.replace(/^v/, ''),
    versionCode: num(v, 'versionCode'),
    date: str(v, 'date'),
    notes: str(v, 'notes') ?? '',
    size: num(v, 'size'),
    prerelease: bool(v, 'prerelease'),
    changes: changes(v),
  };
}

const RELATIONS: readonly ReleaseRelation[] = ['newer', 'installed', 'older'];

function choice(v: unknown): AppReleaseChoice | null {
  const r = release(v);
  if (!r || !isObj(v)) return null;
  const rel = RELATIONS.find((x) => x === v['relation']);
  return rel ? { ...r, relation: rel } : null;
}

export function parseUpdateState(raw: unknown): AppUpdateState {
  const o = isObj(raw) ? raw : {};
  const dl = o['download'];
  const upd = o['updatedTo'];
  const versions = o['versions'];
  return {
    versionName: str(o, 'versionName') ?? '?',
    versionCode: num(o, 'versionCode'),
    checking: bool(o, 'checking'),
    status: str(o, 'status'),
    available: release(o['available']),
    loadingVersions: bool(o, 'loadingVersions'),
    versions: Array.isArray(versions)
      ? versions.map(choice).filter((c): c is AppReleaseChoice => c !== null)
      : null,
    download:
      isObj(dl) && str(dl, 'tag')
        ? { tag: str(dl, 'tag') ?? '', done: num(dl, 'done'), total: num(dl, 'total') }
        : null,
    installing: bool(o, 'installing'),
    error: str(o, 'error'),
    info: str(o, 'info'),
    updatedTo: isObj(upd)
      ? {
          version: str(upd, 'version') ?? '?',
          notes: str(upd, 'notes') ?? '',
          from: str(upd, 'from'),
        }
      : null,
  };
}
