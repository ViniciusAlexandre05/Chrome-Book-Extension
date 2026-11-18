/**
 * What the toolbar button opens for the tab it was clicked on (T1.1.8a): the tab's document in
 * the reader when it can be a PDF (a web or local URL), else the reader's start screen.
 * Pure, so it is unit-tested without Chrome.
 */
export function readerUrlFor(tabUrl: string | undefined, viewerUrl: string): string {
  if (!tabUrl) return viewerUrl;
  // Already the reader (e.g. clicked twice): don't wrap it again.
  if (tabUrl.startsWith(viewerUrl)) return tabUrl;
  let url: URL;
  try {
    url = new URL(tabUrl);
  } catch {
    return viewerUrl;
  }
  if (!['http:', 'https:', 'file:'].includes(url.protocol)) return viewerUrl;
  // Not only `*.pdf`: many PDF links have no extension (arXiv, download endpoints). If the page
  // isn't a PDF after all, the reader says so and offers "Open file…".
  url.hash = '';
  return `${viewerUrl}?file=${encodeURIComponent(url.href)}`;
}
