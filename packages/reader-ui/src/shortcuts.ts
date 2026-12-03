import { resolveShortcuts, SHORTCUT_DEFS, type Shortcut } from '@reader/core';

/**
 * Keyboard shortcuts (T1.7.4): the registry is core's (`input/shortcuts.ts`: every shortcut,
 * remapping, conflicts). This module holds the live, remapped list the app's key handlers read
 * at key time, so a change in the shortcuts overlay applies at once.
 *
 * Scrolling keys (arrows, PgUp/PgDn, Space, Home/End) are the browser's own on the focused page
 * list; they're listed for the help overlay but not handled by code.
 */
export {
  matchesShortcut,
  SHORTCUT_DEFS as SHORTCUTS,
  type KeyInput,
  type Shortcut,
  type ShortcutId,
} from '@reader/core';

let current: Shortcut[] = resolveShortcuts({});

/** The user's remappings (the `input.shortcuts` setting), applied to every handler from now on. */
export function setShortcutOverrides(overrides: Readonly<Record<string, string>>): void {
  current = resolveShortcuts(overrides, SHORTCUT_DEFS);
}

/** A shortcut as remapped now. */
export function shortcutFor(id: string): Shortcut | undefined {
  return current.find((s) => s.id === id);
}

export function currentShortcuts(): readonly Shortcut[] {
  return current;
}

/** Typing into a field must never trigger single-key shortcuts like `g`. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el) return false;
  return (
    el.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName ?? '')
  );
}
