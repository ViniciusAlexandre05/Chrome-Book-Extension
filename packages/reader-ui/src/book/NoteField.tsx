import { useEffect, useRef } from 'react';

/**
 * An equation's text note (T1.3.4): a plain textarea, uncontrolled (typing never re-renders the
 * window). Saved by the caller's autosave; flushed on blur and when the field goes away (window
 * closed).
 */
export function NoteField({
  label,
  initial,
  onChange,
  onFlush,
}: {
  label: string;
  initial: string;
  onChange: (text: string) => void;
  onFlush: () => void;
}) {
  const flush = useRef(onFlush);
  flush.current = onFlush;
  useEffect(() => () => flush.current(), []);
  return (
    <textarea
      className="eq-note"
      aria-label={`Note for (${label})`}
      placeholder="Note…"
      defaultValue={initial}
      spellCheck
      onChange={(e) => onChange(e.currentTarget.value)}
      onBlur={() => flush.current()}
      // Typing must not reach the book's shortcuts (g, Ctrl+E…); Esc still closes the window.
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation();
      }}
    />
  );
}
