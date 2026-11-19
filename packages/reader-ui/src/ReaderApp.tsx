import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  APP_NAME,
  AUTO_RENDER_CACHE_MB,
  PDF_FILE_OPTIONS,
  resolveTheme,
  warmFilterIntensity,
  type OpenedFile,
  type PageSettings,
  type Platform,
  type UrlAccess,
} from '@reader/core';
import { createRepositories, ReaderDB, type Repositories } from '@reader/storage';
import { AppProviders, useRepos, useSettingsStore } from './app-context';
import { browserJournalStore } from './book/position-journal';
import { SettingsStore } from './settings/settings-store';
import { BookView } from './book/BookView';
import { openBook, type BookSession } from './book/open-book';
import { PlatformProvider, usePlatform } from './platform-context';
import { AccessCard } from './start/AccessCard';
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
    applyComfortOverlays(
      root,
      warmFilterIntensity(resolved.theme, minutes),
      resolved.theme.extraDim,
    );
  }, [theme, resolved, minutes]);

  if (!ready) return null;
  return (
    <PlatformProvider platform={platform}>
      <AppProviders repos={db} theme={theme} settings={store}>
        {/* Comfort overlays (§10.1): amber warm filter and extra dim, over everything. */}
        <div className="comfort-overlay comfort-overlay--warm" aria-hidden="true" />
        <div className="comfort-overlay comfort-overlay--dim" aria-hidden="true" />
        <ReaderShell
          initialUrl={initialUrl ?? null}
          originalColors={resolved.theme.originalColors}
          zoomSetting={resolved.page.zoom}
          trimSetting={resolved.page.trimMargins}
          manualCrop={resolved.page.manualCrop}
          cacheBytes={
            (resolved.memory.renderCacheMB || AUTO_RENDER_CACHE_MB[platform.getDeviceClass()]) *
            1024 *
            1024
          }
        />
      </AppProviders>
    </PlatformProvider>
  );
}

type BlockedUrl = {
  url: string;
  access: Extract<UrlAccess, 'needs-file-access' | 'needs-site-permission'>;
};

type ShellState =
  | { kind: 'start'; message: string; blocked?: BlockedUrl }
  | { kind: 'opening'; name: string }
  | { kind: 'open'; session: BookSession };

function ReaderShell({
  initialUrl,
  originalColors,
  cacheBytes,
  zoomSetting,
  trimSetting,
  manualCrop,
}: {
  initialUrl: string | null;
  originalColors: boolean;
  cacheBytes: number;
  zoomSetting: PageSettings['zoom'];
  trimSetting: PageSettings['trimMargins'];
  manualCrop: PageSettings['manualCrop'];
}) {
  const platform = usePlatform();
  const repos = useRepos();
  const settingsStore = useSettingsStore();
  const [state, setState] = useState<ShellState>({ kind: 'start', message: '' });
  const sessionRef = useRef<BookSession | null>(null);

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

  async function open(getFile: () => Promise<OpenedFile | null>, url?: string) {
    let file: OpenedFile | null = null;
    try {
      file = await getFile();
      if (!file) return; // picker cancelled
      setState({ kind: 'opening', name: file.name });
      performance.clearMarks('first-page-rendered');
      const session = await openBook(file, { platform, repos });
      // This book's own settings (e.g. original colors) before its first frame.
      await settingsStore.openBook(session.book.id);
      await sessionRef.current?.close();
      sessionRef.current = session;
      setState({ kind: 'open', session });
      // Background work (page sizes, hash) done: the bench's warm-open scenario waits for this.
      void session.settled.then(() => performance.mark('book-settled'));
    } catch (e) {
      if (import.meta.env.DEV) console.error(e);
      if (file) platform.closeFile(file);
      // A URL that couldn't even be fetched: the host may know why (file access, site rules).
      if (url && !file) {
        const access = await platform.urlAccess(url).catch(() => 'unknown' as const);
        if (access === 'needs-file-access' || access === 'needs-site-permission') {
          setState({ kind: 'start', message: '', blocked: { url, access } });
          return;
        }
      }
      setState({
        kind: 'start',
        message: file
          ? `Couldn't open ${file.name}. It may be damaged or not a PDF.`
          : "Couldn't open that file.",
      });
    }
  }

  // `?file=` from the host: open once (StrictMode runs effects twice in dev).
  const openedInitial = useRef(false);
  useEffect(() => {
    if (!initialUrl || openedInitial.current) return;
    openedInitial.current = true;
    void open(() => platform.openUrl(initialUrl), initialUrl);
    // A one-shot start-up action: re-running it when open() changes identity would reopen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrl]);

  if (state.kind === 'open') {
    return (
      <BookView
        session={state.session}
        originalColors={originalColors}
        cacheBytes={cacheBytes}
        zoomSetting={zoomSetting}
        trim={trimSetting}
        manualCrop={manualCrop}
      />
    );
  }
  return (
    <main className="reader-shell">
      <h1>{APP_NAME}</h1>
      <button
        type="button"
        disabled={state.kind === 'opening'}
        onClick={() => void open(() => platform.openFile(PDF_FILE_OPTIONS))}
      >
        Open file…
      </button>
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
      <p role="status" data-device-class={platform.getDeviceClass()}>
        {state.kind === 'opening' ? `Opening ${state.name}…` : state.message}
      </p>
    </main>
  );
}
