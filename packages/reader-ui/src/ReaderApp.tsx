import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  APP_NAME,
  AUTO_RENDER_CACHE_MB,
  PDF_FILE_OPTIONS,
  resolveTheme,
  shareResultMessage,
  warmFilterIntensity,
  type Book,
  type BookTarget,
  type Folder,
  type FolderSplit,
  type Notebook,
  type IncomingShare,
  type OpenedFile,
  type PageImageAdjust,
  type PageSettings,
  type Platform,
  type UrlAccess,
} from '@reader/core';
import { createRepositories, ReaderDB, type Repositories } from '@reader/storage';
import { AppProviders, useRepos, useSettings, useSettingsStore } from './app-context';
import { ShortcutsHelp } from './settings/ShortcutsHelp';
import { isTypingTarget, matchesShortcut, setShortcutOverrides, shortcutFor } from './shortcuts';
import { browserJournalStore } from './book/position-journal';
import { SettingsStore } from './settings/settings-store';
import { BookView } from './book/BookView';
import { openBook, type BookSession } from './book/open-book';
import { PlatformProvider, usePlatform } from './platform-context';
import { AccessCard } from './start/AccessCard';
import { AppearanceMenu } from './book/AppearanceMenu';
import { FeedbackProvider, useFeedback } from './feedback/FeedbackProvider';
import { Home } from './start/Home';
import { ShareSheet } from './start/ShareSheet';
import { addShared } from './start/add-shared';
import { UpdatesButton } from './updates/UpdatesButton';
import { FolderSplitView, type SplitPane } from './split/FolderSplitView';
import { SplitBridge, SplitBridgeContext } from './split/split-bridge';
import { DataTransfer } from './transfer/DataTransfer';
import { useAppUpdates } from './updates/use-app-updates';
import { applyComfortOverlays, applyTheme, applyUiSettings } from './theme/apply-theme';
import './styles/tokens.css';
import './styles/shell.css';

export interface ReaderAppProps {
  platform: Platform;
  /**
   * Settings applied above everything stored (validated by core), e.g. the web harness's
   * `?theme=` for tests and the bench. Never saved.
   */
  settings?: unknown;
  /** Open this URL at start (`viewer.html?file=<url>`, §13.1). */
  initialUrl?: string | null;
  /** Storage; defaults to the app database. Tests pass their own. */
  repos?: Repositories;
}

function minutesNow(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

/** Re-evaluated once a minute, so time schedules (dark theme, warm filter) switch on time. */
function useMinuteClock(): number {
  const [minutes, setMinutes] = useState(minutesNow);
  useEffect(() => {
    const id = setInterval(() => setMinutes(minutesNow()), 60_000);
    return () => clearInterval(id);
  }, []);
  return minutes;
}

function useSystemDark(): boolean {
  const query = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return dark;
}

export function ReaderApp({ platform, settings, initialUrl, repos }: ReaderAppProps) {
  const db = useMemo(() => repos ?? createRepositories(new ReaderDB()), [repos]);
  const store = useMemo(
    () => new SettingsStore(db.settings, browserJournalStore(), settings ? [settings] : []),
    [db, settings],
  );
  const [ready, setReady] = useState(false);

  // Stored settings first (a few ms), so a dark theme never flashes light.
  useEffect(() => {
    let cancelled = false;
    store.onError = (err) => {
      if (import.meta.env.DEV) console.error(err);
    };
    store.loadGlobal().then(
      () => !cancelled && setReady(true),
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (!cancelled) setReady(true); // defaults are better than no app
      },
    );
    // Never lose a change: save when the page is hidden or goes away.
    const flush = () => void store.flush();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, [store]);

  const resolved = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { brightness, contrast, gamma, sharpen } = resolved.page;
  // Stable identity: BookView rebuilds its filter chain only when a value changes.
  const pageImage = useMemo<PageImageAdjust>(
    () => ({ brightness, contrast, gamma, sharpen }),
    [brightness, contrast, gamma, sharpen],
  );
  const minutes = useMinuteClock();
  const systemDark = useSystemDark();
  const theme = useMemo(
    () => resolveTheme(resolved.theme, { systemDark, minutesOfDay: minutes }),
    [resolved, systemDark, minutes],
  );

  // Layout effect: the theme must be on :root before the first paint, or dark themes flash light.
  useLayoutEffect(() => {
    const root = document.documentElement;
    applyTheme(root, theme);
    applyUiSettings(root, resolved.ui);
    root.dataset.linkHint = resolved.equations.linkHint;
    applyComfortOverlays(
      root,
      warmFilterIntensity(resolved.theme, minutes),
      resolved.theme.extraDim,
    );
  }, [theme, resolved, minutes]);

  // Rotation lock (T2.2.4): app-wide, on hosts that can lock it.
  const orientation = resolved.ui.orientation;
  useEffect(() => {
    if (!ready) return;
    platform.setOrientation?.(orientation).catch((err: unknown) => {
      if (import.meta.env.DEV) console.error('rotation lock failed', err);
    });
  }, [platform, orientation, ready]);

  if (!ready) return null;
  return (
    <PlatformProvider platform={platform}>
      <AppProviders repos={db} theme={theme} settings={store}>
        {/* Comfort overlays (§10.1): amber warm filter and extra dim, over everything. */}
        <div className="comfort-overlay comfort-overlay--warm" aria-hidden="true" />
        <div className="comfort-overlay comfort-overlay--dim" aria-hidden="true" />
        <FeedbackProvider>
          <ReaderShell
            initialUrl={initialUrl ?? null}
            originalColors={resolved.theme.originalColors}
            zoomSetting={resolved.page.zoom}
            trimSetting={resolved.page.trimMargins}
            manualCrop={resolved.page.manualCrop}
            pageImage={pageImage}
            firstPrintedPage={resolved.page.firstPrintedPage}
            cacheBytes={
              (resolved.memory.renderCacheMB || AUTO_RENDER_CACHE_MB[platform.getDeviceClass()]) *
              1024 *
              1024
            }
          />
        </FeedbackProvider>
      </AppProviders>
    </PlatformProvider>
  );
}

type BlockedUrl = {
  url: string;
  access: Extract<UrlAccess, 'needs-file-access' | 'needs-site-permission'>;
};

type ShellState =
  | { kind: 'start'; blocked?: BlockedUrl }
  /** `startAt`: open at this place (a row of a folder's Annotations view, T2.4.5). */
  | { kind: 'open'; session: BookSession; startAt?: BookTarget; split?: SplitState };

/** A folder's book + notebook split screen (§9.3, T2.5.3); the book is the open session. */
interface SplitState {
  folderId: string;
  /** The folder's books and notebooks, for the pane pickers. */
  books: Book[];
  notebooks: Notebook[];
  notebook: Notebook;
  /** The book pane's share of the screen. */
  ratio: number;
}

/** Messages about opening a book share this key, so a new attempt clears the last one. */
const OPEN_MESSAGE = 'open';

function ReaderShell({
  initialUrl,
  originalColors,
  cacheBytes,
  zoomSetting,
  trimSetting,
  manualCrop,
  pageImage,
  firstPrintedPage,
}: {
  initialUrl: string | null;
  originalColors: boolean;
  cacheBytes: number;
  zoomSetting: PageSettings['zoom'];
  trimSetting: PageSettings['trimMargins'];
  manualCrop: PageSettings['manualCrop'];
  pageImage: PageImageAdjust;
  firstPrintedPage: number;
}) {
  const platform = usePlatform();
  // Subscribed for the whole app session, so a download keeps reporting while a book is open.
  const updateState = useAppUpdates(platform.updates);
  const repos = useRepos();
  const settingsStore = useSettingsStore();
  const feedback = useFeedback();
  const [state, setState] = useState<ShellState>({ kind: 'start' });
  /** An open in flight: a second one (double tap, drop) waits its turn instead of racing it. */
  const opening = useRef(false);
  /** A book replaced by another one, closed once its view is gone. */
  const retiring = useRef<BookSession | null>(null);
  useEffect(() => {
    const old = retiring.current;
    retiring.current = null;
    void old?.close();
  }, [state]);
  /** The folder open on the start screen (T2.4.2): kept while a book is open, so Library returns to it. */
  const [homeFolder, setHomeFolder] = useState<string | null>(null);
  /** Bumped after files arrive from outside, so the folder screens read them again. */
  const [homeRevision, setHomeRevision] = useState(0);
  /** Files another app shared, waiting for "which folder?" (T2.4.4). */
  const [shared, setShared] = useState<IncomingShare | null>(null);
  /** The keyboard shortcuts overlay (T1.7.4, `?`). */
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const resolvedSettings = useSettings();
  // Remapped shortcuts apply to every key handler at once (they read the live registry).
  useLayoutEffect(
    () => setShortcutOverrides(resolvedSettings.input.shortcuts),
    [resolvedSettings.input.shortcuts],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const help = shortcutFor('shortcuts-help');
      if (!help || isTypingTarget(e.target) || !matchesShortcut(e, help)) return;
      e.preventDefault();
      setShortcutsOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const shortcutsHelp = shortcutsOpen && <ShortcutsHelp onClose={() => setShortcutsOpen(false)} />;
  const sessionRef = useRef<BookSession | null>(null);
  const [dragging, setDragging] = useState(false);
  /** Split screen: the pane keyboard shortcuts go to. */
  const activePane = useRef<SplitPane>('book');
  /** The split's two panes' link (T2.5.4): the book's renders and jumps, the notebook's drops. */
  const bridge = useMemo(() => new SplitBridge(), []);

  // The folder remembers its last split (§9.3): items and divider, whenever they change.
  const split = state.kind === 'open' ? state.split : undefined;
  const splitBookId = state.kind === 'open' ? state.session.book.id : null;
  useEffect(() => {
    if (!split || !splitBookId) return;
    const lastLayout: FolderSplit = {
      bookId: splitBookId,
      notebookId: split.notebook.id,
      ratio: split.ratio,
    };
    // A convenience: a failed write isn't worth a message.
    repos.folders.update(split.folderId, { lastLayout }).catch(() => {});
  }, [repos, split, splitBookId]);

  // Startup budget (§10.2): bench/ reads this mark. Guarded because StrictMode runs effects twice.
  useEffect(() => {
    if (performance.getEntriesByName('app-ready', 'mark').length === 0) {
      performance.mark('app-ready');
    }
  }, []);

  // Close the open book when the shell goes away.
  useEffect(
    () => () => {
      void sessionRef.current?.close();
      sessionRef.current = null;
    },
    [],
  );

  async function open(
    getFile: () => Promise<OpenedFile | null>,
    url?: string,
    startAt?: { bookId: string; target: BookTarget },
    splitWith?: SplitState,
  ) {
    let file: OpenedFile | null = null;
    // No "Opening…" text (T2.8.1): the book just opens; the quiet indicator shows only if slow.
    // A URL's fetch counts as work; a file picker's wait is the user choosing, so it doesn't.
    let done = url ? feedback.busy() : null;
    try {
      file = await getFile();
      if (!file) return; // picker cancelled
      if (opening.current) {
        platform.closeFile(file);
        file = null;
        return;
      }
      opening.current = true;
      done ??= feedback.busy();
      feedback.clear(OPEN_MESSAGE);
      performance.clearMarks('first-page-rendered');
      const session = await openBook(file, { platform, repos });
      // This book's own settings (e.g. original colors) before its first frame.
      await settingsStore.openBook(session.book.id);
      // The book on screen (if any) stays until the new one replaces it; its session closes only
      // after its view has unmounted (and saved its place), in the effect below.
      retiring.current = sessionRef.current;
      sessionRef.current = session;
      // A target is for the book it was made for (the file picked again may be another one).
      const target = startAt?.bookId === session.book.id ? startAt.target : undefined;
      setState({
        kind: 'open',
        session,
        ...(target ? { startAt: target } : {}),
        ...(splitWith ? { split: splitWith } : {}),
      });
      // Background work (page sizes, hash) done: the bench's warm-open scenario waits for this.
      void session.settled.then(() => performance.mark('book-settled'));
    } catch (e) {
      if (import.meta.env.DEV) console.error(e);
      if (file) platform.closeFile(file);
      // A URL that couldn't even be fetched: the host may know why (file access, site rules).
      if (url && !file) {
        const access = await platform.urlAccess(url).catch(() => 'unknown' as const);
        if (access === 'needs-file-access' || access === 'needs-site-permission') {
          setState({ kind: 'start', blocked: { url, access } });
          return;
        }
      }
      // A failed open over an open book (drop, "Open with") leaves that book on screen.
      setState((s) => (s.kind === 'open' ? s : { kind: 'start' }));
      feedback.show(
        file
          ? `Couldn't open ${file.name}. It may be damaged or not a PDF.`
          : "Couldn't open that file.",
        { tone: 'error', key: OPEN_MESSAGE },
      );
    } finally {
      if (file) opening.current = false;
      done?.();
    }
  }

  /** Back to the Library: close the book (saving its place and settings first). */
  async function closeBook() {
    const session = sessionRef.current;
    sessionRef.current = null;
    setState({ kind: 'start' });
    await settingsStore.closeBook();
    await session?.close();
  }

  /** Reopens a Library book through its saved handle, or asks for the file again. */
  async function reopen(book: Book, target?: BookTarget, splitWith?: SplitState) {
    const startAt = target ? { bookId: book.id, target } : undefined;
    const choose = (message: string) =>
      feedback.show(message, {
        key: OPEN_MESSAGE,
        action: {
          label: `Choose “${book.fileName}”…`,
          run: () =>
            void open(() => platform.openFile(PDF_FILE_OPTIONS), undefined, startAt, splitWith),
        },
      });
    if (!book.handleKey) {
      choose(`Choose “${book.fileName}” again to reopen it: the browser didn’t keep access to it.`);
      return;
    }
    try {
      // This click is the user gesture Chrome needs to re-grant file permission.
      const restored = await platform.restoreHandle(book.handleKey, { requestPermission: true });
      if (restored.status === 'ok') {
        await open(async () => restored.file, undefined, startAt, splitWith);
      } else if (restored.status === 'needs-permission') {
        choose(
          `The reader needs permission to read “${book.fileName}”. Choose it again to reopen it.`,
        );
      } else {
        choose(`“${book.fileName}” was moved or deleted. Choose it again to reopen it.`);
      }
    } catch (e) {
      if (import.meta.env.DEV) console.error(e);
      choose(`Couldn’t reopen “${book.fileName}”. Choose it again to reopen it.`);
    }
  }

  /** A folder's Split (T2.5.3): its book in the reader, its notebook beside it. */
  async function openSplit(folderId: string, layout: FolderSplit) {
    try {
      const items = await repos.folderItems.forFolder(folderId);
      const books: Book[] = [];
      const notebooks: Notebook[] = [];
      for (const i of items) {
        if (i.kind === 'book') {
          const b = await repos.books.get(i.refId);
          if (b) books.push(b);
        } else if (i.kind === 'notebook') {
          const n = await repos.notebooks.get(i.refId);
          if (n) notebooks.push(n);
        }
      }
      const book = books.find((b) => b.id === layout.bookId);
      const notebook = notebooks.find((n) => n.id === layout.notebookId);
      if (!book || !notebook) throw new Error('split items left the folder');
      activePane.current = 'book';
      await reopen(book, undefined, { folderId, books, notebooks, notebook, ratio: layout.ratio });
    } catch (e) {
      if (import.meta.env.DEV) console.error(e);
      feedback.show('The split screen couldn’t be opened. Try again.', { tone: 'error' });
    }
  }

  /** Changes the open split (divider, notebook), if the screen is still split. */
  function updateSplit(change: Partial<SplitState>) {
    setState((s) =>
      s.kind === 'open' && s.split ? { ...s, split: { ...s.split, ...change } } : s,
    );
  }

  /** The notebook pane closed: the book stays, full screen. */
  function unsplit() {
    activePane.current = 'book';
    setState((s) => {
      if (s.kind !== 'open') return s;
      const { split: _gone, ...rest } = s;
      return rest;
    });
  }

  // Drag and drop a PDF anywhere (§13.1). Chrome also hands over a file handle, which keeps the
  // book reopenable from the Library.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      // Only when leaving the window (relatedTarget null), not when crossing child elements.
      if (!e.relatedTarget) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      const items = [...(e.dataTransfer?.items ?? [])].filter((i) => i.kind === 'file');
      const item = items.find((i) => i.type === 'application/pdf') ?? items[0];
      const file = item?.getAsFile();
      if (!item || !file) return;
      // Must be called during the event; it resolves later.
      const handle = (
        item as DataTransferItem & { getAsFileSystemHandle?: () => Promise<unknown> }
      ).getAsFileSystemHandle?.();
      void open(async () =>
        platform.adoptFile({ file, handle: (await handle?.catch(() => undefined)) ?? undefined }),
      );
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
    // open() is recreated each render but only uses stable values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dropOverlay = dragging && (
    <div className="drop-overlay" aria-hidden="true">
      Drop the PDF to open it
    </div>
  );

  // `?file=` from the host: open once (StrictMode runs effects twice in dev).
  const openedInitial = useRef(false);
  useEffect(() => {
    if (!initialUrl || openedInitial.current) return;
    openedInitial.current = true;
    void open(() => platform.openUrl(initialUrl), initialUrl);
    // A one-shot start-up action: re-running it when open() changes identity would reopen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrl]);

  // Files the host hands over while the app runs (Android "Open with" / share).
  useEffect(() => {
    if (!platform.onIncomingFile) return;
    return platform.onIncomingFile((file) => void open(async () => file));
    // open() changes identity every render; the subscription must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);

  // "Share → Add to folder…" (T2.4.4). A newer share replaces one still waiting.
  useEffect(() => {
    if (!platform.onIncomingShare) return;
    return platform.onIncomingShare((share) => {
      if (share.files.length === 0) {
        const { text, tone } = shareResultMessage({ added: 0, failed: share.failed }, '');
        feedback.show(share.failed > 0 ? 'The shared files couldn’t be read.' : text, { tone });
        return;
      }
      setShared((old) => {
        for (const f of old?.files ?? []) platform.closeFile(f);
        return share;
      });
    });
  }, [platform, feedback]);

  function cancelShare() {
    for (const f of shared?.files ?? []) platform.closeFile(f);
    setShared(null);
  }

  async function addShareTo(folder: Folder) {
    const share = shared;
    if (!share) return;
    setShared(null);
    const key = 'adding-shared';
    const busy = feedback.busy();
    const result = await addShared(share.files, folder, { platform, repos }, (done, total) => {
      if (done < total && total > 1)
        feedback.show(`Adding ${done + 1} of ${total}…`, { key, sticky: true });
      else feedback.clear(key);
    }).finally(() => {
      busy();
      feedback.clear(key);
    });
    const { text, tone } = shareResultMessage(
      { added: result.added, failed: result.failed + share.failed },
      folder.name,
    );
    setHomeRevision((r) => r + 1);
    if (sessionRef.current && result.added > 0) {
      // Reading: the book stays; the folder is one tap away.
      feedback.show(text, {
        tone,
        action: {
          label: 'Open folder',
          run: () => {
            setHomeFolder(folder.id);
            void closeBook();
          },
        },
      });
    } else {
      if (result.added > 0) setHomeFolder(folder.id);
      feedback.show(text, { tone });
    }
  }

  const shareSheet = shared && (
    <ShareSheet
      share={shared}
      onCancel={cancelShare}
      onChoose={(folder) => {
        addShareTo(folder).catch((err: unknown) => {
          if (import.meta.env.DEV) console.error(err);
          feedback.show('The shared files couldn’t be added. Try again.', { tone: 'error' });
        });
      }}
      onRead={(file) => {
        setShared(null);
        void open(async () => file);
      }}
    />
  );

  if (state.kind === 'open') {
    const splitNow = state.split;
    const bookView = (
      <BookView
        // One view per book: opening a book over another (drop, Android "Open with") must
        // tear the first one down (saving its place) instead of reusing its state.
        key={state.session.book.id}
        onClose={() => void closeBook()}
        session={state.session}
        originalColors={originalColors}
        cacheBytes={cacheBytes}
        zoomSetting={zoomSetting}
        trim={trimSetting}
        manualCrop={manualCrop}
        pageImage={pageImage}
        firstPrintedPage={firstPrintedPage}
        {...(state.startAt ? { startAt: state.startAt } : {})}
        {...(splitNow ? { keysActive: () => activePane.current === 'book' } : {})}
      />
    );
    return (
      <>
        {dropOverlay}
        {splitNow ? (
          <SplitBridgeContext.Provider value={bridge}>
            <FolderSplitView
              ratio={splitNow.ratio}
              bookId={state.session.book.id}
              books={splitNow.books}
              notebook={splitNow.notebook}
              notebooks={splitNow.notebooks}
              bookPane={bookView}
              activePane={activePane}
              onRatio={(ratio) => updateSplit({ ratio })}
              onPickBook={(b) => {
                if (b.id !== state.session.book.id) void reopen(b, undefined, splitNow);
              }}
              onPickNotebook={(notebook) => updateSplit({ notebook })}
              onCloseNotebook={unsplit}
            />
          </SplitBridgeContext.Provider>
        ) : (
          bookView
        )}
        {shareSheet}
        {shortcutsHelp}
      </>
    );
  }
  return (
    <main className="reader-shell" data-device-class={platform.getDeviceClass()}>
      <header className="start-header">
        <h1>{APP_NAME}</h1>
        <div className="start-header__tools">
          <AppearanceMenu scope="app" />
          {platform.updates && updateState && (
            <UpdatesButton updates={platform.updates} state={updateState} />
          )}
        </div>
      </header>
      <div className="start-actions">
        <button type="button" onClick={() => void open(() => platform.openFile(PDF_FILE_OPTIONS))}>
          Open file…
        </button>
        <DataTransfer onImported={() => setHomeRevision((r) => r + 1)} />
      </div>
      {state.kind === 'start' && state.blocked && (
        <AccessCard
          url={state.blocked.url}
          access={state.blocked.access}
          onRetry={() => {
            const { url } = state.blocked ?? { url: '' };
            void open(() => platform.openUrl(url), url);
          }}
        />
      )}
      <Home
        key={homeRevision}
        folderId={homeFolder}
        onFolder={setHomeFolder}
        onOpenBook={(b, target) => void reopen(b, target)}
        onSplit={(folderId, layout) => void openSplit(folderId, layout)}
      />
      {dropOverlay}
      {shareSheet}
      {shortcutsHelp}
    </main>
  );
}
