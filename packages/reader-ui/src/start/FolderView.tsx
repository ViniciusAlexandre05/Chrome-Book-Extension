import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Book, Folder, FolderItem, Notebook, StoredFile } from '@reader/core';
import {
  chooseFolderSplit,
  PDF_FILE_OPTIONS,
  fileExtension,
  folderFileKind,
  formatBytes,
  type BookTarget,
  type FolderSplit,
  type KeepMode,
  type OpenedFile,
} from '@reader/core';
import { useRepos, useTheme } from '../app-context';
import { useFeedback } from '../feedback/FeedbackProvider';
import { usePlatform } from '../platform-context';
import { addPdfs } from './add-pdfs';
import { addPdfsMessage } from './add-pdfs-message';
import { KeepChoice } from './KeepChoice';
import { lastOpened, useBookThumbs, useThumbFilter } from './book-thumbs';
import { AddBooks } from './AddBooks';
import { FolderForm } from './FolderForm';
import { IconButton } from '../controls/IconButton';
import { ToolbarIcon } from '../book/ToolbarIcon';
import { addStoredFiles } from './add-files';
import { ImageViewer } from './ImageViewer';
import { FolderTabs, type FolderTab } from './FolderTabs';
import { AnnotationsView } from './AnnotationsView';
import { NotebooksTab } from '../notebook/NotebooksTab';
import { NotebookView } from '../notebook/NotebookView';

const ADDING = { key: 'adding-pdfs', sticky: true } as const;
/** Stable: a fresh [] each render would reload the annotations every render. */
const NO_BOOKS: readonly Book[] = [];

interface Loaded {
  folder: Folder;
  items: FolderItem[];
  books: Map<string, Book>;
  /** Images and other files (T2.4.3c), by StoredFile id. */
  stored: Map<string, StoredFile>;
  /** Notebooks (T2.5.1), in folder order. */
  notebooks: Notebook[];
}

/**
 * One folder (§9.2, T2.4.2): its books, which open in the reader, plus rename/recolor, delete,
 * and "Add books from library". Removing a book from a folder or deleting the folder never
 * deletes the book: it stays in the library (and in other folders).
 */
export function FolderView({
  folderId,
  onBack,
  onOpenBook,
  onSplit,
}: {
  folderId: string;
  onBack: () => void;
  onOpenBook: (book: Book, target?: BookTarget) => void;
  /** Book + notebook side by side (T2.5.3). */
  onSplit: (layout: FolderSplit) => void;
}) {
  const repos = useRepos();
  const theme = useTheme();
  const [data, setData] = useState<Loaded | null>(null);
  const [mode, setMode] = useState<'view' | 'edit' | 'delete' | 'add'>('view');
  const feedback = useFeedback();
  /** Picked PDFs being added: one batch at a time. */
  const [adding, setAdding] = useState(false);
  const platform = usePlatform();
  /** Picked files waiting for "where should they be kept?" (hosts that can copy or move). */
  const [pending, setPending] = useState<{ files: OpenedFile[]; modes: KeepMode[] } | null>(null);
  /** The image open in the viewer. */
  const [viewing, setViewing] = useState<StoredFile | null>(null);
  /** The notebook open full screen (T2.5.1). */
  const [writing, setWriting] = useState<Notebook | null>(null);
  const [tab, setTab] = useState<FolderTab>('files');
  const back = useRef(onBack);
  back.current = onBack;
  // Same list until the folder reloads: a new array each render re-ran the thumbnail effect,
  // whose state update rendered again, without end (found in T2.4.4).
  const bookList = useMemo(() => (data ? [...data.books.values()] : null), [data]);
  const thumbs = useBookThumbs(bookList);
  const filter = useThumbFilter();

  const fail = useCallback(
    (what: string) => {
      return (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        feedback.show(`${what} Try again.`, { tone: 'error' });
      };
    },
    [feedback],
  );

  const load = useCallback(async () => {
    const folder = await repos.folders.get(folderId);
    if (!folder) {
      back.current(); // deleted meanwhile (another window): back to all folders
      return;
    }
    const items = await repos.folderItems.forFolder(folderId);
    const books = new Map<string, Book>();
    const stored = new Map<string, StoredFile>();
    const notebooks: Notebook[] = [];
    for (const i of items) {
      if (i.kind === 'book') {
        const b = await repos.books.get(i.refId);
        if (b) books.set(b.id, b);
      } else if (i.kind === 'notebook') {
        const n = await repos.notebooks.get(i.refId);
        if (n) notebooks.push(n);
      } else if (i.kind === 'image' || i.kind === 'file') {
        const f = await repos.storedFiles.get(i.refId);
        if (f) stored.set(f.id, f);
      }
    }
    setData({ folder, items, books, stored, notebooks });
  }, [repos, folderId]);

  useEffect(() => {
    void repos.folders.opened(folderId).catch(() => {}); // "last opened" only: not worth a toast
    load().catch(fail('The folder couldn’t be loaded.'));
  }, [repos, folderId, load, fail]);

  async function addPicked(files: readonly OpenedFile[], how: KeepMode) {
    const current = data?.folder;
    if (!current) return;
    // Progress, "Adding 2 of 5…" (each is read for its identity, not opened), in the status layer.
    // One file shows only the delayed busy ring (no flash of text for a quick add).
    setAdding(true);
    const busy = feedback.busy();
    const result = await addPdfs(files, how, current, { platform, repos }, (done, total) => {
      if (done < total && total > 1) feedback.show(`Adding ${done + 1} of ${total}…`, ADDING);
      else feedback.clear(ADDING.key);
    }).finally(() => {
      busy();
      setAdding(false);
      feedback.clear(ADDING.key);
    });
    await load();
    const message = addPdfsMessage(result);
    if (message) feedback.show(message, { tone: result.failed > 0 ? 'error' : 'info' });
  }

  /** Images and other files: copied into the app (§9.2). PDFs picked here still become books. */
  async function addAny(files: readonly OpenedFile[]) {
    const current = data?.folder;
    if (!current) return;
    const pdfs = files.filter((f) => folderFileKind(f.name, f.mimeType) === 'book');
    const others = files.filter((f) => folderFileKind(f.name, f.mimeType) !== 'book');
    if (others.length > 0) {
      setAdding(true);
      const busy = feedback.busy();
      const result = await addStoredFiles(others, current, { platform, repos }, (done, total) => {
        if (done < total && total > 1) feedback.show(`Adding ${done + 1} of ${total}…`, ADDING);
        else feedback.clear(ADDING.key);
      }).finally(() => {
        busy();
        setAdding(false);
        feedback.clear(ADDING.key);
      });
      await load();
      if (result.failed > 0) {
        feedback.show(
          result.failed === 1
            ? 'One file couldn’t be added.'
            : `${result.failed} files couldn’t be added.`,
          { tone: 'error' },
        );
      }
    }
    if (pdfs.length > 0) {
      const modes = (await platform.keepModes?.()) ?? [];
      if (modes.length === 0) await addPicked(pdfs, 'place');
      else setPending({ files: pdfs, modes });
    }
  }

  /** Images open in the viewer; other files in another app (or saved, where there's none). */
  async function openStored(file: StoredFile, kind: FolderItem['kind']) {
    if (kind === 'image') {
      setViewing(file);
      return;
    }
    const info = { name: file.name, mimeType: file.mime };
    if (platform.viewExternally) {
      if ((await platform.viewExternally(file.storageKey, info)) === 'no-app') {
        const ext = fileExtension(file.name);
        feedback.show(
          ext
            ? `No app on this device opens .${ext} files.`
            : `No app on this device opens “${file.name}”.`,
          { tone: 'error' },
        );
      }
      return;
    }
    // No other apps to hand it to (the browser): save a copy instead.
    const opened = await platform.openStored?.(file.storageKey, info);
    if (!opened) {
      feedback.show(`“${file.name}” is no longer in the app’s storage.`, { tone: 'error' });
      return;
    }
    try {
      const bytes = await platform.readRange(opened, 0, opened.size);
      await platform.saveFile({
        suggestedName: file.name,
        mimeType: file.mime,
        data: bytes.slice(),
      });
    } finally {
      platform.closeFile(opened);
    }
  }

  if (!data) return null;
  const { folder, items, books, stored } = data;
  const bookItems = items.filter((i) => i.kind === 'book' && books.has(i.refId));
  const splitLayout = chooseFolderSplit(
    bookItems.map((i) => i.refId),
    data.notebooks.map((n) => n.id),
    folder.lastLayout,
  );
  const fileItems = items.filter(
    (i) => (i.kind === 'image' || i.kind === 'file') && stored.has(i.refId),
  );

  return (
    <section
      className="folder-view"
      aria-labelledby="folder-title"
      style={{ ['--folder-color' as string]: theme.marker[folder.colorSlot] }}
    >
      <div className="folder-view__bar">
        <button type="button" onClick={onBack}>
          ← All folders
        </button>
        <h2 id="folder-title">{folder.name}</h2>
        <IconButton
          className="tool-button"
          icon="split"
          label="Split"
          hint={
            splitLayout
              ? 'Split: a book and a notebook side by side'
              : 'Split needs a book and a notebook in this folder'
          }
          disabled={!splitLayout}
          onClick={() => splitLayout && onSplit(splitLayout)}
        />
        <button type="button" aria-expanded={mode === 'edit'} onClick={() => setMode('edit')}>
          Edit
        </button>
        <button type="button" aria-expanded={mode === 'delete'} onClick={() => setMode('delete')}>
          Delete
        </button>
      </div>

      {mode === 'edit' && (
        <FolderForm
          title="Edit folder"
          initial={{ name: folder.name, colorSlot: folder.colorSlot }}
          submitLabel="Save"
          onCancel={() => setMode('view')}
          onSubmit={(name, colorSlot) => {
            repos.folders
              .update(folder.id, { name, colorSlot })
              .then(() => {
                setMode('view');
                return load();
              })
              .catch(fail('The folder couldn’t be saved.'));
          }}
        />
      )}

      {mode === 'delete' && (
        <div
          className="folder-form"
          role="alertdialog"
          aria-labelledby="folder-delete-title"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setMode('view');
            }
          }}
        >
          <h3 id="folder-delete-title">Delete “{folder.name}”?</h3>
          <p>Its books stay in your library; only the folder goes away.</p>
          <div className="folder-form__actions">
            <button
              type="button"
              autoFocus
              onClick={() => {
                repos.folders
                  .deleteWithItems(folder.id)
                  .then(() => back.current())
                  .catch(fail('The folder couldn’t be deleted.'));
              }}
            >
              Delete folder
            </button>
            <button type="button" onClick={() => setMode('view')}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <FolderTabs tab={tab} onTab={setTab} />
      {tab === 'notebooks' && (
        <div role="tabpanel" id="folder-panel" aria-labelledby="folder-tab-notebooks">
          <NotebooksTab
            folder={folder}
            notebooks={data.notebooks}
            onChanged={load}
            onOpen={setWriting}
          />
        </div>
      )}
      {tab === 'annotations' && (
        <div role="tabpanel" id="folder-panel" aria-labelledby="folder-tab-annotations">
          <AnnotationsView books={bookList ?? NO_BOOKS} onOpen={onOpenBook} />
        </div>
      )}
      {tab === 'files' && (
        <div role="tabpanel" id="folder-panel" aria-labelledby="folder-tab-files">
          <div className="folder-view__section">
            <h3>Books</h3>
            <button
              type="button"
              disabled={adding}
              onClick={() => {
                (async () => {
                  const files = platform.openFiles
                    ? await platform.openFiles(PDF_FILE_OPTIONS)
                    : [await platform.openFile(PDF_FILE_OPTIONS)].filter((f) => f !== null);
                  if (files.length === 0) return;
                  const modes = (await platform.keepModes?.()) ?? [];
                  // Only one way to keep them (the web): no question to ask.
                  if (modes.length === 0) await addPicked(files, 'place');
                  else setPending({ files, modes });
                })().catch(fail('The files couldn’t be added.'));
              }}
            >
              Add PDFs…
            </button>
            <button type="button" aria-expanded={mode === 'add'} onClick={() => setMode('add')}>
              Add books from library
            </button>
          </div>
          {pending && (
            <KeepChoice
              count={pending.files.length}
              folderName={folder.name}
              modes={pending.modes}
              onCancel={() => {
                for (const f of pending.files) platform.closeFile(f);
                setPending(null);
              }}
              onChoose={(how) => {
                setPending(null);
                addPicked(pending.files, how).catch(fail('The files couldn’t be added.'));
              }}
            />
          )}
          {mode === 'add' && (
            <AddBooks
              exclude={new Set(books.keys())}
              onCancel={() => setMode('view')}
              onAdd={(ids) => {
                (async () => {
                  for (const id of ids) await repos.folderItems.add(folder.id, 'book', id);
                  setMode('view');
                  await load();
                })().catch(fail('The books couldn’t be added.'));
              }}
            />
          )}
          {bookItems.length === 0 ? (
            <p className="folder-view__empty">No books in this folder yet.</p>
          ) : (
            <ul className="library__list" aria-label={`Books in ${folder.name}`}>
              {bookItems.map((item) => {
                const b = books.get(item.refId);
                if (!b) return null;
                const thumb = thumbs.get(b.id);
                return (
                  <li key={item.id} className="folder-view__item">
                    <button type="button" className="library__book" onClick={() => onOpenBook(b)}>
                      <span className="library__thumb" aria-hidden="true">
                        {thumb && <img src={thumb} alt="" style={{ filter }} />}
                      </span>
                      <span className="library__title">{b.title}</span>
                      <span className="library__meta">
                        p. {(b.lastPosition?.page ?? 0) + 1} of {b.pageCount} ·{' '}
                        {lastOpened(b.lastOpenedAt)}
                      </span>
                    </button>
                    <IconButton
                      className="folder-view__remove"
                      icon="close"
                      label={`Remove ${b.title} from ${folder.name}`}
                      hint="Remove from folder (the book stays in your library)"
                      onClick={() => {
                        repos.folderItems
                          .delete(item.id)
                          .then(load)
                          .catch(fail('The book couldn’t be removed.'));
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          <div className="folder-view__section">
            <h3>Images and files</h3>
            {platform.storeFile && (
              <button
                type="button"
                disabled={adding}
                onClick={() => {
                  (async () => {
                    const files = platform.openFiles
                      ? await platform.openFiles({})
                      : [await platform.openFile({})].filter((f) => f !== null);
                    if (files.length > 0) await addAny(files);
                  })().catch(fail('The files couldn’t be added.'));
                }}
              >
                Add images or files…
              </button>
            )}
          </div>
          {fileItems.length === 0 ? (
            <p className="folder-view__empty">No images or files in this folder yet.</p>
          ) : (
            <ul className="folder-files" aria-label={`Images and files in ${folder.name}`}>
              {fileItems.map((item) => {
                const f = stored.get(item.refId);
                if (!f) return null;
                return (
                  <li key={item.id} className="folder-files__item">
                    <button
                      type="button"
                      className="folder-files__open"
                      onClick={() => {
                        openStored(f, item.kind).catch(fail(`“${f.name}” couldn’t be opened.`));
                      }}
                    >
                      <ToolbarIcon name={item.kind === 'image' ? 'image' : 'file'} />
                      <span className="folder-files__name">{f.name}</span>
                      <span className="folder-files__meta">{formatBytes(f.size)}</span>
                    </button>
                    <IconButton
                      className="folder-view__remove"
                      icon="close"
                      label={`Remove ${f.name} from ${folder.name}`}
                      hint="Remove from folder"
                      onClick={() => {
                        repos.folderItems
                          .delete(item.id)
                          .then(load)
                          .catch(fail('The file couldn’t be removed.'));
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {writing && (
        <NotebookView
          key={writing.id}
          notebook={writing}
          onClose={() => {
            setWriting(null);
            load().catch(fail('The folder couldn’t be loaded.'));
          }}
        />
      )}
      {viewing && (
        <ImageViewer
          file={viewing}
          onClose={() => setViewing(null)}
          onError={(message) => {
            setViewing(null);
            feedback.show(message, { tone: 'error' });
          }}
        />
      )}
    </section>
  );
}
