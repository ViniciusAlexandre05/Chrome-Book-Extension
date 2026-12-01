import { useEffect, useRef, useState } from 'react';
import type { InkController } from './ink-controller';
import { NoteInkPad } from './note-ink-pad';
import { IconButton } from '../controls/IconButton';

export interface NoteInkProps {
  label: string;
  ink: InkController;
  /** The note's handwriting (saved, or an unsaved draft), encoded strokes. */
  initial: Uint8Array | null;
  onChange: (bytes: Uint8Array | null) => void;
  onFlush: () => void;
  /** Handwriting was opened by hand: the host may make room for it. */
  onShow?: () => void;
}

/**
 * Handwriting under an equation's text note (T2.3.2). Hidden until the note has handwriting or
 * "Write by hand" is pressed, so it costs nothing in a typed-notes workflow. Saved by the
 * caller's autosave (journal + debounced IndexedDB write), flushed when the window closes.
 */
export function NoteInk({ label, ink, initial, onChange, onFlush, onShow }: NoteInkProps) {
  const [open, setOpen] = useState(() => (initial?.length ?? 0) > 0);
  const [canUndo, setCanUndo] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<NoteInkPad | null>(null);
  /** Shown from the start (the note has handwriting): no scrolling at mount. */
  const startedOpen = useRef(open);
  /** The latest strokes: a pad mounted again (hide, show) starts from them. */
  const latest = useRef(initial);
  const change = useRef(onChange);
  change.current = onChange;
  const flush = useRef(onFlush);
  flush.current = onFlush;
  const show = useRef(onShow);
  show.current = onShow;

  useEffect(() => {
    const el = canvas.current;
    if (!open || !el) return;
    const p = new NoteInkPad(el, ink, latest.current, (bytes) => {
      latest.current = bytes;
      change.current(bytes);
      setCanUndo(p.canUndo); // once per stroke, not per sample
    });
    pad.current = p;
    // Opened by hand: bring the writing area into view (a short window scrolls its notes).
    if (!startedOpen.current) {
      show.current?.();
      el.scrollIntoView({ block: 'nearest' });
    }
    startedOpen.current = false;
    return () => {
      p.destroy();
      pad.current = null;
    };
  }, [open, ink]);
  useEffect(() => () => flush.current(), []);

  return (
    <div className="eq-note-ink">
      <div className="eq-note-ink__bar">
        <IconButton
          className="tool-button"
          icon="pen"
          label="Write by hand"
          hint={open ? 'Hide handwriting' : 'Write by hand'}
          aria-pressed={open}
          onClick={() => setOpen(!open)}
        >
          <span className="tool-button__label">Write by hand</span>
        </IconButton>
        {open && (
          <IconButton
            className="tool-button"
            icon="undo"
            label="Undo handwriting"
            disabled={!canUndo}
            onClick={() => {
              pad.current?.undo();
              setCanUndo(pad.current?.canUndo ?? false);
            }}
          />
        )}
      </div>
      {open && (
        <canvas
          ref={canvas}
          className="eq-note-ink__pad"
          role="img"
          aria-label={`Handwritten note for (${label})`}
        />
      )}
    </div>
  );
}
