import { useEffect, useId, useRef, useState } from 'react';
import {
  folderFileKind,
  folderSummary,
  type Folder,
  type IncomingShare,
  type OpenedFile,
} from '@reader/core';
import { useRepos, useTheme } from '../app-context';
import { useFeedback } from '../feedback/FeedbackProvider';
import { FolderForm } from './FolderForm';

/**
 * "Share → Add to folder…" (§9.2, T2.4.4): files another app shared, and the folders they can go
 * into, plus a new one. A single shared PDF can also just be read. Shown over whatever is on
 * screen (the start screen or an open book); Esc or a tap outside cancels.
 */
export function ShareSheet({
  share,
  onChoose,
  onRead,
  onCancel,
}: {
  share: IncomingShare;
  onChoose: (folder: Folder) => void;
  onRead: (file: OpenedFile) => void;
  onCancel: () => void;
}) {
  const repos = useRepos();
  const theme = useTheme();
  const feedback = useFeedback();
  const id = useId();
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [creating, setCreating] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    repos.folders.ordered().then(
      (list) => {
        if (cancelled) return;
        setFolders(list);
        // No folder yet: the only way forward is a new one.
        if (list.length === 0) setCreating(true);
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (!cancelled) setFolders([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [repos]);

  useEffect(() => {
    if (folders && !creating) panel.current?.querySelector<HTMLElement>('button')?.focus();
  }, [folders, creating]);

  const { files } = share;
  const only = files.length === 1 ? files[0] : undefined;
  const kinds = files.map((f) => folderFileKind(f.name, f.mimeType));
  const readable = only && kinds[0] === 'book' ? only : undefined;

  return (
    <div
      className="reader-shell updates-window__backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && onCancel()}
    >
      <div
        ref={panel}
        className="updates-window share-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !creating) {
            e.stopPropagation();
            onCancel();
          }
        }}
      >
        <h2 id={`${id}-title`}>Add to folder</h2>
        <p className="share-sheet__what">
          {only ? `“${only.name}”` : folderSummary(kinds)}
          {share.failed > 0 &&
            ` (${share.failed === 1 ? 'one more' : `${share.failed} more`} couldn’t be read)`}
        </p>
        {creating ? (
          <FolderForm
            title="New folder"
            initial={{ name: '', colorSlot: (folders?.length ?? 0) % theme.marker.length }}
            submitLabel="Create and add"
            onCancel={() => (folders?.length ? setCreating(false) : onCancel())}
            onSubmit={(name, colorSlot) => {
              repos.folders.createNamed(name, colorSlot).then(onChoose, (err: unknown) => {
                if (import.meta.env.DEV) console.error(err);
                feedback.show('The folder couldn’t be created. Try again.', { tone: 'error' });
              });
            }}
          />
        ) : (
          folders && (
            <ul className="share-sheet__folders" aria-label="Folders">
              {folders.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    className="share-sheet__folder"
                    style={{ ['--folder-color' as string]: theme.marker[f.colorSlot] }}
                    onClick={() => onChoose(f)}
                  >
                    {f.name}
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  className="share-sheet__folder share-sheet__folder--new"
                  onClick={() => setCreating(true)}
                >
                  + New folder
                </button>
              </li>
            </ul>
          )
        )}
        <div className="updates-window__actions">
          {readable && (
            <button type="button" onClick={() => onRead(readable)}>
              Just read it
            </button>
          )}
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
