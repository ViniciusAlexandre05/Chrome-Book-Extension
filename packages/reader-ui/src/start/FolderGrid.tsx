import { useEffect, useState } from 'react';
import { folderSummary, type Folder, type FolderItemKind } from '@reader/core';
import { useRepos, useTheme } from '../app-context';
import { useFeedback } from '../feedback/FeedbackProvider';
import { lastOpened } from './book-thumbs';
import { FolderForm } from './FolderForm';

interface Card {
  folder: Folder;
  kinds: FolderItemKind[];
}

/**
 * Folder cards on the start screen (§9.2, T2.4.2): name, color, what's inside, last opened, and
 * "New folder". Reads only small records (no thumbnails), so the screen stays light (§9.4).
 */
export function FolderGrid({ onOpen }: { onOpen: (folder: Folder) => void }) {
  const repos = useRepos();
  const theme = useTheme();
  const [cards, setCards] = useState<Card[] | null>(null);
  const [creating, setCreating] = useState(false);
  const feedback = useFeedback();

  useEffect(() => {
    let cancelled = false;
    Promise.all([repos.folders.ordered(), repos.folderItems.all()]).then(
      ([folders, items]) => {
        if (cancelled) return;
        setCards(
          folders.map((folder) => ({
            folder,
            kinds: items.filter((i) => i.folderId === folder.id).map((i) => i.kind),
          })),
        );
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (!cancelled) setCards([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [repos]);

  if (cards === null) return null;
  return (
    <section className="folders" aria-labelledby="folders-title">
      <h2 id="folders-title">Folders</h2>
      <ul className="folders__grid">
        {cards.map(({ folder, kinds }) => (
          <li key={folder.id}>
            <button
              type="button"
              className="folder-card"
              style={{ ['--folder-color' as string]: theme.marker[folder.colorSlot] }}
              onClick={() => onOpen(folder)}
            >
              <span className="folder-card__name">{folder.name}</span>
              <span className="folder-card__meta">{folderSummary(kinds)}</span>
              {folder.lastOpenedAt > 0 && (
                <span className="folder-card__meta">Opened {lastOpened(folder.lastOpenedAt)}</span>
              )}
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            className="folder-card folder-card--new"
            aria-expanded={creating}
            onClick={() => setCreating(true)}
          >
            + New folder
          </button>
        </li>
      </ul>
      {creating && (
        <FolderForm
          title="New folder"
          initial={{ name: '', colorSlot: cards.length % theme.marker.length }}
          submitLabel="Create"
          onCancel={() => setCreating(false)}
          onSubmit={(name, colorSlot) => {
            repos.folders.createNamed(name, colorSlot).then(
              (folder) => {
                setCreating(false);
                onOpen(folder); // straight in: the next step is adding books
              },
              (err: unknown) => {
                if (import.meta.env.DEV) console.error(err);
                feedback.show('The folder couldn’t be created. Try again.', { tone: 'error' });
              },
            );
          }}
        />
      )}
    </section>
  );
}
