/**
 * The update log (T2.7.2): CHANGELOG.md, parsed. Each `## <version>` section lists its changes
 * under `### Significant` and `### Minor`; older sections have one plain list (`structured:
 * false`, all items in `significant`). Used by the app (bundled log, offline) and by
 * scripts/release-android.ts (the manifest's `changes`), so both read the file the same way.
 *
 * No imports on purpose: the release script loads this file directly with Node.
 */

export interface ChangeLists {
  /** False for sections written before the Significant / Minor split: one plain list. */
  readonly structured: boolean;
  readonly significant: readonly string[];
  readonly minor: readonly string[];
}

export interface ChangelogEntry extends ChangeLists {
  readonly version: string;
}

const VERSION = /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.]+))?$/;

/** Markdown emphasis and code marks are dropped: the log is shown as plain text. */
const plain = (s: string) => s.replace(/\*\*|`/g, '').trim();

export function parseChanges(body: string): ChangeLists {
  const significant: string[] = [];
  const minor: string[] = [];
  let structured = false;
  let list: string[] = significant;
  let current: string[] | null = null;
  const flush = () => {
    if (current) list.push(plain(current.join(' ')));
    current = null;
  };
  for (const raw of body.replace(/\r/g, '').split('\n')) {
    const heading = /^###\s+(.*)$/.exec(raw);
    if (heading) {
      flush();
      const name = (heading[1] ?? '').trim().toLowerCase();
      if (name.startsWith('significant')) {
        structured = true;
        list = significant;
      } else if (name.startsWith('minor')) {
        structured = true;
        list = minor;
      }
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(raw);
    if (bullet) {
      flush();
      current = [bullet[1] ?? ''];
    } else if (current && /^\s+\S/.test(raw)) {
      current.push(raw.trim());
    } else {
      flush();
    }
  }
  flush();
  return { structured, significant, minor };
}

export function parseChangelog(markdown: string): ChangelogEntry[] {
  const out: ChangelogEntry[] = [];
  const sections = markdown.replace(/\r/g, '').split(/^## /m).slice(1);
  for (const section of sections) {
    const nl = section.indexOf('\n');
    const title = (nl < 0 ? section : section.slice(0, nl)).trim().split(/\s+/)[0] ?? '';
    if (!VERSION.test(title)) continue;
    out.push({
      version: title.replace(/^v/, ''),
      ...parseChanges(nl < 0 ? '' : section.slice(nl + 1)),
    });
  }
  return out;
}

function parse(v: string): { numbers: number[]; suffix: string | null } | null {
  const m = VERSION.exec(v.trim());
  if (!m) return null;
  return { numbers: (m[1] ?? '').split('.').map(Number), suffix: m[2] ?? null };
}

function compareSuffix(a: string, b: string): number {
  const [, ap = '', an = ''] = /^(.*?)(\d*)$/.exec(a) ?? [];
  const [, bp = '', bn = ''] = /^(.*?)(\d*)$/.exec(b) ?? [];
  if (ap !== bp) return ap < bp ? -1 : 1;
  return (Number(an) || 0) - (Number(bn) || 0);
}

/**
 * Same order as the updater's Kotlin `Version`: `1.2.10 > 1.2.9`, `1.2 == 1.2.0`,
 * `1.3.0-test1 < 1.3.0`, `test2 < test10`. Unparsable versions sort first.
 */
export function compareVersions(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < Math.max(x.numbers.length, y.numbers.length); i++) {
    const d = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0);
    if (d !== 0) return d;
  }
  if (x.suffix === y.suffix) return 0;
  if (x.suffix === null) return 1;
  if (y.suffix === null) return -1;
  return compareSuffix(x.suffix, y.suffix);
}

/** Versions newer than `from` (all, if null) up to and including `to`, newest first. */
export function entriesBetween(
  log: readonly ChangelogEntry[],
  from: string | null,
  to: string,
): ChangelogEntry[] {
  return log
    .filter(
      (e) =>
        (from === null || compareVersions(e.version, from) > 0) &&
        compareVersions(e.version, to) <= 0,
    )
    .sort((a, b) => compareVersions(b.version, a.version));
}
