import type { SyncStore } from '../book/position-journal';
import type { InkToolMemory } from './ink-controller';

const KEY = 'reader.inkTools';
const TOOLS = ['pen', 'highlighter', 'eraser', 'text', 'snip'] as const;

function choice(v: unknown): { slot: number; size: 0 | 1 } | null {
  if (!v || typeof v !== 'object') return null;
  const { slot, size } = v as Record<string, unknown>;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot > 3) return null;
  if (size !== 0 && size !== 1) return null;
  return { slot, size };
}

/** The toolbar's last tool, colors and widths (T1.5.6), or null if missing or damaged. */
export function parseInkToolMemory(raw: string | null): InkToolMemory | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const tool = TOOLS.find((t) => t === o.tool);
  const writing = o.writing === 'pen' || o.writing === 'highlighter' ? o.writing : null;
  const pen = choice(o.pen);
  const highlighter = choice(o.highlighter);
  return tool && writing && pen && highlighter ? { tool, writing, pen, highlighter } : null;
}

/**
 * Per-viewer convenience, not data (CLAUDE.md storage rules): losing it only resets the toolbar
 * to the first presets, so a plain synchronous store is enough.
 */
export function loadInkToolMemory(store: SyncStore | null): InkToolMemory | null {
  try {
    return parseInkToolMemory(store?.getItem(KEY) ?? null);
  } catch {
    return null;
  }
}

export function saveInkToolMemory(store: SyncStore | null, m: InkToolMemory): void {
  try {
    store?.setItem(KEY, JSON.stringify(m));
  } catch {
    // Storage full or disabled: the toolbar starts from the presets next time.
  }
}

const BAR_KEY = 'reader.inkToolbar';

/** Whether the ink toolbar was open last time (closed by default). */
export function loadInkBarOpen(store: SyncStore | null): boolean {
  try {
    return store?.getItem(BAR_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveInkBarOpen(store: SyncStore | null, open: boolean): void {
  try {
    store?.setItem(BAR_KEY, open ? '1' : '0');
  } catch {
    // Disabled storage: the toolbar starts closed next time.
  }
}
