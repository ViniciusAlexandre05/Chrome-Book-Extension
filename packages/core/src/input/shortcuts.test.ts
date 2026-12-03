import { describe, expect, it } from 'vitest';
import {
  canonicalCombo,
  comboOf,
  formatCombo,
  isValidCombo,
  matchesShortcut,
  resolveShortcuts,
  SHORTCUT_DEFS,
  shortcutConflicts,
  usedBy,
  type KeyInput,
} from './shortcuts.ts';

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe('combos', () => {
  it('one spelling per combo', () => {
    expect(canonicalCombo('Shift+Ctrl+Z')).toBe('Ctrl+Shift+z');
    expect(canonicalCombo('Alt+ArrowLeft')).toBe('Alt+ArrowLeft');
    expect(canonicalCombo('Ctrl++')).toBe('Ctrl++');
  });
  it('reads a key press', () => {
    expect(comboOf(key('E', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+e');
    expect(comboOf(key('j'))).toBe('j');
    expect(comboOf(key('Control', { ctrlKey: true }))).toBeNull();
    expect(comboOf(key('k', { metaKey: true }))).toBeNull();
  });
  it('validates', () => {
    expect(isValidCombo('Alt+k')).toBe(true);
    expect(isValidCombo('Ctrl+')).toBe(false);
    expect(isValidCombo('Super+k')).toBe(false);
    expect(isValidCombo('Shift')).toBe(false);
    expect(isValidCombo('none')).toBe(false);
  });
  it('formats for people', () => {
    expect(formatCombo('Ctrl+e')).toBe('Ctrl+E');
    expect(formatCombo('Alt+ArrowLeft')).toBe('Alt+←');
    expect(formatCombo(' ')).toBe('Space');
    expect(formatCombo('Ctrl++')).toBe('Ctrl++');
  });
});

describe('matchesShortcut', () => {
  it('matches a plain key, case-insensitively, without modifiers', () => {
    expect(matchesShortcut(key('g'), { keys: ['g'] })).toBe(true);
    expect(matchesShortcut(key('G'), { keys: ['g'] })).toBe(true);
    expect(matchesShortcut(key('g', { ctrlKey: true }), { keys: ['g'] })).toBe(false);
  });
  it('the help key works with or without Shift reported', () => {
    const help = SHORTCUT_DEFS.find((s) => s.id === 'shortcuts-help');
    expect(help && matchesShortcut(key('?', { shiftKey: true }), help)).toBe(true);
    expect(help && matchesShortcut(key('?'), help)).toBe(true);
  });
});

describe('resolveShortcuts', () => {
  it('a remap replaces the keys; none turns it off; junk is ignored', () => {
    const s = resolveShortcuts({ 'go-to-page': 'J', 'zoom-in': 'none', 'zoom-out': 'Super+x' });
    const of = (id: string) => s.find((x) => x.id === id)?.keys;
    expect(of('go-to-page')).toEqual(['j']);
    expect(of('zoom-in')).toEqual([]);
    expect(of('zoom-out')).toEqual(['Ctrl+-']);
  });
  it('fixed shortcuts stay as they are', () => {
    const s = resolveShortcuts({ 'marker-jump': 'k', 'scroll-page': 'x' });
    expect(s.find((x) => x.id === 'marker-jump')?.keys).toHaveLength(9);
    expect(s.find((x) => x.id === 'scroll-page')?.keys).toEqual(['PageDown', 'PageUp', ' ']);
  });
  it('ids no shortcut has are ignored', () => {
    expect(resolveShortcuts({ 'from-the-future': 'q' })).toEqual(resolveShortcuts({}));
  });
});

describe('conflicts', () => {
  it('the built-in shortcuts have none', () => {
    expect(shortcutConflicts(resolveShortcuts({}))).toEqual(new Map());
  });
  it('finds a remap onto another shortcut, in any spelling', () => {
    const s = resolveShortcuts({ 'go-to-page': 'Ctrl+E' });
    expect(shortcutConflicts(s)).toEqual(new Map([['Ctrl+e', ['go-to-page', 'equation-palette']]]));
    expect(usedBy('ctrl+e', s, 'go-to-page').map((x) => x.id)).toEqual(['equation-palette']);
    expect(usedBy('Ctrl+Shift+z', s).map((x) => x.id)).toEqual(['ink-redo']);
  });
  it('a key twice in one shortcut is no conflict', () => {
    expect(shortcutConflicts([{ id: 'a', keys: ['Ctrl+z', 'ctrl+Z'], description: '' }])).toEqual(
      new Map(),
    );
  });
});
