/** Sizes in the updater (T2.7.1): "12.3 MB", one decimal under 100 MB. */
export function formatMb(bytes: number): string {
  const mb = Math.max(0, bytes) / 1_000_000;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** "12.3 / 45.6 MB" for a download in progress. */
export function formatProgress(done: number, total: number): string {
  return `${formatMb(done).replace(' MB', '')} / ${formatMb(total)}`;
}
