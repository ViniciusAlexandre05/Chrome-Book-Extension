import { useState } from 'react';
import { defaultNotebookTitle, NOTEBOOK_PAGE_SIZE, type Folder, type Notebook } from '@reader/core';
import { useRepos } from '../app-context';
import { useFeedback } from '../feedback/FeedbackProvider';
import { IconButton } from '../controls/IconButton';
import { ToolbarIcon } from '../book/ToolbarIcon';
import { NotebookForm, templateName } from './NotebookForm';

type Mode = { kind: 'list' } | { kind: 'new' } | { kind: 'rename' | 'delete'; notebook: Notebook };

/**
 * A folder's Notebooks tab (§9.2, T2.5.1): new notebook (title + paper), open, rename, delete.
 * A light list: titles and paper only, no page reads (§9.4 "light folder screen").
 */
export function NotebooksTab({
  folder,
  notebooks,
  onChanged,
  onOpen,
}: {
  folder: Folder;
  notebooks: readonly Notebook[];
  onChanged: () => Promise<void>;
  onOpen: (notebook: Notebook) => void;
}) {
  const repos = useRepos();
  const feedback = useFeedback();
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const fail = (what: string) => (err: unknown) => {
    if (import.meta.env.DEV) console.error(err);
    feedback.show(`${what} Try again.`, { tone: 'error' });
  };

  return (
    <>
      <div className="folder-view__section">
        <h3>Notebooks</h3>
        <button
          type="button"
          aria-expanded={mode.kind === 'new'}
          onClick={() => setMode({ kind: 'new' })}
        >
          New notebook
        </button>
      </div>
      {mode.kind === 'new' && (
        <NotebookForm
          title="New notebook"
          initial={{
            title: defaultNotebookTitle(notebooks.map((n) => n.title)),
            template: 'lined',
          }}
          submitLabel="Create"
          onCancel={() => setMode({ kind: 'list' })}
          onSubmit={(title, template) => {
            (async () => {
              const nb = await repos.notebooks.createIn(folder.id, {
                title,
                template,
                pageSize: NOTEBOOK_PAGE_SIZE,
              });
              setMode({ kind: 'list' });
              await onChanged();
              onOpen(nb); // made to be written in
            })().catch(fail('The notebook couldn’t be created.'));
          }}
        />
      )}
      {mode.kind === 'rename' && (
        <NotebookForm
          title="Rename notebook"
          initial={{ title: mode.notebook.title, template: null }}
          submitLabel="Save"
          onCancel={() => setMode({ kind: 'list' })}
          onSubmit={(title) => {
            repos.notebooks
              .update(mode.notebook.id, { title })
              .then(() => {
                setMode({ kind: 'list' });
                return onChanged();
              })
              .catch(fail('The notebook couldn’t be renamed.'));
          }}
        />
      )}
      {mode.kind === 'delete' && (
        <div
          className="folder-form"
          role="alertdialog"
          aria-labelledby="notebook-delete-title"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setMode({ kind: 'list' });
            }
          }}
        >
          <h3 id="notebook-delete-title">Delete “{mode.notebook.title}”?</h3>
          <p>Its pages and everything written on them go away.</p>
          <div className="folder-form__actions">
            <button
              type="button"
              autoFocus
              onClick={() => {
                repos.notebooks
                  .deleteWithPages(mode.notebook.id)
                  .then(() => {
                    setMode({ kind: 'list' });
                    return onChanged();
                  })
                  .catch(fail('The notebook couldn’t be deleted.'));
              }}
            >
              Delete notebook
            </button>
            <button type="button" onClick={() => setMode({ kind: 'list' })}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {notebooks.length === 0 ? (
        <p className="folder-view__empty">
          No notebooks yet. A notebook holds pages to write on with the pen, next to your books.
        </p>
      ) : (
        <ul className="folder-files" aria-label={`Notebooks in ${folder.name}`}>
          {notebooks.map((nb) => (
            <li key={nb.id} className="folder-files__item">
              <button type="button" className="folder-files__open" onClick={() => onOpen(nb)}>
                <ToolbarIcon name="notebook" />
                <span className="folder-files__name">{nb.title}</span>
                <span className="folder-files__meta">{templateName(nb.template)}</span>
              </button>
              <IconButton
                className="folder-view__remove"
                icon="edit"
                label={`Rename ${nb.title}`}
                hint="Rename"
                onClick={() => setMode({ kind: 'rename', notebook: nb })}
              />
              <IconButton
                className="folder-view__remove"
                icon="delete"
                label={`Delete ${nb.title}`}
                hint="Delete notebook"
                onClick={() => setMode({ kind: 'delete', notebook: nb })}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
