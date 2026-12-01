import type { ChangelogEntry } from '@reader/core';

/**
 * One version of the update log (T2.7.2): significant changes first, then minor ones. Sections
 * written before the split show as one "Changes" list.
 */
export function ChangeEntry({
  entry,
  title,
  note,
}: {
  entry: ChangelogEntry;
  /** Defaults to "Version x". */
  title?: string;
  /** A small label after the title, e.g. "installed". */
  note?: string;
}) {
  const empty = entry.significant.length + entry.minor.length === 0;
  const lists: [string, readonly string[]][] = entry.structured
    ? [
        ['Significant changes', entry.significant],
        ['Minor changes', entry.minor],
      ]
    : [['Changes', entry.significant]];
  return (
    <article className="change-entry">
      <h3>
        {title ?? `Version ${entry.version}`}
        {note && <span className="app-updates__tag">{note}</span>}
      </h3>
      {empty && <p className="app-updates__note">No notes for this version.</p>}
      {lists
        .filter(([, items]) => items.length > 0)
        .map(([label, items]) => (
          <section key={label} className="change-entry__group" aria-label={label}>
            <h4>{label}</h4>
            <ul>
              {items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
    </article>
  );
}
