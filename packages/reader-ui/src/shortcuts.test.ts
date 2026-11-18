import { describe, expect, it } from 'vitest';
import { SHORTCUTS, isTypingTarget, matchesShortcut, type KeyInput } from './shortcuts';

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe('matchesShortcut', () => {
  it('matches a plain key, case-insensitively, without modifiers', () => {
    expect(matchesShortcut(key('g'), { keys: ['g'] })).toBe(true);
    expect(matchesShortcut(key('G'), { keys: ['g'] })).toBe(true);
    expect(matchesShortcut(key('g', { ctrlKey: true }), { keys: ['g'] })).toBe(false);
    expect(matchesShortcut(key('g', { metaKey: true }), { keys: ['g'] })).toBe(false);
  });

  it('requires exactly the listed modifiers', () => {
    const s = { keys: ['Alt+m'] };
    expect(matchesShortcut(key('m', { altKey: true }), s)).toBe(true);
    expect(matchesShortcut(key('m'), s)).toBe(false);
    expect(matchesShortcut(key('m', { altKey: true, shiftKey: true }), s)).toBe(false);
  });

  it('handles the + key and multi-key shortcuts', () => {
    expect(matchesShortcut(key('+', { ctrlKey: true }), { keys: ['Ctrl++'] })).toBe(true);
    expect(matchesShortcut(key('PageUp'), { keys: ['PageDown', 'PageUp'] })).toBe(true);
  });
});

describe('isTypingTarget', () => {
  it('detects fields and editable content', () => {
    expect(isTypingTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(
      isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('SHORTCUTS', () => {
  it('have unique ids and no key bound twice', () => {
    const ids = SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    const keys = SHORTCUTS.flatMap((s) => s.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
