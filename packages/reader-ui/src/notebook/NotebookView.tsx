import { useEffect, useMemo, useRef, useState } from 'react';
import { isSelectTool, NOTEBOOK_MAX_PAGES, type Notebook } from '@reader/core';
import { useRepos, useSettings, useTheme } from '../app-context';
import { useFeedback } from '../feedback/FeedbackProvider';
import { IconButton } from '../controls/IconButton';
import { InkController } from '../ink/ink-controller';
import { InkJournal } from '../ink/ink-journal';
import { InkToolbar } from '../ink/InkToolbar';
import { inkPalette } from '../ink/ink-paint';
import { loadInkToolMemory, saveInkToolMemory } from '../ink/ink-tool-memory';
import { browserJournalStore } from '../book/position-journal';
import { isTypingTarget, matchesShortcut, SHORTCUTS } from '../shortcuts';
import { NotebookScroller } from './notebook-scroller';
import { NotebookEmbedStore, NotebookTextStore } from './notebook-page-store';
import { useSplitBridge } from '../split/split-bridge';

const shortcut = (id: string) => SHORTCUTS.find((s) => s.id === id);

/** The journal of a notebook's unsaved ink: its own key space, apart from books' ids. */
export const notebookInkKey = (notebookId: string) => `nb:${notebookId}`;

/**
 * A notebook, full screen (§9.1, §9.3, T2.5.1): its pages to write on with the pen, the book's
 * ink tools, add and delete pages. The pages and their ink are the imperative NotebookScroller;
 * React renders only the bars.
 */
export function NotebookView({
  notebook,
  onClose,
  embedded = false,
  keysActive,
}: {
  notebook: Notebook;
  onClose: () => void;
  /** In a split screen (T2.5.3): a pane, not a full-screen dialog. */
  embedded?: boolean;
  /** Split screen: whether keyboard shortcuts are this pane's (the last one touched). */
  keysActive?: () => boolean;
}) {
  const repos = useRepos();
  const feedback = useFeedback();
  const [pageCount, setPageCount] = useState<number | null>(null);
  /** Bumped when pages move (delete): the ink keyed by page index starts over. */
  const [revision, setRevision] = useState(0);
  const [current, setCurrent] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    repos.notebookPages.forNotebook(notebook.id).then(
      (pages) => {
        if (!cancelled) setPageCount(Math.max(1, pages.length));
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        feedback.show('The notebook couldn’t be opened. Try again.', { tone: 'error' });
        onClose();
      },
    );
    return () => {
      cancelled = true;
    };
    // Loaded once per notebook; onClose/feedback identities don't matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repos, notebook.id]);

  const close = useRef(onClose);
  close.current = onClose;
  const closeButton = useRef<HTMLButtonElement>(null);
  // Full screen it takes focus; as a split pane it leaves it with the book.
  useEffect(() => {
    if (!embedded) closeButton.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addPage() {
    if (busy.current || pageCount === null) return;
    if (pageCount >= NOTEBOOK_MAX_PAGES) return;
    busy.current = true;
    try {
      const n = await repos.notebookPages.insert(notebook.id);
      setPageCount(n);
      pendingScroll.current = n - 1;
    } catch (err) {
      if (import.meta.env.DEV) console.error(err);
      feedback.show('The page couldn’t be added. Try again.', { tone: 'error' });
    } finally {
      busy.current = false;
    }
  }

  /** A page to show once the scroller has it (a new page: scroll to it). */
  const pendingScroll = useRef<number | null>(null);
  const flushInk = useRef<(() => Promise<void>) | null>(null);

  async function deletePage(index: number) {
    if (busy.current || pageCount === null) return;
    busy.current = true;
    setConfirmDelete(false);
    try {
      // Ink, text and embeds are keyed by page index: save them all before indexes move.
      await flushInk.current?.();
      const left = await repos.notebookPages.remove(notebook.id, index);
      if (left === 0) await repos.notebookPages.insert(notebook.id); // never an empty notebook
      setPageCount(Math.max(1, left));
      pendingScroll.current = Math.max(0, Math.min(index, left - 1));
      setRevision((r) => r + 1);
      feedback.show(`Page ${index + 1} deleted.`);
    } catch (err) {
      if (import.meta.env.DEV) console.error(err);
      feedback.show('The page couldn’t be deleted. Try again.', { tone: 'error' });
    } finally {
      busy.current = false;
    }
  }

  return (
    <div
      className="notebook-view"
      role={embedded ? 'region' : 'dialog'}
      aria-label={notebook.title}
      data-embedded={embedded ? '' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          if (confirmDelete) setConfirmDelete(false);
          else onClose();
        }
      }}
    >
      <div className="notebook-view__bar">
        <IconButton
          ref={closeButton}
          className="tool-button"
          icon="close"
          label="Close notebook"
          onClick={onClose}
        />
        <span className="notebook-view__title">{notebook.title}</span>
        {pageCount !== null && (
          <span className="notebook-view__page" aria-live="polite">
            p. {current + 1} of {pageCount}
          </span>
        )}
        <IconButton
          className="tool-button"
          icon="page-add"
          label="Add page"
          hint="Add a page at the end"
          disabled={pageCount === null || pageCount >= NOTEBOOK_MAX_PAGES}
          onClick={() => void addPage()}
        />
        <IconButton
          className="tool-button"
          icon="delete"
          label="Delete page"
          hint={`Delete page ${current + 1}`}
          aria-expanded={confirmDelete}
          disabled={pageCount === null}
          onClick={() => setConfirmDelete(true)}
        />
      </div>
      {confirmDelete && (
        <div className="notebook-view__confirm" role="alertdialog" aria-label="Delete page">
          <span>Delete page {current + 1} and what’s written on it?</span>
          <button type="button" autoFocus onClick={() => void deletePage(current)}>
            Delete page
          </button>
          <button type="button" onClick={() => setConfirmDelete(false)}>
            Cancel
          </button>
        </div>
      )}
      {pageCount !== null && (
        <NotebookPages
          key={revision}
          notebook={notebook}
          pageCount={pageCount}
          onPage={setCurrent}
          pendingScroll={pendingScroll}
          flushRef={flushInk}
          keysActive={keysActive}
        />
      )}
    </div>
  );
}

/** The pages and the ink toolbar; remounted (new ink controller) when page indexes move. */
function NotebookPages({
  notebook,
  pageCount,
  onPage,
  pendingScroll,
  flushRef,
  keysActive,
}: {
  notebook: Notebook;
  pageCount: number;
  onPage: (page: number) => void;
  pendingScroll: React.MutableRefObject<number | null>;
  flushRef: React.MutableRefObject<(() => Promise<void>) | null>;
  keysActive?: (() => boolean) | undefined;
}) {
  const keysActiveRef = useRef(keysActive);
  keysActiveRef.current = keysActive;
  const repos = useRepos();
  const theme = useTheme();
  const feedback = useFeedback();
  const settings = useSettings();
  const { penPresets, highlighterPresets, drawToggleKey, pressureCurve, toolbarSide } =
    settings.ink;
  const host = useRef<HTMLDivElement>(null);
  const scroller = useRef<NotebookScroller | null>(null);
  const onPageRef = useRef(onPage);
  onPageRef.current = onPage;

  // One controller per mount: ink is per page index, like a book's (§9.4 "same format").
  const ink = useMemo(() => {
    const id = notebook.id;
    return new InkController(
      { pen: [], highlighter: [] },
      {
        backend: {
          load: async (page) => {
            const strokes = (await repos.notebookPages.at(id, page))?.strokes;
            return strokes && strokes.length > 0 ? strokes : null;
          },
          save: (page, bytes) =>
            repos.notebookPages.saveStrokes(id, page, bytes ?? new Uint8Array(0)),
        },
        journal: new InkJournal(browserJournalStore(), notebookInkKey(id)),
        onError: (err) => {
          if (import.meta.env.DEV) console.error(err);
          feedback.show('Some ink couldn’t be saved yet; it is kept and saved again later.', {
            tone: 'error',
          });
        },
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const text = useMemo(
    () =>
      new NotebookTextStore(
        {
          load: async (page) => (await repos.notebookPages.at(notebook.id, page))?.textBoxes ?? [],
          save: (page, boxes) => repos.notebookPages.saveTextBoxes(notebook.id, page, boxes),
        },
        browserJournalStore(),
        notebook.id,
        (err) => {
          if (import.meta.env.DEV) console.error(err);
          feedback.show('Some text couldn’t be saved yet; it is kept and saved again later.', {
            tone: 'error',
          });
        },
      ),
    // One store per mount, like the ink controller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const embeds = useMemo(
    () =>
      new NotebookEmbedStore(
        {
          load: async (page) => (await repos.notebookPages.at(notebook.id, page))?.embeds ?? [],
          save: (page, list) => repos.notebookPages.saveEmbeds(notebook.id, page, list),
        },
        browserJournalStore(),
        notebook.id,
        (err) => {
          if (import.meta.env.DEV) console.error(err);
          feedback.show('An equation couldn’t be saved yet; it is kept and saved again later.', {
            tone: 'error',
          });
        },
      ),
    // One store per mount, like the ink controller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const bridge = useSplitBridge();
  flushRef.current = async () => {
    await Promise.all([ink.close(), text.flush(), embeds.flush()]);
  };

  useEffect(() => ink.setLook(inkPalette(theme), pressureCurve), [ink, theme, pressureCurve]);
  useEffect(
    () => ink.setPresets({ pen: penPresets, highlighter: highlighterPresets }),
    [ink, penPresets, highlighterPresets],
  );
  // The book's tools, colors and widths; the mouse writes (a notebook is for writing), and the
  // book-only tools (copy text, snip) fall back to the pen.
  useEffect(() => {
    const store = browserJournalStore();
    const saved = loadInkToolMemory(store);
    if (saved) ink.restore(saved);
    if (isSelectTool(ink.inputState().tool)) ink.setTool(ink.toolbar().writing);
    ink.setDrawMode(true);
    let last = JSON.stringify(ink.memory());
    return ink.onStateChange(() => {
      // The notebook's text tool isn't remembered: in a book, 'text' is copy text.
      if (isSelectTool(ink.inputState().tool)) return;
      const json = JSON.stringify(ink.memory());
      if (json === last) return;
      last = json;
      saveInkToolMemory(store, ink.memory());
    });
  }, [ink]);

  // Never lose ink (CLAUDE.md): journal on hide/unload, save what's pending, save on close.
  useEffect(() => {
    const away = () => {
      ink.journalNow();
      void ink.flush();
      text.flush().catch(() => {}); // journaled already; a failure is reported by the next save
      embeds.flush().catch(() => {});
    };
    const onVisibility = () => document.visibilityState === 'hidden' && away();
    window.addEventListener('pagehide', away);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', away);
      document.removeEventListener('visibilitychange', onVisibility);
      void ink.close();
      text.flush().catch(() => {}); // stays journaled; saved when the notebook opens again
      embeds.flush().catch(() => {});
    };
  }, [ink, text, embeds]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const start = pendingScroll.current ?? notebook.lastPosition?.page ?? 0;
    const s = new NotebookScroller(el, {
      ink,
      pageSize: notebook.pageSize,
      template: notebook.template,
      pageCount,
      text,
      embeds,
      bridge,
      onEmbedAway: () =>
        feedback.show('Open this equation’s book beside the notebook to go to it.'),
      initialPosition: {
        page: Math.min(start, pageCount - 1),
        pageOffset: pendingScroll.current === null ? (notebook.lastPosition?.pageOffset ?? 0) : 0,
      },
      onPageChange: (p) => onPageRef.current(p),
      onPosition: (p) => {
        // Where the notebook was left: a convenience, so a failed write isn't worth a message.
        void repos.notebooks
          .update(notebook.id, { lastPosition: { page: p.page, pageOffset: p.pageOffset } })
          .catch(() => {});
      },
    });
    pendingScroll.current = null;
    scroller.current = s;
    // In a folder split, equations dragged out of the book land here (T2.5.4).
    bridge?.setDropTarget(el, (drop, x, y) => s.dropEquation(drop, x, y));
    return () => {
      bridge?.setDropTarget(null, null);
      s.destroy();
      scroller.current = null;
    };
    // Built once per mount; page count changes go through setPageCount below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ink]);

  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    s.setPageCount(pageCount);
    const to = pendingScroll.current;
    pendingScroll.current = null;
    if (to !== null) s.scrollToPage(to);
  }, [pageCount, pendingScroll]);

  // Ink shortcuts, as in a book (shortcuts.ts).
  useEffect(() => {
    const undo = shortcut('ink-undo');
    const redo = shortcut('ink-redo');
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (keysActiveRef.current && !keysActiveRef.current()) return; // the book pane's keys
      if (undo && matchesShortcut(e, undo)) {
        e.preventDefault();
        ink.undo();
      } else if (redo && matchesShortcut(e, redo)) {
        e.preventDefault();
        ink.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ink]);

  return (
    <div className="notebook-view__body" data-ink-side={toolbarSide}>
      <div
        ref={host}
        className="nb-scroller"
        tabIndex={0}
        aria-label={`${notebook.title}, pages`}
      />
      <InkToolbar
        ink={ink}
        palette={inkPalette(theme)}
        drawKey={drawToggleKey}
        selectTools={false}
        typeTool
      />
    </div>
  );
}
