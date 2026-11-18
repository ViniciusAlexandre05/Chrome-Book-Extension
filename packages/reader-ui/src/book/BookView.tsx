import { useEffect, useRef, useState } from 'react';
import { themePageRecolor } from '@reader/core';
import { useTheme } from '../app-context';
import { pageColorsFilter } from '../theme/page-colors-filter';
import type { BookSession } from './open-book';

/** Rendering resolution cap (§4): sharper than 2× costs memory without visible gain. */
const MAX_DPR = 2;

/**
 * Interim book view (T1.1.2): title and the first page at fit-width. The virtualized viewer and
 * render cache (T1.1.3/T1.1.4) replace the single canvas.
 *
 * The page is rendered *without* theme colors, by PDF.js's renderer worker, into a bitmap; the
 * theme is applied as a GPU filter when that bitmap is drawn. So the main thread never paints PDF
 * content (50 ms rule) and a theme change only redraws, never re-renders.
 */
export function BookView({
  session,
  originalColors,
}: {
  session: BookSession;
  originalColors: boolean;
}) {
  const theme = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Render page 1 once per session and width (theme-independent).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let task: { cancel(): void } | null = null;
    let made: ImageBitmap | null = null;
    (async () => {
      const page = await session.doc.getPage(1);
      if (cancelled) return;
      const cssWidth = canvas.parentElement?.clientWidth ?? 800;
      const base = page.getViewport({ scale: 1 });
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
      // Staging canvas: PDF.js's renderer worker paints it; the render cache takes over in T1.1.4.
      const staging = document.createElement('canvas');
      staging.width = Math.floor(viewport.width);
      staging.height = Math.floor(viewport.height);
      const render = page.render({ canvas: staging, viewport });
      task = render;
      await render.promise;
      made = await createImageBitmap(staging);
      staging.width = staging.height = 0; // free its backing store now
      if (cancelled) {
        made.close();
        return;
      }
      canvas.width = made.width;
      canvas.height = made.height;
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${Math.floor(made.height / dpr)}px`;
      setBitmap(made);
    })().catch((err: unknown) => {
      if (cancelled) return;
      if (import.meta.env.DEV) console.error(err);
      setError("This page couldn't be displayed.");
    });
    return () => {
      cancelled = true;
      task?.cancel();
      made?.close();
    };
  }, [session]);

  // Draw (and redraw on theme change) through the page-colors filter: one GPU draw.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !ctx || !bitmap) return;
    ctx.filter = pageColorsFilter(themePageRecolor(theme, originalColors));
    ctx.drawImage(bitmap, 0, 0);
    ctx.filter = 'none';
    if (performance.getEntriesByName('first-page-rendered', 'mark').length === 0) {
      performance.mark('first-page-rendered');
    }
  }, [bitmap, theme, originalColors]);

  return (
    <main className="book-view" aria-label={session.book.title}>
      <header className="book-view__bar">
        <h1>{session.book.title}</h1>
        <span>{session.pageCount} pages</span>
      </header>
      <div className="book-view__pages">
        <canvas ref={canvasRef} className="book-view__page" data-page="0" />
        {error && <p role="status">{error}</p>}
      </div>
    </main>
  );
}
