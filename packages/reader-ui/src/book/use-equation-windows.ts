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
  type EquationEntry,
  type EquationWindowState,
  type ViewPosition,
  type Viewport,
  type WindowStack,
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

/**
 * Pinned equation windows of one book (§13.2, T1.3.2), saved with its workspace. Every change is
 * journaled synchronously, then saved to IndexedDB after a short debounce (and on pagehide), so
 * windows survive an immediate reload.
 */
export function useEquationWindows({
  bookId,
  repos,
  max,
  position,
}: {
  bookId: string;
  repos: Repositories;
  max: number;
  /** The reading position, stored as the workspace's single pane. */
  position: () => ViewPosition | undefined;
}) {
  const [stack, setStack] = useState<WindowStack>(EMPTY_STACK);
  const stackRef = useRef(stack);
  const loaded = useRef(false);
  const maxRef = useRef(max);
  maxRef.current = max;
  const positionRef = useRef(position);
  positionRef.current = position;
  const journal = useRef<JsonJournal<EquationWindowState[]> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = useRef<() => void>(() => {});

  useEffect(() => {
    let cancelled = false;
    loaded.current = false;
    const j = new JsonJournal<EquationWindowState[]>(
      browserJournalStore(),
      `reader.windows.${bookId}`,
    );
    journal.current = j;
    save.current = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!loaded.current) return;
      const windows = stackRef.current.windows;
      const pos = positionRef.current();
      void repos.workspaces
        .save({
          bookId,
          layout: '1',
          panes: pos ? [{ kind: 'pdf', position: pos }] : [],
          focusedPane: 0,
          openEquationWindows: windows,
        })
        .then(
          () => j.clear(windows),
          (err: unknown) => {
            if (import.meta.env.DEV) console.error(err);
          },
        );
    };
    const apply = (saved: readonly unknown[]) => {
      const next = restore(saved, viewport(), maxRef.current);
      stackRef.current = next;
      setStack(next);
      loaded.current = true;
    };
    // A journal entry means the last IndexedDB save didn't land: it is the newest.
    const journaled = j.read();
    if (Array.isArray(journaled)) {
      apply(journaled);
      save.current();
    } else {
      repos.workspaces.getForBook(bookId).then(
        (ws) => {
          if (!cancelled) apply(ws?.openEquationWindows ?? []);
        },
        (err: unknown) => {
          if (import.meta.env.DEV) console.error(err);
          if (!cancelled) apply([]);
        },
      );
    }
    const flush = () => {
      if (timer.current) save.current();
    };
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
  }, [bookId, repos]);

  function update(f: (s: WindowStack) => WindowStack) {
    const next = f(stackRef.current);
    if (next === stackRef.current) return;
    stackRef.current = next;
    setStack(next);
    if (!loaded.current) return;
    journal.current?.write(next.windows);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save.current(), SAVE_DELAY_MS);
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

  return {
    windows: stack.windows,
    count: () => stackRef.current.windows.length,
    open,
    raise: (id: string) => update((s) => raise(s, id)),
    close: (id: string) => update((s) => close(s, id)),
    closeTopmost: () => update(closeTopmost),
    move: (id: string, x: number, y: number) => update((s) => moveTo(s, id, x, y, viewport())),
    resize: (id: string, w: number, h: number) => update((s) => resizeTo(s, id, w, h, viewport())),
  };
}
