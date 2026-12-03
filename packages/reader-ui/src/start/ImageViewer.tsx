import { useEffect, useMemo, useRef, useState } from 'react';
import {
  clampView,
  fitView,
  isSelectTool,
  zoomViewAt,
  type ImageView,
  type StoredFile,
} from '@reader/core';
import { IconButton } from '../controls/IconButton';
import { usePlatform } from '../platform-context';
import { useRepos, useSettings, useTheme } from '../app-context';
import { InkController } from '../ink/ink-controller';
import { InkJournal } from '../ink/ink-journal';
import { InkToolbar } from '../ink/InkToolbar';
import { inkPalette } from '../ink/ink-paint';
import { loadInkToolMemory, saveInkToolMemory } from '../ink/ink-tool-memory';
import { browserJournalStore } from '../book/position-journal';
import { isTypingTarget, matchesShortcut, SHORTCUTS } from '../shortcuts';
import { ImageInkLayer } from './image-ink-layer';

const shortcut = (id: string) => SHORTCUTS.find((s) => s.id === id);

/** Image ink is page-ink records keyed by the image's id (page 0); its journal has its own keys. */
export const imageInkKey = (fileId: string) => `img:${fileId}`;

const BUTTON_ZOOM = 1.5;
/** Double tap / double click toggles between the fit and this much closer. */
const DOUBLE_TAP_ZOOM = 2.5;

/**
 * A folder image, full screen (§9.1, T2.4.3c): pinch, wheel or buttons to zoom, drag to pan,
 * double tap to toggle. Gestures move the image with a `transform` set directly on it: no React
 * render per frame. The photo keeps its own colors (themes recolor pages, not photos).
 * Pens write on it (T2.5.6) with the book's ink tools; fingers keep panning and zooming.
 */
export function ImageViewer({
  file,
  onClose,
  onError,
}: {
  file: StoredFile;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const platform = usePlatform();
  const repos = useRepos();
  const theme = useTheme();
  const settings = useSettings();
  const { penPresets, highlighterPresets, drawToggleKey, pressureCurve, toolbarSide } =
    settings.ink;
  const [src, setSrc] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const inkLayer = useRef<ImageInkLayer | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const view = useRef<ImageView>({ scale: 1, x: 0, y: 0 });
  const errorRef = useRef(onError);
  useEffect(() => {
    errorRef.current = onError;
  }, [onError]);

  // Load the bytes once; the object URL is freed on close.
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    (async () => {
      const opened = await platform.openStored?.(file.storageKey, {
        name: file.name,
        mimeType: file.mime,
      });
      if (!opened) throw new Error('missing');
      try {
        const bytes = await platform.readRange(opened, 0, opened.size);
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([bytes.slice()], { type: file.mime }));
        setSrc(url);
      } finally {
        platform.closeFile(opened);
      }
    })().catch((err: unknown) => {
      if (import.meta.env.DEV) console.error(err);
      if (!cancelled) errorRef.current(`“${file.name}” couldn’t be opened.`);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [platform, file]);

  useEffect(() => close.current?.focus(), []);

  const sizes = () => {
    const s = stage.current;
    const i = img.current;
    if (!s || !i || !i.naturalWidth) return null;
    return {
      nat: { width: i.naturalWidth, height: i.naturalHeight },
      stage: { width: s.clientWidth, height: s.clientHeight },
    };
  };
  const apply = (next: ImageView) => {
    view.current = next;
    const i = img.current;
    if (i) i.style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
    inkLayer.current?.viewChanged();
  };

  // The image's ink (T2.5.6): stored like a book page's, under the image's id (page 0).
  const ink = useMemo(() => {
    const id = file.id;
    return new InkController(
      { pen: [], highlighter: [] },
      {
        backend: {
          load: async (page) => (await repos.pageInk.forPage(id, page))?.strokes ?? null,
          save: async (page, bytes) => {
            if (bytes) {
              await repos.pageInk.save(id, page, bytes);
              return;
            }
            const rec = await repos.pageInk.forPage(id, page);
            if (rec) await repos.pageInk.delete(rec.id);
          },
        },
        journal: new InkJournal(browserJournalStore(), imageInkKey(id)),
        onError: (err) => {
          if (import.meta.env.DEV) console.error(err);
          errorRef.current('Some ink couldn’t be saved yet; it is kept and saved again later.');
        },
      },
    );
    // One controller per image.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id]);
  useEffect(() => ink.setLook(inkPalette(theme), pressureCurve), [ink, theme, pressureCurve]);
  useEffect(
    () => ink.setPresets({ pen: penPresets, highlighter: highlighterPresets }),
    [ink, penPresets, highlighterPresets],
  );
  // The book's tools and colors; the mouse pans until "Draw with the mouse" is on.
  useEffect(() => {
    const store = browserJournalStore();
    const saved = loadInkToolMemory(store);
    if (saved) ink.restore(saved);
    if (isSelectTool(ink.inputState().tool)) ink.setTool(ink.toolbar().writing);
    ink.setDrawMode(false);
    let last = JSON.stringify(ink.memory());
    return ink.onStateChange(() => {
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
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const layer = new ImageInkLayer(
      el,
      ink,
      () => view.current,
      () => sizes()?.nat ?? null,
    );
    inkLayer.current = layer;
    return () => {
      layer.destroy();
      inkLayer.current = null;
    };
  }, [ink]);
  const fit = () => {
    const z = sizes();
    if (z) apply(fitView(z.nat, z.stage));
  };
  const zoomAt = (factor: number, point?: { x: number; y: number }) => {
    const z = sizes();
    if (!z) return;
    const p = point ?? { x: z.stage.width / 2, y: z.stage.height / 2 };
    apply(zoomViewAt(view.current, factor, p, z.nat, z.stage));
  };

  // Refit when the screen turns or the window resizes.
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(s);
    return () => ro.disconnect();
    // fit() only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pointers: one drags, two pinch. Listeners on the stage, state in plain variables.
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { dist: number; mid: { x: number; y: number } } | null = null;
    let lastTap = 0;
    const local = (e: PointerEvent) => {
      const r = s.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const pinchOf = () => {
      const [a, b] = [...pointers.values()];
      if (!a || !b) return null;
      return {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
    };
    const down = (e: PointerEvent) => {
      s.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      pinch = pointers.size === 2 ? pinchOf() : null;
      if (pointers.size === 1) {
        const now = performance.now();
        if (now - lastTap < 300) {
          const z = sizes();
          if (z) {
            const fitted = fitView(z.nat, z.stage).scale;
            if (view.current.scale > fitted * 1.01) apply(fitView(z.nat, z.stage));
            else zoomAt(DOUBLE_TAP_ZOOM, local(e));
          }
          lastTap = 0;
        } else {
          lastTap = now;
        }
      }
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      const z = sizes();
      if (!z) return;
      if (pointers.size === 1) {
        const v = view.current;
        apply(clampView({ ...v, x: v.x + p.x - prev.x, y: v.y + p.y - prev.y }, z.nat, z.stage));
        if (Math.hypot(p.x - prev.x, p.y - prev.y) > 2) lastTap = 0; // a drag isn't a tap
      } else if (pinch) {
        const next = pinchOf();
        if (!next || pinch.dist === 0) return;
        const v = view.current;
        // Pan with the fingers' midpoint, zoom around it.
        const panned = {
          ...v,
          x: v.x + next.mid.x - pinch.mid.x,
          y: v.y + next.mid.y - pinch.mid.y,
        };
        apply(zoomViewAt(panned, next.dist / pinch.dist, next.mid, z.nat, z.stage));
        pinch = next;
      }
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = pointers.size === 2 ? pinchOf() : null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY / 300), local(e as unknown as PointerEvent));
    };
    s.addEventListener('pointerdown', down);
    s.addEventListener('pointermove', move);
    s.addEventListener('pointerup', up);
    s.addEventListener('pointercancel', up);
    s.addEventListener('wheel', wheel, { passive: false });
    return () => {
      s.removeEventListener('pointerdown', down);
      s.removeEventListener('pointermove', move);
      s.removeEventListener('pointerup', up);
      s.removeEventListener('pointercancel', up);
      s.removeEventListener('wheel', wheel);
    };
    // The handlers only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="image-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      onKeyDown={(e) => {
        const undo = shortcut('ink-undo');
        const redo = shortcut('ink-redo');
        if (isTypingTarget(e.target)) return;
        if (undo && matchesShortcut(e.nativeEvent, undo)) {
          e.preventDefault();
          ink.undo();
        } else if (redo && matchesShortcut(e.nativeEvent, redo)) {
          e.preventDefault();
          ink.redo();
        } else if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        } else if (e.key === '+' || e.key === '=') zoomAt(BUTTON_ZOOM);
        else if (e.key === '-') zoomAt(1 / BUTTON_ZOOM);
        else if (e.key === '0') fit();
      }}
    >
      <div className="image-viewer__bar">
        <span className="image-viewer__title">{file.name}</span>
        <IconButton
          className="tool-button"
          icon="zoom-out"
          label="Zoom out"
          onClick={() => zoomAt(1 / BUTTON_ZOOM)}
        />
        <IconButton className="tool-button" icon="fit" label="Fit to screen" onClick={fit} />
        <IconButton
          className="tool-button"
          icon="zoom-in"
          label="Zoom in"
          onClick={() => zoomAt(BUTTON_ZOOM)}
        />
        <IconButton
          ref={close}
          className="tool-button"
          icon="close"
          label="Close image"
          hint="Close"
          onClick={onClose}
        />
      </div>
      <div className="image-viewer__body" data-ink-side={toolbarSide}>
        <div ref={stage} className="image-viewer__stage">
          {/* Pens write here; what InkInput leaves (fingers, the mouse) pans and zooms. */}
          <div ref={surface} className="image-viewer__surface">
            {src && (
              <img
                ref={img}
                className="image-viewer__img"
                src={src}
                alt={file.name}
                decoding="async"
                draggable={false}
                onLoad={() => {
                  fit();
                  inkLayer.current?.viewChanged();
                }}
              />
            )}
          </div>
        </div>
        <InkToolbar
          ink={ink}
          palette={inkPalette(theme)}
          drawKey={drawToggleKey}
          selectTools={false}
        />
      </div>
    </div>
  );
}
