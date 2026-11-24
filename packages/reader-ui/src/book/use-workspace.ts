import { useEffect, useRef, useState } from 'react';
import {
  EMPTY_STACK,
  clampAll,
  close,
  closeTopmost,
  moveTo,
  pin,
  raise,
  resizeTo,
  restore,
  restorePanes,
  type EquationEntry,
  type EquationWindowState,
  type PanesState,
  type ViewPosition,
  type Viewport,
  type WindowStack,
  type Workspace,
} from '@reader/core';
import type { Repositories } from '@reader/storage';
import { browserJournalStore } from './position-journal';
import { JsonJournal } from './json-journal';
import { cropCssSize } from './CropCanvas';

const viewport = (): Viewport => ({ width: window.innerWidth, height: window.innerHeight });
/** The note field under the crop (T1.3.4), CSS px. */
const NOTE_HEIGHT = 72;
/** Title bar, body padding and note field around the crop. */
const CHROME = { width: 24, height: 52 + NOTE_HEIGHT };
const SAVE_DELAY_MS = 400;

/** What's journaled and saved: the workspace minus record fields. */
type Draft = Pick<Workspace, 'layout' | 'panes' | 'focusedPane' | 'openEquationWindows' | 'split'>;

/**
 * A book's workspace (T1.3.2 windows, T1.4.4 panes): the pinned equation windows it owns, plus
 * the split layout, pane places and focus it reads from the caller. Every change is journaled
 * synchronously, then saved to IndexedDB after a short pause and on pagehide, so the workspace
 * survives an immediate reload. Once loaded, `restored` holds the panes state to apply.
 */
export function useWorkspace({
  bookId,
  repos,
  max,
  pageCount,
  fallback,
  panes,
}: {
  bookId: string;
  repos: Repositories;
  max: number;
  pageCount: number;
  /** Where a pane with no saved place opens (the book's last reading position). */
  fallback: ViewPosition;
  /** The panes as they are now. */
  panes: () => Omit<PanesState, 'positions'> & { positions: readonly ViewPosition[] };
}) {
  const [stack, setStack] = useState<WindowStack>(EMPTY_STACK);
  const [restored, setRestored] = useState<PanesState | null>(null);
  const stackRef = useRef(stack);
  const loaded = useRef(false);
  const maxRef = useRef(max);
  maxRef.current = max;
  const panesRef = useRef(panes);
  panesRef.current = panes;
  const journal = useRef<JsonJournal<Draft> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = useRef<() => void>(() => {});

  const draft = (): Draft => {
    const p = panesRef.current();
    return {
      layout: p.layout,
      panes: p.positions.map((position) => ({ kind: 'pdf', position })),
      focusedPane: p.focusedPane,
      split: p.split,
      openEquationWindows: stackRef.current.windows,
    };
  };

  useEffect(() => {
    let cancelled = false;
    loaded.current = false;
    setRestored(null);
    const store = browserJournalStore();
    const j = new JsonJournal<Draft>(store, `reader.workspace.${bookId}`);
    journal.current = j;
    save.current = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!loaded.current) return;
      const d = draft();
      j.write(d);
      void repos.workspaces.save({ bookId, ...d }).then(
        () => j.clear(d),
        (err: unknown) => {
          if (import.meta.env.DEV) console.error(err);
        },
      );
    };
    const apply = (saved: Partial<Draft> | null) => {
      if (cancelled) return;
      const windows = Array.isArray(saved?.openEquationWindows) ? saved.openEquationWindows : [];
      const next = restore(windows, viewport(), maxRef.current);
      stackRef.current = next;
      setStack(next);
      setRestored(restorePanes(saved, pageCount, fallback));
      // Saving starts only once the caller has applied this (`applied`): a save before that
      // would write the not-yet-restored panes over the saved workspace.
    };
    // A journal entry means the last IndexedDB save didn't land: it is the newest. (Before
    // T1.4.4 only the windows were journaled, under another key.)
    const journaled = j.read();
    const oldWindows = new JsonJournal<unknown>(store, `reader.windows.${bookId}`);
    const legacy = oldWindows.read();
    if (journaled && typeof journaled === 'object') {
      apply(journaled as Partial<Draft>); // saved again once applied
    } else if (Array.isArray(legacy)) {
      apply({ openEquationWindows: legacy as EquationWindowState[] });
      oldWindows.clear(legacy);
    } else {
      repos.workspaces.getForBook(bookId).then(
        (ws) => apply(ws ?? null),
        (err: unknown) => {
          if (import.meta.env.DEV) console.error(err);
          apply(null);
        },
      );
    }
    // Pane places change by scrolling without telling us: always save on the way out.
    const flush = () => save.current();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    const onResize = () => update((s) => clampAll(s, viewport()));
    window.addEventListener('pagehide', flush);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
    // `fallback`/`pageCount` are read once per book; `draft`/`update` read refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, repos]);

  /** Something about the panes changed (layout, focus, a pane's place): save after a pause. */
  function touch() {
    if (!loaded.current) return;
    journal.current?.write(draft());
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save.current(), SAVE_DELAY_MS);
  }

  function update(f: (s: WindowStack) => WindowStack) {
    const next = f(stackRef.current);
    if (next === stackRef.current) return;
    stackRef.current = next;
    setStack(next);
    touch();
  }

  /** Opens a window for `entry` (raises it if open), cascading new ones from the top right. */
  function open(entry: EquationEntry) {
    const vp = viewport();
    const crop = cropCssSize(entry);
    const width = Math.min(crop.width + CHROME.width, vp.width * 0.6);
    const height = Math.min(crop.height + CHROME.height, vp.height * 0.6);
    const n = stackRef.current.windows.length;
    update((s) =>
      pin(
        s,
        {
          label: entry.label,
          page: entry.page,
          x: vp.width - width - 24 - (n % 5) * 28,
          y: 72 + (n % 5) * 28,
          width,
          height,
        },
        vp,
        maxRef.current,
      ),
    );
  }

  /** The caller has applied `restored`: from now on changes are saved (and saved once now). */
  function applied() {
    if (loaded.current) return;
    loaded.current = true;
    save.current();
  }

  return {
    windows: stack.windows,
    /** The saved panes state, once loaded (null before). */
    restored,
    applied,
    touch,
    count: () => stackRef.current.windows.length,
    open,
    raise: (id: string) => update((s) => raise(s, id)),
    close: (id: string) => update((s) => close(s, id)),
    closeTopmost: () => update(closeTopmost),
    move: (id: string, x: number, y: number) => update((s) => moveTo(s, id, x, y, viewport())),
    resize: (id: string, w: number, h: number) => update((s) => resizeTo(s, id, w, h, viewport())),
  };
}
