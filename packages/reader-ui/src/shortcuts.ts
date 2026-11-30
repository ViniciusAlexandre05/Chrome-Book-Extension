/**
 * Keyboard shortcuts. Until the shortcut registry with remapping (T1.7.4), every shortcut is
 * listed here (CLAUDE.md Definition of Done) so they're in one place and easy to migrate.
 *
 * Scrolling keys (arrows, PgUp/PgDn, Space, Home/End) are the browser's own on the focused page
 * list; they're listed for the future `?` help overlay but not handled by code.
 */
export interface Shortcut {
  id: string;
  /** `KeyboardEvent.key` values; modifiers as `Ctrl+`, `Alt+`, `Shift+` prefixes. */
  keys: readonly string[];
  description: string;
  /** Handled natively by the browser (no listener). */
  native?: boolean;
}

export const SHORTCUTS = [
  { id: 'go-to-page', keys: ['g'], description: 'Go to page' },
  { id: 'equation-palette', keys: ['Ctrl+e'], description: 'Go to an equation' },
  { id: 'zoom-in', keys: ['Ctrl+=', 'Ctrl++'], description: 'Zoom in' },
  { id: 'zoom-out', keys: ['Ctrl+-'], description: 'Zoom out' },
  { id: 'zoom-fit-width', keys: ['Ctrl+0'], description: 'Fit width' },
  {
    id: 'return',
    keys: ['Alt+Backspace'],
    description: 'Return to where you were before the jump',
  },
  { id: 'history-back', keys: ['Alt+ArrowLeft'], description: 'Previous place (jump history)' },
  { id: 'marker-add', keys: ['Alt+m'], description: 'Add a marker here' },
  {
    id: 'ink-draw-mode',
    keys: ['d'],
    description: 'Draw with the mouse (toggle; the key is the ink.drawToggleKey setting)',
  },
  { id: 'ink-undo', keys: ['Ctrl+z'], description: 'Undo ink on the last edited page' },
  { id: 'ink-redo', keys: ['Ctrl+y', 'Ctrl+Shift+z'], description: 'Redo ink' },
  {
    id: 'marker-jump',
    keys: ['Alt+1', 'Alt+2', 'Alt+3', 'Alt+4', 'Alt+5', 'Alt+6', 'Alt+7', 'Alt+8', 'Alt+9'],
    description: 'Go to marker 1–9',
  },
  { id: 'history-forward', keys: ['Alt+ArrowRight'], description: 'Next place (jump history)' },
  {
    id: 'scroll-page',
    keys: ['PageDown', 'PageUp', ' '],
    description: 'Next / previous screen',
    native: true,
  },
  {
    id: 'scroll-line',
    keys: ['ArrowDown', 'ArrowUp'],
    description: 'Scroll a little',
    native: true,
  },
  {
    id: 'scroll-ends',
    keys: ['Home', 'End'],
    description: 'Start / end of the book',
    native: true,
  },
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof SHORTCUTS)[number]['id'];

/** The parts of a KeyboardEvent the matcher needs (plain data, so it's testable in Node). */
export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

/** Whether `e` presses one of the shortcut's keys with exactly its modifiers. */
export function matchesShortcut(e: KeyInput, shortcut: Pick<Shortcut, 'keys'>): boolean {
  return shortcut.keys.some((combo) => {
    const parts = combo.split('+');
    // A literal "+" key is written as the last, empty part ("Ctrl++").
    const key = combo.endsWith('++') ? '+' : (parts.pop() ?? '');
    const mods = new Set(parts.filter(Boolean));
    return (
      e.key.toLowerCase() === key.toLowerCase() &&
      e.ctrlKey === mods.has('Ctrl') &&
      e.altKey === mods.has('Alt') &&
      e.shiftKey === mods.has('Shift') &&
      !e.metaKey
    );
  });
}

/** Typing into a field must never trigger single-key shortcuts like `g`. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el) return false;
  return (
    el.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName ?? '')
  );
}
