import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  NO_CROP,
  cropForPage,
  stepZoom,
  themePageRecolor,
  MAX_PAGE_PIXELS,
  NO_NUMBERING,
  pageNumberText,
  BreakTimer,
  TapRecognizer,
  type PageNumbering,
  pageFilterSpec,
  type PageImageAdjust,
  PRIORITY,
  cropRequest,
  entryPosition,
  resolveLabel,
  noteExcerpt,
  windowId,
  applyOverrides,
  type CropOverride,
  type EquationOverride,
  type NoteRow,
  type EquationNote,
  PANE_COUNT,
  DEFAULT_SPLIT,
  type PaneLayout,
  type Split,
  type PanesState,
  EMPTY_HISTORY,
  back as historyBack,
  canReturn,
  forward as historyForward,
  jump,
  returnToggle,
  type JumpHistory,
  type Move,
  type Place,
  markerForShortcut,
  nextColorSlot,
  nextOrder,
  prerenderPages,
  reorderMarkers,
  sortMarkers,
  type Marker,
  type Rect,
  type BookTarget,
  type EquationEntry,
  type Line,
  type EquationWindowState,
  type IndexSnapshot,
  type PageSettings,
  type ZoomMode,
} from '@reader/core';
import { TrimMeasurer } from '../pdf/trim-measurer';
import { makeThumbnail } from '../pdf/thumbnail';
import { Indexer } from '../indexer/indexer';
import { useFeedback } from '../feedback/FeedbackProvider';
import { useSettings, useSettingsStore } from '../app-context';
import { useKeepAwake } from './use-keep-awake';
import { InkController } from '../ink/ink-controller';
import { InkJournal, fromBase64, toBase64 } from '../ink/ink-journal';
import { InkToolbar } from '../ink/InkToolbar';
import type { NoteInkProps } from '../ink/NoteInk';
import {
  loadInkBarOpen,
  loadInkToolMemory,
  saveInkBarOpen,
  saveInkToolMemory,
} from '../ink/ink-tool-memory';
import { inkPalette } from '../ink/ink-paint';
import { EquationPopup } from './EquationPopup';
import { EquationWindow } from './EquationWindow';
import { EquationSheet } from './EquationSheet';
import { usePlatform } from '../platform-context';
import { ManualEquationOverlay } from './ManualEquationOverlay';
import { NoteSaver } from './note-saver';
import { useWorkspace } from './use-workspace';
import { TrimEditor, type CropBox } from './TrimEditor';
import { runAutoTrim, type ContentBoxes } from './auto-trim';
import { useRepos, useTheme } from '../app-context';
import { createPdfRenderBackend } from '../pdf/pdf-render-backend';
import { RenderScheduler } from '../render/render-scheduler';
import { shortcutFor, isTypingTarget, matchesShortcut } from '../shortcuts';
import { pageColorsFilter } from '../theme/page-colors-filter';
import { PageScroller } from '../viewer/page-scroller';
import { PaneSet } from '../viewer/pane-set';
import { PaneGrid } from './PaneGrid';
import { LayoutPicker } from './LayoutPicker';
import { MarkerBar } from './MarkerBar';
import { resolveDestination, type OutlineNode } from '../pdf/outline';
import { AppearanceMenu } from './AppearanceMenu';
import { BookSidebar, type SidebarTab } from './BookSidebar';
import { EquationPalette } from './EquationPalette';
import type { BookSession } from './open-book';
import { PageNumberBox, type PageNumberBoxHandle } from './PageNumberBox';
import { PositionJournal, browserJournalStore } from './position-journal';
import { MarkerJournal, mergeMarkerJournal } from './marker-journal';
import { PageNumberingContext } from './page-number-context';
import { useSplitBridge } from '../split/split-bridge';
import { FocusMode } from './focus-mode';
import { loadPageNumbering } from '../pdf/page-numbering';
import { PositionSaver } from './position-saver';
import { ZoomControls, type ZoomControlsHandle } from './ZoomControls';
import { IconButton } from '../controls/IconButton';
import { SnipPanel, type Snip } from './SnipPanel';
import { pageLines } from './snip-image';

const shortcut = (id: string) => shortcutFor(id);

/** Opening zoom from settings (§10.3 "fit width / fit page / remembered zoom per book"). */
function initialZoom(setting: PageSettings['zoom'], remembered: number | undefined): ZoomMode {
  if (setting === 'fit-page') return { kind: 'fit-page' };
  if (setting === 'remembered' && remembered && remembered > 0) {
    return { kind: 'custom', zoom: remembered };
  }
  return { kind: 'fit-width' };
}

/** How long a deleted marker offers Undo. */
const UNDO_MS = 6000;

/**
 * The open book: a header and the virtualized page list. The scroller is imperative and owned by
 * a ref; React only creates and destroys it (and passes theme changes), never per frame.
 */
/** A note as the book view keeps it: the list row plus its handwriting (T2.3.2). */
type NoteState = NoteRow & { ink: Uint8Array | null };

function noteState(r: EquationNote): NoteState {
  const ink = r.ink && r.ink.length > 0 ? r.ink : null;
  return { label: r.label, text: r.text, updatedAt: r.updatedAt, ink, handwritten: ink !== null };
}

export function BookView({
  session,
  originalColors,
  cacheBytes,
  zoomSetting,
  trim,
  manualCrop,
  pageImage,
  firstPrintedPage,
  startAt,
  onClose,
  keysActive,
}: {
  session: BookSession;
  originalColors: boolean;
  /** Render cache budget (settings `memory.renderCacheMB`, or automatic by device). */
  cacheBytes: number;
  zoomSetting: PageSettings['zoom'];
  trim: PageSettings['trimMargins'];
  manualCrop: PageSettings['manualCrop'];
  /** Page-image adjustments (brightness, contrast, gamma, sharpen) for this book. */
  pageImage: PageImageAdjust;
  /** Manual "printed page 1 is PDF page N" (1-based), 0 = automatic (T2.2.7). */
  firstPrintedPage: number;
  /** Open at this place instead of where the book was left (folder Annotations, T2.4.5). */
  startAt?: BookTarget;
  /** Back to the Library. */
  onClose: () => void;
  /** Split screen (T2.5.3): whether keyboard shortcuts are this pane's (the last one touched). */
  keysActive?: () => boolean;
}) {
  const keysActiveRef = useRef(keysActive);
  keysActiveRef.current = keysActive;
  /** `startAt`, until it's applied over the restored workspace (once). */
  const startRef = useRef(startAt);
  /** A note's equation to open once the index knows it (from `startAt`). */
  const pendingLabel = useRef<{ label: string; page: number | undefined } | null>(null);
  const settingsStore = useSettingsStore();
  const feedback = useFeedback();
  /** Failures go to the centered status layer (T2.8.1); errors stay until tapped. */
  const setError = useCallback(
    (message: string) => feedback.show(message, { tone: 'error' }),
    [feedback],
  );
  const [editingTrim, setEditingTrim] = useState(false);
  /** View to return to after the trim editor (it shows the whole page at fit-page). */
  const restoreAfterTrim = useRef<{
    mode: ZoomMode;
    pos: { page: number; pageOffset: number };
  } | null>(null);
  const theme = useTheme();
  const repos = useRepos();
  const panesRef = useRef<PaneSet | null>(null);
  // Navigation (go to, outline, palette, zoom, trim) acts on the focused pane (§13.2).
  const scrollerRef = useMemo(
    () => ({
      get current() {
        return panesRef.current?.focused() ?? null;
      },
    }),
    [],
  );
  const pagesRef = useMemo(
    () => ({
      get current() {
        return panesRef.current?.focusedContainer() ?? null;
      },
    }),
    [],
  );
  /** Pane containers by index, set by PaneGrid. */
  const paneEls = useRef<(HTMLDivElement | null)[]>([]);
  const [layout, setLayout] = useState<PaneLayout>('1');
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [split, setSplit] = useState<Split>(DEFAULT_SPLIT);
  const zoomSettingRef = useRef(zoomSetting);
  zoomSettingRef.current = zoomSetting;
  const splitRef = useRef(split);
  splitRef.current = split;
  const [focusedPane, setFocusedPane] = useState(0);
  /** Jump history per pane (§6, T1.4.2); React only hears about it to enable ↩ Return. */
  const histories = useRef(new Map<number, JumpHistory>());
  const [returnable, setReturnable] = useState(false);
  /** Markers of this book in bar order (§6, T1.4.3). */
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [deletedMarker, setDeletedMarker] = useState<Marker | null>(null);
  // Printed page numbers (T2.2.7): detected in the background, a manual setting wins.
  const [detectedNumbering, setDetectedNumbering] = useState<PageNumbering>(NO_NUMBERING);
  const numbering = useMemo<PageNumbering>(
    () =>
      firstPrintedPage > 0
        ? { labels: detectedNumbering.labels, firstPrintedPage: firstPrintedPage - 1, manual: true }
        : detectedNumbering,
    [detectedNumbering, firstPrintedPage],
  );
  // Shortcut handlers keep their first closure: they read the numbering through a ref.
  const numberingRef = useRef(numbering);
  numberingRef.current = numbering;
  useEffect(() => {
    const ac = new AbortController();
    // After the first pages: the sampling shares the PDF.js worker with their renders.
    const timer = setTimeout(() => {
      loadPageNumbering(session.doc, ac.signal).then(setDetectedNumbering, (err: unknown) => {
        if (!ac.signal.aborted && import.meta.env.DEV) console.error(err);
      });
    }, 1500);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [session]);
  // The book's ink (§5), shared by every pane; tool state lives here, not in React state.
  // BookView is keyed per book, so one controller per open book. Ink lives in IndexedDB, one
  // record per page (§5.1), with a synchronous journal for what isn't saved yet.
  const ink = useMemo(() => {
    const bookId = session.book.id;
    return new InkController(
      { pen: [], highlighter: [] },
      {
        backend: {
          load: async (page) => (await repos.pageInk.forPage(bookId, page))?.strokes ?? null,
          save: async (page, bytes) => {
            if (bytes) {
              await repos.pageInk.save(bookId, page, bytes);
              return;
            }
            const rec = await repos.pageInk.forPage(bookId, page);
            if (rec) await repos.pageInk.delete(rec.id);
          },
        },
        journal: new InkJournal(browserJournalStore(), bookId),
        onError: (err) => {
          if (import.meta.env.DEV) console.error(err);
          setError('Some ink couldn’t be saved yet; it is kept and saved again later.');
        },
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Never lose ink (CLAUDE.md): journal on hide/unload, save what's pending, save on close.
  useEffect(() => {
    const away = () => {
      ink.journalNow();
      void ink.flush();
    };
    const onVisibility = () => document.visibilityState === 'hidden' && away();
    window.addEventListener('pagehide', away);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', away);
      document.removeEventListener('visibilitychange', onVisibility);
      void ink.close();
    };
  }, [ink]);
  // The ink toolbar (T1.5.6): shown or hidden from the header; the draw key also shows it. Its
  // tool, colors and widths are remembered per viewer.
  const [inkBar, setInkBarState] = useState(() => loadInkBarOpen(browserJournalStore()));
  const setInkBar = (open: boolean) => {
    setInkBarState(open);
    saveInkBarOpen(browserJournalStore(), open);
    if (!open) ink.setDrawMode(false);
  };
  useEffect(() => {
    const store = browserJournalStore();
    const saved = loadInkToolMemory(store);
    if (saved) ink.restore(saved);
    let last = JSON.stringify(ink.memory());
    return ink.onStateChange(() => {
      if (ink.inputState().drawMode) {
        setInkBarState(true);
        saveInkBarOpen(store, true);
      }
      const m = ink.memory();
      const json = JSON.stringify(m);
      if (json === last) return; // state changes once per stroke too: write only real changes
      last = json;
      saveInkToolMemory(store, m);
    });
  }, [ink]);
  const markerJournal = useMemo(
    () => new MarkerJournal(browserJournalStore(), session.book.id),
    [session.book.id],
  );
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );
  const markersRef = useRef(markers);
  markersRef.current = markers;
  /** Markers created but not yet saved (their color and order are already taken). */
  const pendingMarkers = useRef<Pick<Marker, 'colorSlot' | 'order'>[]>([]);
  /** Pages kept pre-rendered at low res: markers and the focused pane's Return targets. */
  const bookmarked = useRef<readonly number[]>([]);
  {
    const h = histories.current.get(focusedPane) ?? EMPTY_HISTORY;
    bookmarked.current = prerenderPages(
      markers,
      [h.back.at(-1), h.forward.at(-1)].filter((x): x is Place => x !== undefined),
    );
  }
  /** bench/: a marker jump being timed (page it lands on), see onPageDrawn. */
  const markerProbe = useRef<{ page: number; usable: boolean } | null>(null);
  const paneContainers = () =>
    paneEls.current
      .slice(0, PANE_COUNT[layoutRef.current])
      .filter((el): el is HTMLDivElement => el !== null);
  const pageBox = useRef<PageNumberBoxHandle>(null);
  const zoomBox = useRef<ZoomControlsHandle>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('contents');
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** Latest index entries, for link clicks handled outside React (the scroller). */
  const entriesRef = useRef<readonly EquationEntry[]>([]);
  const referencesRef = useRef<IndexSnapshot['references']>([]);
  const schedulerRef = useRef<RenderScheduler | null>(null);
  const settings = useSettings();
  useKeepAwake(settings.ui.keepScreenOnMinutes);
  const { penPresets, highlighterPresets, drawToggleKey, pressureCurve } = settings.ink;
  // Ink colors come from the theme (palette slots, §10.1); pages repaint when they change.
  useEffect(() => ink.setLook(inkPalette(theme), pressureCurve), [ink, theme, pressureCurve]);
  useEffect(
    () => ink.setPresets({ pen: penPresets, highlighter: highlighterPresets }),
    [ink, penPresets, highlighterPresets],
  );
  const drawKey = useRef(drawToggleKey);
  drawKey.current = drawToggleKey;
  const hoverDelay = useRef(settings.equations.hoverDelayMs);
  hoverDelay.current = settings.equations.hoverDelayMs;
  /** The equation preview under the pointer (set once per hover, not per frame). */
  const [preview, setPreview] = useState<{
    entry: EquationEntry;
    anchor: { left: number; top: number; bottom: number };
  } | null>(null);
  // Workspace (T1.4.4): windows, split layout, pane places and focus, saved per book.
  const eqWindows = useWorkspace({
    bookId: session.book.id,
    repos,
    max: settings.equations.maxPinnedWindows,
    pageCount: session.pageCount,
    fallback: session.book.lastPosition ?? { page: 0, pageOffset: 0, zoom: 1 },
    panes: () => ({
      layout: layoutRef.current,
      positions: panesRef.current?.all().map((v) => v.position()) ?? [],
      focusedPane: panesRef.current?.focusedIndex() ?? 0,
      split: splitRef.current,
    }),
  });
  const touchWorkspace = useRef(eqWindows.touch);
  touchWorkspace.current = eqWindows.touch;
  const workspaceApplied = useRef(eqWindows.applied);
  workspaceApplied.current = eqWindows.applied;
  /** The saved panes state, waiting for the layout effect to apply it (once per book). */
  const pendingRestore = useRef<PanesState | null>(null);
  const restoreDone = useRef(false);
  const [restoreTick, setRestoreTick] = useState(0);
  /** Bumped when `startAt` leaves a note's equation waiting in `pendingLabel`. */
  const [startTick, setStartTick] = useState(0);
  // Tablet (§13.3, T2.2.1): opening an equation shows it in a bottom sheet; its Pin button makes
  // the floating window that a click makes on PC.
  const platform = usePlatform();
  const touchUi = platform.getDeviceClass() === 'tablet';
  /** A snipped part of a page, shown with Copy / Share / Save (T2.8.6). */
  const [snip, setSnip] = useState<Snip | null>(null);
  /** Text lines of recently selected pages (copy text, T2.8.5): a few pages, read once each. */
  const pageText = useRef(new Map<number, Promise<Line[] | null>>());
  const copyTextRef = useRef<(text: string) => void>(() => {});
  copyTextRef.current = (text) => {
    if (!text) {
      feedback.show('No text there. This page may be an image without a text layer.', {
        tone: 'error',
      });
      return;
    }
    if (!platform.copyText) {
      setError('Copying text isn’t available here.');
      return;
    }
    platform.copyText(text).then(
      () => feedback.show(`Copied: “${noteExcerpt(text, 60)}”`),
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        setError('The text couldn’t be copied. Try again.');
      },
    );
  };
  const [sheet, setSheet] = useState<EquationEntry | null>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  /** Latest equation opener, for scroller callbacks created once. */
  const pinRef = useRef<(entry: EquationEntry) => void>(() => {});
  pinRef.current = (entry) => {
    setPreview(null);
    if (touchUi) setSheet(entry);
    else eqWindows.open(entry);
  };
  function pinFloating(entry: EquationEntry) {
    setSheet(null);
    setPreview(null);
    eqWindows.open(entry);
  }
  const overlaysRef = useRef({ palette: false, trim: false, adding: false });
  /** Crop fixes and manual equations (T1.3.3), laid over every index snapshot. */
  const [overrides, setOverrides] = useState<CropOverride[]>([]);
  /** The stored override records, so a crop fix is written without reading first. */
  const overrideRecs = useRef(new Map<string, EquationOverride>());
  const overrideWrites = useRef(new Map<string, Promise<void>>());
  const [adding, setAdding] = useState(false);
  /** Equation notes by label (T1.3.4); null while loading. */
  const [notes, setNotes] = useState<ReadonlyMap<string, NoteState> | null>(null);
  const noteSaver = useRef<NoteSaver | null>(null);
  /** Handwriting in notes (T2.3.2): same autosave, base64 drafts, its own journal. */
  const inkNoteSaver = useRef<NoteSaver | null>(null);
  const noteRows = useMemo(() => (notes ? [...notes.values()] : []), [notes]);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overPopup = useRef(false);
  /** The latest prefetch function, for effects and scroller callbacks (it reads refs only). */
  const prefetchRef = useRef<(page: number) => void>(() => {});
  const [index, setIndex] = useState<{ snapshot: IndexSnapshot; complete: boolean } | null>(null);
  const entries = useMemo(
    () => applyOverrides(index?.snapshot.entries ?? [], overrides),
    [index, overrides],
  );
  // `startAt` a note (T2.4.5): its equation opens once the index knows the label; if the loaded
  // index doesn't, the note's page at least.
  useEffect(() => {
    const want = pendingLabel.current;
    if (!want) return;
    const entry = resolveLabel(entries, want.label, want.page ?? 0);
    if (entry) {
      pendingLabel.current = null;
      goToEquation(entry);
      pinRef.current(entry);
    } else if (index !== null) {
      pendingLabel.current = null;
      if (want.page !== undefined) jumpTo({ page: want.page, pageOffset: 0 });
    }
    // goToEquation / jumpTo read refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, index, startTick]);
  const indexerRef = useRef<Indexer | null>(null);
  /** Starts the indexer; set by the indexing effect, called once the first page is on screen. */
  const startIndexing = useRef<(() => void) | null>(null);
  const indexCenter = useRef(0);
  // The filter at creation time; later theme changes go through setFilter (no re-creation).
  // The filter is one shared SVG element whose url never changes; what changes is its matrix.
  // So redraws are keyed on the matrix, not on the filter string.
  // Theme recolor plus this book's page-image adjustments, as one GPU filter chain (T2.2.5).
  const matrix = useMemo(
    () => pageFilterSpec(themePageRecolor(theme, originalColors), pageImage),
    [theme, originalColors, pageImage],
  );
  const matrixKey = matrix ? matrix.key : 'none';
  const initialFilter = useRef<string | null>(null);
  initialFilter.current ??= pageColorsFilter(matrix);

  useEffect(() => {
    const bookId = session.book.id;
    const scheduler = new RenderScheduler(createPdfRenderBackend(session.doc), cacheBytes);
    schedulerRef.current = scheduler;
    scheduler.onError = (err) => {
      if (import.meta.env.DEV) console.error(err);
      setError('Some pages couldn’t be displayed.');
    };
    const journal = new PositionJournal(browserJournalStore());
    // A journal entry means the last IndexedDB save was cut off by unload: it is the newest.
    const journaled = journal.read(bookId);
    const startPosition = journaled ?? session.book.lastPosition;
    const saver = new PositionSaver(
      async (lastPosition) => {
        await repos.books.update(bookId, { lastPosition });
        journal.clear(bookId, lastPosition);
      },
      session.book.lastPosition,
      (err) => {
        if (import.meta.env.DEV) console.error(err);
      },
    );
    const panes: PaneSet = new PaneSet((container, index, from) => {
      const focused = () => panes.isFocused(index);
      return new PageScroller(container, {
        sizes: session.pageSizes(),
        scheduler,
        owner: `pane-${index}`,
        maxPagePixels: MAX_PAGE_PIXELS[touchUi ? 'tablet' : 'desktop'],
        ink,
        select: {
          lines: (page) => {
            const cache = pageText.current;
            let lines = cache.get(page);
            if (!lines) {
              lines = pageLines(session.doc, page);
              cache.set(page, lines);
              // A few pages are enough: one drag stays on one page.
              const oldest = cache.keys().next().value;
              if (cache.size > 6 && oldest !== undefined) cache.delete(oldest);
            }
            return lines;
          },
          pageSize: (page) => {
            const [width = 0, height = 0] = session.pageSizes()[page] ?? [];
            return { width, height };
          },
          copyText: (text) => copyTextRef.current(text),
          snip: (page, rect) => {
            const [width = 0, height = 0] = session.pageSizes()[page] ?? [];
            setSnip({ page, rect, pageSize: { width, height } });
          },
        },
        filter: initialFilter.current ?? 'none',
        initialPosition: from?.position ?? startPosition,
        initialZoom: from?.zoom ?? initialZoom(zoomSetting, startPosition?.zoom),
        onZoomChange: (mode, zoom) => {
          if (focused()) zoomBox.current?.setZoom(mode, zoom);
        },
        // The book's reading position is the focused pane's.
        onPosition: (pos) => {
          if (focused()) saver.update(pos);
          touchWorkspace.current();
        },
        onLinkHover: (label, fromPage, rect) => {
          if (hoverTimer.current) clearTimeout(hoverTimer.current);
          if (!rect) {
            // Leaving the link: close unless the pointer moved onto the preview.
            hoverTimer.current = setTimeout(() => {
              if (!overPopup.current) setPreview(null);
            }, 150);
            return;
          }
          const entry = resolveLabel(entriesRef.current, label, fromPage);
          if (!entry) return;
          const anchor = { left: rect.left, top: rect.top, bottom: rect.bottom };
          hoverTimer.current = setTimeout(() => {
            performance.clearMarks('eq-hover-delay-end');
            performance.mark('eq-hover-delay-end');
            setPreview({ entry, anchor });
          }, hoverDelay.current);
        },
        onLink: (label, fromPage) => {
          // §13.2: a click pins the equation as a floating window ("Go to" in it jumps).
          const entry = resolveLabel(entriesRef.current, label, fromPage);
          if (entry) pinRef.current(entry);
        },
        onPageChange: (page) => {
          if (focused()) {
            pageBox.current?.setPage(page);
            prefetchRef.current(page);
          }
          // A jump (not reading on): index around the new place next.
          if (Math.abs(page - indexCenter.current) > 10) {
            indexCenter.current = page;
            indexerRef.current?.jumpTo(page);
          }
        },
        bookmarkedPages: () => bookmarked.current,
        onPageDrawn: (page, sharp) => {
          const probe = markerProbe.current;
          if (!probe || !focused() || page !== probe.page) return;
          // bench/: §10.2 "jump to marker: ≤ 100 ms usable, ≤ 300 ms sharp".
          if (!probe.usable) {
            probe.usable = true;
            performance.mark('marker-usable');
          }
          if (sharp) {
            performance.mark('marker-sharp');
            markerProbe.current = null;
          }
        },
        onFirstPaint: () => {
          if (performance.getEntriesByName('first-page-rendered', 'mark').length === 0) {
            performance.mark('first-page-rendered');
          }
          startIndexing.current?.();
        },
      });
    });
    panesRef.current = panes;
    panes.sync(paneContainers());
    // Keyboard scrolling (arrows, PgUp/PgDn, Space, Home/End) is native on the focused list.
    panes.focusedContainer()?.focus({ preventScroll: true });

    if (journaled) saver.update(journaled); // persist what the journal recovered

    // Never lose the place: when the tab is hidden or the page goes away, journal it
    // synchronously (survives unload), then save to IndexedDB.
    const flushNow = () => {
      const pos = panes.focused()?.position();
      if (!pos) return;
      journal.write(bookId, pos);
      saver.update(pos);
      void saver.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);

    const unsubscribe = session.onPageSizes((sizes) => panes.setSizes(sizes));
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribe();
      flushNow();
      panes.destroy();
      scheduler.destroy();
      schedulerRef.current = null;
      panesRef.current = null;
    };
    // The cache budget is fixed for a session; a change applies on the next open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, repos, ink]);

  // Split view (T1.4.1): open or close pane views to match the layout.
  useEffect(() => {
    const panes = panesRef.current;
    if (!panes) return;
    panes.sync(paneContainers());
    setFocusedPane(panes.focusedIndex());
    // Closed panes take their history with them; a new pane starts with none.
    for (const i of [...histories.current.keys()]) {
      if (i >= panes.all().length) histories.current.delete(i);
    }
    setReturnable(canReturn(histories.current.get(panes.focusedIndex()) ?? EMPTY_HISTORY));
    // The saved workspace (T1.4.4): each pane's place and zoom, then the focus.
    const r = pendingRestore.current;
    if (r) {
      pendingRestore.current = null;
      panes.all().forEach((v, i) => {
        const place = r.positions[i];
        if (!place) return;
        // The zoom follows the book's opening-zoom setting (fit width stays fit width).
        if (zoomSettingRef.current === 'remembered') applyZoom(v, place.zoom);
        v.scrollToPosition(place);
      });
      panes.focus(r.focusedPane);
      setFocusedPane(panes.focusedIndex());
      setReturnable(canReturn(histories.current.get(panes.focusedIndex()) ?? EMPTY_HISTORY));
      workspaceApplied.current();
      applyStart();
    }
    // The focused pane may have closed: show the page and zoom of the one that has focus now.
    const view = panes.focused();
    if (view) {
      pageBox.current?.setPage(view.position().page);
      zoomBox.current?.setZoom(view.zoomMode(), view.zoom());
    }
    // applyStart reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, session, restoreTick]);

  // Apply the saved workspace once it's loaded (once per book).
  useEffect(() => {
    const r = eqWindows.restored;
    if (!r) {
      restoreDone.current = false;
      return;
    }
    if (restoreDone.current) return;
    restoreDone.current = true;
    pendingRestore.current = r;
    setSplit(r.split);
    setLayout(r.layout);
    setRestoreTick((t) => t + 1);
  }, [eqWindows.restored]);

  // Layout, dividers and focus are part of the saved workspace.
  useEffect(() => {
    touchWorkspace.current();
  }, [layout, split, focusedPane]);

  useEffect(() => {
    // Update the shared SVG matrix first, then redraw the visible pages through it.
    panesRef.current?.setFilter(pageColorsFilter(matrix));
    // bench/: visible pages are recolored now (§10.2 "Switch theme ≤ 200 ms").
    if (performance.getEntriesByName('theme-switch-start', 'mark').length > 0) {
      performance.clearMarks('theme-applied');
      performance.mark('theme-applied');
    }
    // `matrix` is fully described by `matrixKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matrixKey]);

  // Trim margins (T1.1.7): measure ink boxes in the background, crop as they firm up.
  const boxesRef = useRef<ContentBoxes>(session.book.contentBoxes ?? {});
  useEffect(() => {
    const scroller = scrollerRef.current;
    const panes = panesRef.current;
    if (!scroller || !panes) return;
    // While the trim editor is open the page is shown whole, so its edges can be seen.
    const restore = () => {
      const r = restoreAfterTrim.current;
      if (!r || editingTrim) return;
      restoreAfterTrim.current = null;
      scroller.setZoomMode(r.mode);
      scroller.scrollToPosition(r.pos);
    };
    if (editingTrim || trim === 'off') {
      panes.setCrop(() => NO_CROP);
      restore();
      return;
    }
    if (trim === 'manual') {
      const crop = [...manualCrop] as const;
      panes.setCrop(() => crop);
      restore();
      return;
    }
    restore();
    const ac = new AbortController();
    const measurer = new TrimMeasurer();
    const bookId = session.book.id;
    void runAutoTrim({
      backend: createPdfRenderBackend(session.doc),
      measurer,
      pageCount: session.pageCount,
      startPage: scroller.position().page,
      initial: boxesRef.current,
      save: async (boxes) => {
        boxesRef.current = boxes;
        await repos.books.update(bookId, { contentBoxes: boxes });
      },
      onCrops: (crops) => panes.setCrop((page) => cropForPage(crops, page)),
      signal: ac.signal,
    }).catch((err: unknown) => {
      if (!ac.signal.aborted && import.meta.env.DEV) console.error(err);
    });
    return () => {
      ac.abort();
      measurer.destroy();
    };
    // manualCrop is compared by value (a new array each render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, repos, trim, manualCrop.join(','), editingTrim]);

  // Equation index (§3.5): starts after the first page is on screen (never slows opening).
  useEffect(() => {
    let indexer: Indexer | null = null;
    startIndexing.current = () => {
      if (indexer) return;
      const page = scrollerRef.current?.position().page ?? 0;
      indexCenter.current = page;
      indexer = new Indexer({
        doc: session.doc,
        bookId: session.book.id,
        repos,
        startPage: page,
        onSnapshot: (snapshot, complete) => setIndex({ snapshot, complete }),
        onError: (err) => {
          if (import.meta.env.DEV) console.error(err);
        },
      });
      indexerRef.current = indexer;
      void indexer.run();
    };
    // The first paint may already have happened (e.g. a cached page).
    if (performance.getEntriesByName('first-page-rendered', 'mark').length > 0) {
      startIndexing.current();
    }
    return () => {
      startIndexing.current = null;
      indexer?.destroy();
      indexerRef.current = null;
    };
  }, [session, repos, scrollerRef]);

  // Reference hotspots (§3.3): only labels the index knows become links.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const snapshot = index?.snapshot;
    entriesRef.current = entries;
    if (!scroller) return;
    if (!snapshot && entries.length === 0) return;
    const references = snapshot?.references ?? [];
    referencesRef.current = references;
    prefetchRef.current(scroller.position().page);
    const known = new Set(entries.map((e) => e.label));
    const byPage = new Map<number, { label: string; rect: [number, number, number, number] }[]>();
    for (const r of references) {
      for (const span of r.spans) {
        if (!known.has(span.label)) continue;
        const list = byPage.get(r.page) ?? [];
        list.push({ label: span.label, rect: span.rect });
        byPage.set(r.page, list);
      }
    }
    panesRef.current?.setLinks((page) => byPage.get(page) ?? []);
  }, [index, entries, scrollerRef]);

  // Equation notes (T1.3.4): loaded once, autosaved per keystroke pause, flushed on hide/close.
  useEffect(() => {
    const bookId = session.book.id;
    let cancelled = false;
    const remember = (rec: EquationNote) =>
      setNotes((m) => new Map(m ?? []).set(rec.label, noteState(rec)));
    const onError = (err: unknown) => {
      if (import.meta.env.DEV) console.error(err);
      setError('A note couldn’t be saved yet; it’s kept and will be retried.');
    };
    const saver = new NoteSaver(
      async (label, text) => {
        const rec = await repos.equationNotes.saveText(bookId, label, text);
        if (!cancelled) remember(rec);
      },
      browserJournalStore(),
      bookId,
      onError,
    );
    noteSaver.current = saver;
    const inkSaver = new NoteSaver(
      async (label, b64) => {
        const rec = await repos.equationNotes.saveInk(bookId, label, b64 ? fromBase64(b64) : null);
        if (!cancelled) remember(rec);
      },
      browserJournalStore(),
      bookId,
      onError,
      'noteInk',
    );
    inkNoteSaver.current = inkSaver;
    repos.equationNotes.forBook(bookId).then(
      (rows) => {
        if (cancelled) return;
        const map = new Map<string, NoteState>();
        for (const r of rows) map.set(r.label, noteState(r));
        // Drafts an unload cut off are newer than what IndexedDB has.
        const empty = (label: string): NoteState => ({ label, text: '', updatedAt: 0, ink: null });
        for (const [label, text] of Object.entries(saver.recover())) {
          map.set(label, { ...(map.get(label) ?? empty(label)), text, updatedAt: Date.now() });
        }
        for (const [label, b64] of Object.entries(inkSaver.recover())) {
          const ink = b64 ? fromBase64(b64) : null;
          map.set(label, {
            ...(map.get(label) ?? empty(label)),
            ink,
            handwritten: ink !== null,
            updatedAt: Date.now(),
          });
        }
        setNotes(map);
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (!cancelled) setNotes(new Map());
      },
    );
    const flush = () => {
      void saver.flush();
      void inkSaver.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
      noteSaver.current = null;
      inkNoteSaver.current = null;
      setNotes(null);
    };
  }, [session, repos, setError]);

  // Markers of this book (T1.4.3).
  useEffect(() => {
    let cancelled = false;
    repos.markers.forBook(session.book.id).then(
      (rows) => {
        const { markers: merged, replay } = mergeMarkerJournal(rows, markerJournal.entries());
        if (!cancelled) setMarkers(sortMarkers(merged));
        const byId = new Map(rows.map((r) => [r.id, r]));
        for (const { marker, at } of replay) {
          const base = byId.get(marker.id);
          const write =
            marker.deleted && base
              ? repos.markers.deleteKnown(base)
              : repos.markers.putKnown({ ...marker, deleted: false }, {});
          write.then(
            () => markerJournal.landed(marker.id, at),
            (err: unknown) => {
              if (import.meta.env.DEV) console.error(err);
            },
          );
        }
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
      },
    );
    return () => {
      cancelled = true;
      setMarkers([]);
    };
  }, [session, repos, markerJournal]);

  // Crop overrides of this book (T1.3.3).
  useEffect(() => {
    let cancelled = false;
    repos.equationOverrides.forBook(session.book.id).then(
      (rows) => {
        if (cancelled) return;
        overrideRecs.current = new Map(rows.map((r) => [`${r.label}@${r.page}`, r]));
        setOverrides(rows.map(({ label, page, bbox }) => ({ label, page, bbox })));
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [session, repos]);

  // Library thumbnail, once per book, after the reader has settled in (never competes with open).
  useEffect(() => {
    if (session.book.thumbnail) return;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      makeThumbnail(createPdfRenderBackend(session.doc), ac.signal)
        .then((thumbnail) => repos.books.update(session.book.id, { thumbnail }))
        .catch((err: unknown) => {
          if (!ac.signal.aborted && import.meta.env.DEV) console.error(err);
        });
    }, 2000);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [session, repos]);

  // Book shortcuts (listed in shortcuts.ts until the registry, T1.7.4).
  useEffect(() => {
    const actions: [string, () => void][] = [
      ['go-to-page', () => pageBox.current?.focus()],
      ['equation-palette', () => setPaletteOpen(true)],
      ['zoom-in', () => zoomStep(1)],
      ['zoom-out', () => zoomStep(-1)],
      ['zoom-fit-width', () => scrollerRef.current?.setZoomMode({ kind: 'fit-width' })],
      ['return', () => navigate(returnToggle)],
      ['history-back', () => navigate(historyBack)],
      ['history-forward', () => navigate(historyForward)],
      ['marker-add', () => addMarker()],
      ['ink-undo', () => ink.undo()],
      ['ink-redo', () => ink.redo()],
    ];
    const onKey = (e: KeyboardEvent) => {
      // Split screen (T2.5.3): keys go to the pane last touched.
      if (keysActiveRef.current && !keysActiveRef.current()) return;
      // Alt+1…9: the first nine markers in the bar.
      const jumpKey = shortcut('marker-jump');
      if (jumpKey && matchesShortcut(e, jumpKey) && !isTypingTarget(e.target)) {
        const m = markerForShortcut(markersRef.current, Number(e.key));
        if (m) {
          e.preventDefault();
          goToMarker(m);
        }
        return;
      }
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        sheetRef.current &&
        !overlaysRef.current.palette &&
        !overlaysRef.current.trim &&
        !overlaysRef.current.adding
      ) {
        e.preventDefault();
        setSheet(null);
        return;
      }
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !overlaysRef.current.palette &&
        !overlaysRef.current.trim &&
        !overlaysRef.current.adding &&
        eqWindows.count() > 0
      ) {
        e.preventDefault();
        eqWindows.closeTopmost();
        return;
      }
      if (isTypingTarget(e.target)) return;
      // The mouse draw toggle (§5.3): its key is a setting (`ink.drawToggleKey`).
      if (
        e.key.toLowerCase() === drawKey.current.toLowerCase() &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        ink.toggleDrawMode();
        return;
      }
      if (e.key === 'Escape' && !e.defaultPrevented && ink.inputState().drawMode) {
        e.preventDefault();
        ink.setDrawMode(false);
        return;
      }
      for (const [id, run] of actions) {
        const s = shortcut(id);
        if (s && matchesShortcut(e, s)) {
          e.preventDefault(); // Ctrl+= etc. would otherwise zoom the whole browser UI
          run();
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eqWindows' methods only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  overlaysRef.current = { palette: paletteOpen, trim: editingTrim, adding };

  /**
   * Renders the crops of equations referenced around the reader in advance (priority 4, §10.2
   * "pre-crop equations referenced on visible pages"), so previews are usually instant.
   */
  function prefetchCrops(page: number) {
    const scheduler = schedulerRef.current;
    if (!scheduler) return;
    const sizes = session.pageSizes();
    const wanted = new Map<string, Parameters<RenderScheduler['setExtra']>[1][number]>();
    for (const r of referencesRef.current) {
      if (Math.abs(r.page - page) > 1) continue;
      for (const span of r.spans) {
        const entry = resolveLabel(entriesRef.current, span.label, r.page);
        const size = entry && sizes[entry.page];
        if (!entry || !size) continue;
        const c = cropRequest(entry, size[0], size[1], window.devicePixelRatio);
        wanted.set(`${entry.page}:${entry.label}`, {
          page: c.page,
          width: c.width,
          clip: c.clip,
          priority: PRIORITY.crop,
        });
      }
    }
    scheduler.setExtra('prefetch', [...wanted.values()]);
  }

  prefetchRef.current = prefetchCrops;

  /**
   * Goes to `startAt` as a jump (↩ Return goes back to where the book was left). A note's
   * equation waits for the index: see the effect on `entries`.
   */
  function applyStart() {
    const start = startRef.current;
    startRef.current = undefined;
    if (!start) return;
    if (start.label) {
      pendingLabel.current = { label: start.label, page: start.page };
      setStartTick((t) => t + 1);
    } else if (start.page !== undefined) {
      jumpTo({ page: start.page, pageOffset: start.pageOffset ?? 0 }, start.zoom);
    }
  }

  // Two-page spreads (T1.7.2b): every pane, now and opened later.
  const spread = settings.page.spread;
  useEffect(() => panesRef.current?.setSpread(spread), [spread]);
  // One page at a time, or sideways page-turn (T1.7.2c).
  const paging = settings.page.layout;
  const pagingSeen = useRef(paging);
  useEffect(() => {
    const panes = panesRef.current;
    if (!panes) return;
    panes.setPaging(paging);
    // Switching to a paged mode shows whole pages (zoom in again at will); opening a book keeps
    // its zoom.
    if (paging !== 'continuous' && pagingSeen.current !== paging)
      for (const v of panes.all()) v.setZoomMode({ kind: 'fit-page' });
    pagingSeen.current = paging;
  }, [paging]);

  // Tablet tap gestures (T2.2.11, `input.gestures`): two or three fingers tapping the pages.
  const gestureRef = useRef<(fingers: number) => void>(() => {});
  gestureRef.current = (fingers) => {
    const g = settings.input.gestures;
    const action = fingers === 2 ? g.twoFingerTap : fingers === 3 ? g.threeFingerTap : 'none';
    if (action === 'undo') ink.undo();
    else if (action === 'redo') ink.redo();
    else if (action === 'return') navigate(returnToggle);
    else if (action === 'toggle-focus-mode')
      settingsStore.update('global', { ui: { focusMode: !settings.ui.focusMode } });
  };
  useEffect(() => {
    const root = viewRef.current;
    if (!root) return;
    const taps = new TapRecognizer();
    const onPages = (e: PointerEvent) =>
      e.pointerType === 'touch' &&
      e.target instanceof Element &&
      !!e.target.closest('.page-scroller');
    const point = (e: PointerEvent) => ({
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      t: e.timeStamp,
    });
    const down = (e: PointerEvent) => onPages(e) && taps.pointerDown(point(e));
    const move = (e: PointerEvent) => e.pointerType === 'touch' && taps.pointerMove(point(e));
    const up = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const n = taps.pointerUp(point(e));
      if (n >= 2) gestureRef.current(n);
    };
    const cancel = (e: PointerEvent) => e.pointerType === 'touch' && taps.cancel(e.pointerId);
    // Capture and passive: watched on the way down, never blocking scrolling or pinch (§4).
    const opts = { capture: true, passive: true } as const;
    root.addEventListener('pointerdown', down, opts);
    root.addEventListener('pointermove', move, opts);
    root.addEventListener('pointerup', up, opts);
    root.addEventListener('pointercancel', cancel, opts);
    return () => {
      root.removeEventListener('pointerdown', down, opts);
      root.removeEventListener('pointermove', move, opts);
      root.removeEventListener('pointerup', up, opts);
      root.removeEventListener('pointercancel', cancel, opts);
    };
  }, []);

  // Focus mode (T1.7.3): the bars slide away when idle; imperative (no render per mouse move).
  const viewRef = useRef<HTMLElement>(null);
  const chromeRef = useRef<HTMLDivElement>(null);
  const { focusMode, focusModeDelayMs, breakReminder } = settings.ui;
  useEffect(() => {
    const root = viewRef.current;
    const chrome = chromeRef.current;
    if (!focusMode || !root || !chrome) return;
    const fm = new FocusMode(root, chrome, focusModeDelayMs);
    return () => fm.destroy();
  }, [focusMode, focusModeDelayMs]);

  // The 20-20-20 nudge (§10.1, T1.7.3), off by default: counts only time with the book visible.
  useEffect(() => {
    if (!breakReminder) return;
    const timer = new BreakTimer();
    const tick = () => {
      if (timer.tick(Date.now(), document.visibilityState === 'visible')) {
        feedback.show(
          'Time for a short break: look at something about 6 m (20 ft) away for 20 seconds.',
          {
            key: 'break-reminder',
          },
        );
      }
    };
    tick();
    const id = setInterval(tick, 15_000);
    return () => clearInterval(id);
  }, [breakReminder, feedback]);

  // A folder split (T2.5.4): the notebook pane draws equation embeds from this book's render
  // cache (one budget, §9.4) and jumps here when one is tapped. Declared after the scheduler's
  // effect, so it runs once the scheduler exists.
  const bridge = useSplitBridge();
  const goToEquationRef = useRef(goToEquation);
  goToEquationRef.current = goToEquation;
  useEffect(() => {
    const scheduler = schedulerRef.current;
    if (!bridge || !scheduler) return;
    bridge.setBook({
      bookId: session.book.id,
      scheduler,
      filter: pageColorsFilter(matrix),
      filterKey: matrixKey,
      pageSize: (page) => session.pageSizes()[page],
      pageText: (page) => pageNumberText(page, numberingRef.current),
      goToEquation: (entry) => goToEquationRef.current(entry),
    });
    return () => bridge.setBook(null);
    // matrix changes exactly when matrixKey does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge, session, cacheBytes, matrixKey]);

  /** Jumps to an equation (a little above it). */
  function goToEquation(entry: EquationEntry) {
    const height = session.pageSizes()[entry.page]?.[1] ?? 0;
    jumpTo(entryPosition(entry, height));
    pagesRef.current?.focus({ preventScroll: true });
  }

  /** The focused pane's history, updated (and ↩ Return's state with it). */
  function setHistory(h: JumpHistory) {
    const i = panesRef.current?.focusedIndex() ?? 0;
    histories.current.set(i, h);
    setReturnable(canReturn(h));
  }

  /**
   * A jump in the focused pane (§6: equation Go to, contents, typed page, marker): goes there and
   * remembers where it came from. Scrolling never goes through here.
   */
  function jumpTo(to: Pick<Place, 'page' | 'pageOffset'>, zoom?: number) {
    const view = scrollerRef.current;
    if (!view) return;
    const from = view.position();
    if (zoom !== undefined) applyZoom(view, zoom);
    view.scrollToPosition(to);
    const i = panesRef.current?.focusedIndex() ?? 0;
    setHistory(jump(histories.current.get(i) ?? EMPTY_HISTORY, from, view.position()));
  }

  /** ↩ Return, Alt+← or Alt+→ in the focused pane. */
  function navigate(step: (h: JumpHistory, current: Place) => Move) {
    const view = scrollerRef.current;
    if (!view) return;
    const i = panesRef.current?.focusedIndex() ?? 0;
    const { history, target } = step(histories.current.get(i) ?? EMPTY_HISTORY, view.position());
    if (!target) return;
    // The place's zoom comes back too (a marker saves it); fit modes stay when it's unchanged.
    applyZoom(view, target.zoom);
    view.scrollToPosition(target);
    setHistory(history);
  }

  /** A saved place's zoom, re-applied only if it differs (fit modes survive ordinary jumps). */
  function applyZoom(view: PageScroller, zoom: number) {
    if (zoom > 0 && Math.abs(zoom - view.zoom()) > view.zoom() * 0.01) {
      view.setZoomMode({ kind: 'custom', zoom });
    }
  }

  /** Alt+M: a marker at the focused pane's place (auto name and color, end of the bar). */
  function addMarker() {
    const view = scrollerRef.current;
    if (!view) return;
    const pos = view.position();
    // Markers still being saved count too: Alt+M pressed twice quickly gets two colors.
    const list = [...markersRef.current, ...pendingMarkers.current];
    const draft = {
      bookId: session.book.id,
      name: pageNumberText(pos.page, numberingRef.current),
      colorSlot: nextColorSlot(list),
      order: nextOrder(list),
      page: pos.page,
      pageOffset: pos.pageOffset,
      zoom: pos.zoom,
    };
    pendingMarkers.current.push(draft);
    const settle = () => {
      pendingMarkers.current = pendingMarkers.current.filter((d) => d !== draft);
    };
    repos.markers.create(draft).then(
      (m) => {
        settle();
        setMarkers((ms) => sortMarkers([...ms, m]));
      },
      (err: unknown) => {
        settle();
        if (import.meta.env.DEV) console.error(err);
        setError('The marker couldn’t be saved.');
      },
    );
  }

  function goToMarker(m: Marker) {
    performance.clearMarks('marker-jump-start');
    performance.clearMarks('marker-usable');
    performance.clearMarks('marker-sharp');
    performance.mark('marker-jump-start');
    markerProbe.current = { page: m.page, usable: false };
    jumpTo({ page: m.page, pageOffset: m.pageOffset }, m.zoom);
    pagesRef.current?.focus({ preventScroll: true });
  }

  /**
   * Writes a marker edit through the journal: recorded synchronously first, cleared once
   * IndexedDB has it (see marker-journal.ts for the lost-delete case this covers).
   */
  function saveMarker(next: Marker, write: () => Promise<unknown>, failure: string) {
    const at = markerJournal.record(next);
    write().then(
      () => markerJournal.landed(next.id, at),
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        setError(failure);
      },
    );
  }

  function changeMarker(
    m: Marker,
    changes: Partial<Pick<Marker, 'name' | 'colorSlot' | 'dotSlot'>>,
  ) {
    setMarkers((ms) => ms.map((x) => (x.id === m.id ? { ...x, ...changes } : x)));
    saveMarker(
      { ...m, ...changes },
      () => repos.markers.putKnown(m, changes),
      'The marker couldn’t be saved.',
    );
  }

  function moveMarker(from: number, to: number) {
    const ids = reorderMarkers(
      markersRef.current.map((m) => m.id),
      from,
      to,
    );
    const byId = new Map(markersRef.current.map((m) => [m.id, m]));
    const inOrder = ids.flatMap((id) => {
      const m = byId.get(id);
      return m ? [m] : [];
    });
    setMarkers(inOrder.map((m, order) => ({ ...m, order })));
    const ats = inOrder.flatMap((m, order) =>
      m.order !== order ? [{ id: m.id, at: markerJournal.record({ ...m, order }) }] : [],
    );
    repos.markers.saveOrder(inOrder).then(
      () => {
        for (const { id, at } of ats) markerJournal.landed(id, at);
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        setError('The marker order couldn’t be saved.');
      },
    );
  }

  function deleteMarker(m: Marker) {
    setMarkers((ms) => ms.filter((x) => x.id !== m.id));
    saveMarker(
      { ...m, deleted: true },
      () => repos.markers.deleteKnown(m),
      'The marker couldn’t be deleted.',
    );
    // A deleted marker can come back for a few seconds (a mistap on a tablet is easy).
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setDeletedMarker(m);
    undoTimer.current = setTimeout(() => setDeletedMarker(null), UNDO_MS);
  }

  function restoreMarker(m: Marker) {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setDeletedMarker(null);
    setMarkers((ms) => sortMarkers([...ms.filter((x) => x.id !== m.id), m]));
    // The held record is the live one (deleted: false): rewriting it undoes the tombstone.
    saveMarker(m, () => repos.markers.putKnown(m, {}), 'The marker couldn’t be restored.');
  }

  /** The index entry a window shows (its exact definition, else the label's best match). */
  function windowEntry(w: EquationWindowState): EquationEntry | null {
    return (
      entries.find((e) => e.label === w.label && e.page === w.page) ??
      resolveLabel(entries, w.label, w.page ?? 0) ??
      null
    );
  }

  /** Saves a crop fix or a manual equation; shown at once, stored in the background. */
  function saveCrop(label: string, page: number, bbox: Rect) {
    setOverrides((list) => [
      ...list.filter((o) => !(o.label === label && o.page === page)),
      { label, page, bbox },
    ]);
    // One request per save (no read first), so a fix survives an immediate reload; saves of
    // the same equation run in order, so a quick second save never creates a duplicate row.
    writeOverride(label, page, (rec) =>
      rec
        ? repos.equationOverrides.putKnown(rec, { bbox: [...bbox] })
        : repos.equationOverrides.create({ bookId: session.book.id, label, page, bbox: [...bbox] }),
    );
  }

  function resetCrop(label: string, page: number) {
    setOverrides((list) => list.filter((o) => !(o.label === label && o.page === page)));
    writeOverride(label, page, async (rec) => {
      if (rec) await repos.equationOverrides.deleteKnown(rec);
      return null;
    });
  }

  function writeOverride(
    label: string,
    page: number,
    write: (rec: EquationOverride | undefined) => Promise<EquationOverride | null>,
  ) {
    const key = `${label}@${page}`;
    const run = () =>
      write(overrideRecs.current.get(key)).then((rec) => {
        if (rec) overrideRecs.current.set(key, rec);
        else overrideRecs.current.delete(key);
      });
    const prev = overrideWrites.current.get(key);
    const next = (prev ? prev.then(run) : run()).catch((err: unknown) => {
      if (import.meta.env.DEV) console.error(err);
      setError('The crop couldn’t be saved.');
    });
    overrideWrites.current.set(key, next);
  }

  /** Makes pane `index` the one navigation acts on, and shows its page and zoom. */
  function focusPane(index: number) {
    const panes = panesRef.current;
    if (!panes?.focus(index)) return;
    setFocusedPane(index);
    setReturnable(canReturn(histories.current.get(index) ?? EMPTY_HISTORY));
    const view = panes.focused();
    if (!view) return;
    pageBox.current?.setPage(view.position().page);
    zoomBox.current?.setZoom(view.zoomMode(), view.zoom());
    prefetchRef.current(view.position().page);
  }

  function goToOutline(node: OutlineNode) {
    resolveDestination(session.doc, node.dest).then(
      (pos) => {
        if (pos) jumpTo(pos);
        else setError('That entry doesn’t point to a page.');
        pagesRef.current?.focus({ preventScroll: true });
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        setError('That entry doesn’t point to a page.');
      },
    );
  }

  /**
   * Shows the page under the middle of the view whole (uncropped, fit-page), so all four crop
   * edges are on screen, before the editor mounts and measures it.
   */
  function openTrimEditor() {
    const s = scrollerRef.current;
    if (!s) return;
    const page = s.centerPage();
    restoreAfterTrim.current = { mode: s.zoomMode(), pos: s.position() };
    s.setCrop(() => NO_CROP);
    s.setZoomMode({ kind: 'fit-page' });
    s.scrollToPosition({ page, pageOffset: 0 });
    setEditingTrim(true);
  }

  /** The handwriting props of an equation's note (T2.3.2), once notes are loaded. */
  function handwriting(label: string): Omit<NoteInkProps, 'label'> | null {
    const saver = inkNoteSaver.current;
    if (!notes || !saver) return null;
    const draft = saver.draft(label); // '' = all erased, not yet saved
    return {
      ink,
      initial:
        draft !== undefined ? (draft ? fromBase64(draft) : null) : (notes.get(label)?.ink ?? null),
      onChange: (bytes) => inkNoteSaver.current?.update(label, bytes ? toBase64(bytes) : ''),
      onFlush: () => void inkNoteSaver.current?.flush(label),
    };
  }

  function zoomStep(dir: 1 | -1) {
    const s = scrollerRef.current;
    if (s) s.setZoomMode({ kind: 'custom', zoom: stepZoom(s.zoom(), dir) });
  }

  return (
    <PageNumberingContext.Provider value={numbering}>
      <main
        ref={viewRef}
        className="book-view"
        aria-label={session.book.title}
        data-focus-mode={settings.ui.focusMode ? '' : undefined}
      >
        <div ref={chromeRef} className="book-view__chrome">
          <header className="book-view__bar">
            <div className="toolbar-group">
              <IconButton className="tool-button" icon="library" label="Library" onClick={onClose}>
                <span className="tool-button__label">Library</span>
              </IconButton>
              <IconButton
                className="tool-button"
                icon="contents"
                label="Contents"
                aria-pressed={sidebarOpen}
                aria-controls="book-sidebar"
                onClick={() => setSidebarOpen(!sidebarOpen)}
              >
                <span className="tool-button__label">Contents</span>
              </IconButton>
            </div>
            <h1 title={session.book.title}>{session.book.title}</h1>
            <PageNumberBox
              ref={pageBox}
              pageCount={session.pageCount}
              onGoTo={(page) => jumpTo({ page, pageOffset: 0 })}
              onDone={() => pagesRef.current?.focus({ preventScroll: true })}
            />
            <span className="toolbar-sep" aria-hidden="true" />
            <div className="toolbar-group">
              <IconButton
                className="tool-button"
                icon="pen"
                label="Ink"
                hint="Ink tools"
                aria-pressed={inkBar}
                onClick={() => setInkBar(!inkBar)}
              >
                <span className="tool-button__label">Ink</span>
              </IconButton>
              <AppearanceMenu onAdjustTrim={openTrimEditor} />
              <LayoutPicker layout={layout} onLayout={setLayout} />
              <ZoomControls
                ref={zoomBox}
                onMode={(mode) => scrollerRef.current?.setZoomMode(mode)}
                onStep={zoomStep}
              />
            </div>
            {index && (
              <span
                className="book-view__index"
                data-indexing={index.complete ? undefined : ''}
                aria-live="polite"
                title={index.complete ? 'Equations found in this book' : 'Finding equations…'}
              >
                {entries.length} equations{index.complete ? '' : '…'}
              </span>
            )}
          </header>
          <MarkerBar
            markers={markers}
            returnable={returnable}
            onJump={goToMarker}
            onAdd={addMarker}
            onChange={changeMarker}
            onDelete={deleteMarker}
            undo={
              deletedMarker
                ? { name: deletedMarker.name, restore: () => restoreMarker(deletedMarker) }
                : null
            }
            onReturn={() => {
              navigate(returnToggle);
              pagesRef.current?.focus({ preventScroll: true });
            }}
          />
        </div>
        <div className="book-view__body" data-ink-side={settings.ink.toolbarSide}>
          {sidebarOpen && (
            <div id="book-sidebar" className="book-view__sidebar">
              <BookSidebar
                doc={session.doc}
                tab={sidebarTab}
                onTab={setSidebarTab}
                onSelectOutline={goToOutline}
                equations={entries}
                onAddEquation={() => setAdding(true)}
                notes={noteRows}
                notePage={(label) =>
                  resolveLabel(entries, label, scrollerRef.current?.position().page ?? 0)?.page
                }
                onSelectNote={(label) => {
                  const entry = resolveLabel(
                    entries,
                    label,
                    scrollerRef.current?.position().page ?? 0,
                  );
                  if (entry) pinRef.current(entry);
                }}
                equationsComplete={index?.complete ?? false}
                onSelectEquation={goToEquation}
                markers={markers}
                onJumpMarker={goToMarker}
                onRenameMarker={(m, name) => changeMarker(m, { name })}
                onRecolorMarker={(m, colorSlot) => changeMarker(m, { colorSlot })}
                onRedotMarker={(m, dotSlot) => changeMarker(m, { dotSlot })}
                onMoveMarker={moveMarker}
                onDeleteMarker={deleteMarker}
              />
            </div>
          )}
          <PaneGrid
            layout={layout}
            split={split}
            focused={focusedPane}
            paneRef={(i, el) => {
              paneEls.current[i] = el;
            }}
            onFocusPane={focusPane}
            onSplit={setSplit}
          />
          {inkBar && <InkToolbar ink={ink} palette={inkPalette(theme)} drawKey={drawToggleKey} />}
        </div>
        {preview && schedulerRef.current && (
          <EquationPopup
            entry={preview.entry}
            pageSize={session.pageSizes()[preview.entry.page] ?? [612, 792]}
            scheduler={schedulerRef.current}
            filter={pageColorsFilter(matrix)}
            filterKey={matrixKey}
            anchor={preview.anchor}
            onPointerEnter={() => {
              overPopup.current = true;
            }}
            onPointerLeave={() => {
              overPopup.current = false;
              setPreview(null);
            }}
            onPin={() => pinRef.current(preview.entry)}
          />
        )}
        {schedulerRef.current && eqWindows.windows.length > 0 && (
          <div className="eq-windows">
            {eqWindows.windows.map((w) => {
              const id = windowId(w);
              const entry = windowEntry(w);
              const scheduler = schedulerRef.current;
              if (!scheduler) return null;
              return (
                <EquationWindow
                  key={id}
                  win={w}
                  entry={entry}
                  pageSize={session.pageSizes()[entry?.page ?? 0] ?? [612, 792]}
                  scheduler={scheduler}
                  filter={pageColorsFilter(matrix)}
                  filterKey={matrixKey}
                  onRaise={() => eqWindows.raise(id)}
                  onMove={(x, y) => eqWindows.move(id, x, y)}
                  onResize={(width, height) => eqWindows.resize(id, width, height)}
                  onClose={() => eqWindows.close(id)}
                  onGoTo={() => entry && goToEquation(entry)}
                  overridden={
                    !!entry &&
                    overrides.some((o) => o.label === entry.label && o.page === entry.page)
                  }
                  onSaveCrop={(bbox) => entry && saveCrop(entry.label, entry.page, bbox)}
                  onResetCrop={() => entry && resetCrop(entry.label, entry.page)}
                  note={
                    notes && noteSaver.current
                      ? {
                          initial:
                            noteSaver.current.draft(w.label) ?? notes.get(w.label)?.text ?? '',
                          onChange: (text) => noteSaver.current?.update(w.label, text),
                          onFlush: () => void noteSaver.current?.flush(w.label),
                        }
                      : null
                  }
                  handwriting={handwriting(w.label)}
                />
              );
            })}
          </div>
        )}
        {sheet && schedulerRef.current && (
          <EquationSheet
            key={`${sheet.label}@${sheet.page}`}
            entry={sheet}
            pageSize={session.pageSizes()[sheet.page] ?? [612, 792]}
            scheduler={schedulerRef.current}
            filter={pageColorsFilter(matrix)}
            filterKey={matrixKey}
            note={
              notes && noteSaver.current
                ? {
                    initial:
                      noteSaver.current.draft(sheet.label) ?? notes.get(sheet.label)?.text ?? '',
                    onChange: (text) => noteSaver.current?.update(sheet.label, text),
                    onFlush: () => void noteSaver.current?.flush(sheet.label),
                  }
                : null
            }
            handwriting={handwriting(sheet.label)}
            onGoTo={() => {
              setSheet(null);
              goToEquation(sheet);
            }}
            onPin={() => pinFloating(sheet)}
            onClose={() => setSheet(null)}
          />
        )}
        {snip && (
          <SnipPanel
            doc={session.doc}
            snip={snip}
            bookTitle={session.book.title}
            onClose={() => {
              setSnip(null);
              pagesRef.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {adding && (
          <ManualEquationOverlay
            pages={() => {
              const c = scrollerRef.current?.centerPage() ?? 0;
              return [c, c - 1, c + 1, c - 2, c + 2].filter((p) => p >= 0 && p < session.pageCount);
            }}
            pageRect={(page) =>
              scrollerRef.current?.pageRect(page) ?? { left: 0, top: 0, width: 0, height: 0 }
            }
            pageSize={(page) => session.pageSizes()[page]}
            onScroll={(dx, dy) => pagesRef.current?.scrollBy(dx, dy)}
            onAdd={(label, page, bbox) => {
              setAdding(false);
              saveCrop(label, page, bbox);
              pinRef.current({ label, page, bbox, confidence: 1 });
              pagesRef.current?.focus({ preventScroll: true });
            }}
            onCancel={() => {
              setAdding(false);
              pagesRef.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {paletteOpen && (
          <EquationPalette
            entries={entries}
            onGo={(entry) => {
              setPaletteOpen(false);
              goToEquation(entry);
            }}
            onOpenWindow={(entry) => {
              setPaletteOpen(false);
              pinRef.current(entry);
              pagesRef.current?.focus({ preventScroll: true });
            }}
            onClose={() => {
              setPaletteOpen(false);
              pagesRef.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {editingTrim && (
          <TrimEditor
            initial={[...manualCrop] as CropBox}
            pageRect={() => {
              const s = scrollerRef.current;
              return s
                ? s.pageRect(s.centerPage())
                : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
            }}
            onDone={(crop) => {
              settingsStore.update('book', { page: { trimMargins: 'manual', manualCrop: crop } });
              setEditingTrim(false);
              pagesRef.current?.focus({ preventScroll: true });
            }}
            onCancel={() => {
              setEditingTrim(false);
              pagesRef.current?.focus({ preventScroll: true });
            }}
          />
        )}
      </main>
    </PageNumberingContext.Provider>
  );
}
