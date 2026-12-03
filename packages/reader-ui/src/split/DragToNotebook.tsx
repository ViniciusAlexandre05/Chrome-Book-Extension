import { useRef } from 'react';
import type { EquationDrop, EquationEntry } from '@reader/core';
import { IconButton } from '../controls/IconButton';
import { useFeedback } from '../feedback/FeedbackProvider';
import { useSplitBridge, type SplitBridge } from './split-bridge';

/** A press that moves less than this (CSS px) is a tap: it adds the equation without a drag. */
const TAP_SLOP_PX = 6;

/**
 * "Drag into the notebook" (§9.3, T2.5.4), in an equation's window or sheet while a folder split
 * is open: drag it onto a notebook page to place the equation there, or tap it to add the
 * equation in the middle of the notebook's view. Pointer events (pen, finger, mouse), not HTML
 * drag and drop, which the Android WebView doesn't do for touch. A ghost follows the pointer as
 * a transform; nothing re-renders while dragging.
 */
export function DragToNotebook({ entry }: { entry: EquationEntry | null }) {
  const bridge = useSplitBridge();
  const feedback = useFeedback();
  const dragged = useRef(false);
  if (!bridge || !entry) return null;

  const dropOf = (b: SplitBridge): EquationDrop | null => {
    const book = b.book;
    if (!book) return null;
    return { bookId: book.bookId, label: entry.label, page: entry.page, bbox: entry.bbox };
  };
  const report = (ok: boolean) =>
    feedback.show(
      ok ? `Added (${entry.label}) to the notebook.` : 'Drop it on a notebook page.',
      ok ? {} : { tone: 'error' },
    );

  return (
    <IconButton
      className="tool-button eq-icon-button eq-drag-handle"
      icon="to-notebook"
      label="Add to the notebook"
      hint="Drag onto a notebook page, or tap to add it"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation(); // not a window move or a sheet swipe
        const drop = dropOf(bridge);
        if (!drop) return;
        dragged.current = false;
        const handle = e.currentTarget;
        try {
          handle.setPointerCapture(e.pointerId);
        } catch {
          return;
        }
        const start = { x: e.clientX, y: e.clientY };
        let ghost: HTMLDivElement | null = null;
        let over: HTMLElement | null = null;
        const move = (ev: PointerEvent) => {
          if (ev.pointerId !== e.pointerId) return;
          if (
            !dragged.current &&
            Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < TAP_SLOP_PX
          )
            return;
          dragged.current = true;
          if (!ghost) {
            ghost = document.createElement('div');
            ghost.className = 'eq-drag-ghost';
            ghost.textContent = `(${entry.label})`;
            ghost.setAttribute('aria-hidden', 'true');
            document.body.append(ghost);
          }
          ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px)`;
          const target = bridge.targetAt(ev.clientX, ev.clientY);
          if (target !== over) {
            if (over) delete over.dataset.dropOver;
            if (target) target.dataset.dropOver = '';
            over = target;
          }
        };
        const end = (ev: PointerEvent) => {
          if (ev.pointerId !== e.pointerId) return;
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', end);
          handle.removeEventListener('pointercancel', end);
          ghost?.remove();
          if (over) delete over.dataset.dropOver;
          if (dragged.current && ev.type === 'pointerup') {
            report(bridge.drop(drop, ev.clientX, ev.clientY));
          }
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
      }}
      onClick={() => {
        // A drag ends in a click too: only a tap (or Enter) adds at the view's middle.
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        const drop = dropOf(bridge);
        if (drop) report(bridge.dropInView(drop));
      }}
    />
  );
}
