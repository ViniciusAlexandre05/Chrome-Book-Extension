/**
 * The keyboard shortcut registry (§10.3, T1.7.4): every shortcut in one list, the user's
 * remappings (`input.shortcuts` setting: id → key combo, 'none' = off) applied on top, and
 * conflict detection. Pure: the app feeds it key events as plain data.
 *
 * A combo is `KeyboardEvent.key` with modifiers as `Ctrl+`, `Alt+`, `Shift+` prefixes, e.g.
 * `Ctrl+e`, `Alt+ArrowLeft`, `Ctrl++` (the plus key).
 */
export interface Shortcut {
  id: string;
  keys: readonly string[];
  description: string;
  /** Handled natively by the browser (no listener). */
  native?: boolean;
  /** Can't be remapped here (several keys at once, a browser key, or set elsewhere). */
  fixed?: boolean;
}

/** A remapping that turns a shortcut off. */
export const SHORTCUT_OFF = 'none';

export const SHORTCUT_DEFS = [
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
  { id: 'history-forward', keys: ['Alt+ArrowRight'], description: 'Next place (jump history)' },
  { id: 'marker-add', keys: ['Alt+m'], description: 'Add a marker here' },
  {
    id: 'marker-jump',
    keys: ['Alt+1', 'Alt+2', 'Alt+3', 'Alt+4', 'Alt+5', 'Alt+6', 'Alt+7', 'Alt+8', 'Alt+9'],
    description: 'Go to marker 1–9',
    fixed: true,
  },
  {
    id: 'ink-draw-mode',
    keys: ['d'],
    description: 'Draw with the mouse (on or off)',
    fixed: true, // its key is the ink.drawToggleKey setting
  },
  { id: 'ink-undo', keys: ['Ctrl+z'], description: 'Undo ink on the last edited page' },
  { id: 'ink-redo', keys: ['Ctrl+y', 'Ctrl+Shift+z'], description: 'Redo ink' },
  { id: 'shortcuts-help', keys: ['Shift+?', '?'], description: 'Keyboard shortcuts (this list)' },
  {
    id: 'scroll-page',
    keys: ['PageDown', 'PageUp', ' '],
    description: 'Next / previous screen',
    native: true,
    fixed: true,
  },
  {
    id: 'page-turn',
    keys: ['ArrowRight', 'ArrowLeft'],
    description: 'Next / previous page (when pages turn sideways)',
    native: true,
    fixed: true,
  },
  {
    id: 'scroll-line',
    keys: ['ArrowDown', 'ArrowUp'],
    description: 'Scroll a little',
    native: true,
    fixed: true,
  },
  {
    id: 'scroll-ends',
    keys: ['Home', 'End'],
    description: 'Start / end of the book',
    native: true,
    fixed: true,
  },
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof SHORTCUT_DEFS)[number]['id'];

/** The parts of a KeyboardEvent the matcher needs (plain data, so it's testable in Node). */
export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'OS']);
const MOD_ORDER = ['Ctrl', 'Alt', 'Shift'] as const;

/** A combo's modifiers and key. A literal "+" key is written as the last, empty part. */
function parse(combo: string): { mods: Set<string>; key: string } {
  const parts = combo.split('+');
  const key = combo.endsWith('++') ? '+' : (parts.pop() ?? '');
  // Modifier names in any case ("ctrl+e" from a hand-edited setting).
  const mods = parts
    .filter(Boolean)
    .map((m) => m.charAt(0).toUpperCase() + m.slice(1).toLowerCase());
  return { mods: new Set(mods), key };
}

/** One spelling per combo: modifiers in a fixed order, single characters lowercased. */
export function canonicalCombo(combo: string): string {
  const { mods, key } = parse(combo);
  const k = key.length === 1 ? key.toLowerCase() : key;
  return [...MOD_ORDER.filter((m) => mods.has(m)), k].join('+');
}

/** The combo a key press makes, or null for a lone modifier or a Meta/OS-key press. */
export function comboOf(e: KeyInput): string | null {
  if (MODIFIER_KEYS.has(e.key) || e.metaKey || e.key === '' || e.key === 'Dead') return null;
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(
    (m): m is string => typeof m === 'string',
  );
  return canonicalCombo([...mods, e.key].join('+'));
}

/** Whether `e` presses one of the shortcut's keys with exactly its modifiers. */
export function matchesShortcut(e: KeyInput, shortcut: Pick<Shortcut, 'keys'>): boolean {
  return shortcut.keys.some((combo) => {
    const { mods, key } = parse(combo);
    return (
      e.key.toLowerCase() === key.toLowerCase() &&
      e.ctrlKey === mods.has('Ctrl') &&
      e.altKey === mods.has('Alt') &&
      e.shiftKey === mods.has('Shift') &&
      !e.metaKey
    );
  });
}

/** A combo the registry accepts: a key, optionally with modifiers (not a modifier alone). */
export function isValidCombo(combo: string): boolean {
  if (combo === '' || combo === SHORTCUT_OFF) return false;
  const { mods, key } = parse(combo);
  if (key === '' || MODIFIER_KEYS.has(key)) return false;
  return [...mods].every((m) => (MOD_ORDER as readonly string[]).includes(m));
}

/**
 * The shortcuts with the user's remappings applied: a valid combo replaces the shortcut's keys,
 * 'none' turns it off, anything else (and any remap of a fixed shortcut) is ignored.
 */
export function resolveShortcuts(
  overrides: Readonly<Record<string, string>>,
  defs: readonly Shortcut[] = SHORTCUT_DEFS,
): Shortcut[] {
  return defs.map((s) => {
    const o = overrides[s.id];
    if (o === undefined || s.fixed) return s;
    if (o === SHORTCUT_OFF) return { ...s, keys: [] };
    return isValidCombo(o) ? { ...s, keys: [canonicalCombo(o)] } : s;
  });
}

/** Combos bound to more than one shortcut: combo → shortcut ids. */
export function shortcutConflicts(shortcuts: readonly Shortcut[]): Map<string, string[]> {
  const byCombo = new Map<string, string[]>();
  for (const s of shortcuts) {
    for (const k of new Set(s.keys.map(canonicalCombo))) {
      const ids = byCombo.get(k) ?? [];
      ids.push(s.id);
      byCombo.set(k, ids);
    }
  }
  return new Map([...byCombo].filter(([, ids]) => ids.length > 1));
}

/** The other shortcuts that already use `combo` (to warn before or after assigning it). */
export function usedBy(combo: string, shortcuts: readonly Shortcut[], except?: string): Shortcut[] {
  const c = canonicalCombo(combo);
  return shortcuts.filter((s) => s.id !== except && s.keys.some((k) => canonicalCombo(k) === c));
}

const NAMES: Record<string, string> = {
  ' ': 'Space',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
};

/** A combo as people read it: `Ctrl+E`, `Alt+←`, `Space`. */
export function formatCombo(combo: string): string {
  const { mods, key } = parse(combo);
  const k = NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  return [...MOD_ORDER.filter((m) => mods.has(m)), k].join('+');
}
