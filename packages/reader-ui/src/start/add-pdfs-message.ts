export interface AddPdfsResult {
  added: number;
  /** Files that couldn't be read, copied or moved (the others still went in). */
  failed: number;
  /** Moves whose original couldn't be deleted: both copies are kept. */
  keptBoth: number;
  /** Where moved books went ("Documents/Reader/Robotics"). */
  location?: string;
}

/** What to tell the user after adding: null when everything simply went in. */
export function addPdfsMessage(r: AddPdfsResult): string | null {
  const parts: string[] = [];
  if (r.failed > 0) {
    parts.push(
      r.failed === 1
        ? 'One file couldn’t be added (not a readable PDF?).'
        : `${r.failed} files couldn’t be added (not readable PDFs?).`,
    );
  }
  if (r.keptBoth > 0) {
    parts.push(
      `${r.keptBoth === 1 ? 'One original' : `${r.keptBoth} originals`} couldn’t be deleted, so both copies are kept${r.location ? ` (the new one is in ${r.location})` : ''}.`,
    );
  } else if (r.location && r.added > 0) {
    parts.push(`Moved to ${r.location}.`);
  }
  return parts.length > 0 ? parts.join(' ') : null;
}
