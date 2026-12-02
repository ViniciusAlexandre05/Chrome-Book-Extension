/**
 * What the user reads after files shared from another app went into a folder (T2.4.4). `failed`
 * counts every file that didn't make it: unreadable when shared, or failing to copy.
 */
export function shareResultMessage(
  r: { added: number; failed: number },
  folderName: string,
): { text: string; tone: 'info' | 'error' } {
  const into = `“${folderName}”`;
  const what = (n: number) => (n === 1 ? 'one file' : `${n} files`);
  if (r.added === 0) {
    return {
      text:
        r.failed === 0
          ? 'Nothing was shared that can be added: only files go into folders.'
          : `Nothing could be added to ${into}. Try sharing again.`,
      tone: 'error',
    };
  }
  const added = `Added ${what(r.added)} to ${into}.`;
  if (r.failed === 0) return { text: added, tone: 'info' };
  const failed = r.failed === 1 ? 'One couldn’t be read.' : `${r.failed} couldn’t be read.`;
  return { text: `${added} ${failed}`, tone: 'error' };
}
