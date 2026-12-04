import { describe, expect, it } from 'vitest';
import {
  levelSets,
  NOT_ON_SETTINGS_SCREEN,
  patchAt,
  settingAt,
  settingLeaves,
  SETTINGS_CATALOG,
} from './catalog.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import { mergePatch, resolveSettings, settingRule } from './resolve.ts';

describe('the settings screen catalog', () => {
  it('lists every setting, or says why not', () => {
    const listed = new Set(SETTINGS_CATALOG.map((f) => f.path));
    const missing = settingLeaves().filter((p) => !listed.has(p) && !(p in NOT_ON_SETTINGS_SCREEN));
    expect(missing).toEqual([]);
  });

  it('every field is a real setting, listed once', () => {
    const paths = SETTINGS_CATALOG.map((f) => f.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(settingAt(DEFAULT_SETTINGS, p), p).not.toBeUndefined();
  });

  it('controls match the validation rules', () => {
    for (const f of SETTINGS_CATALOG) {
      const rule = settingRule(f.path);
      const value = settingAt(DEFAULT_SETTINGS, f.path);
      const c = f.control;
      if (c.kind === 'choice') {
        expect(rule?.kind, f.path).toBe('enum');
        if (rule?.kind === 'enum')
          expect([...rule.values].sort(), f.path).toEqual(c.options.map((o) => o.value).sort());
      } else if (c.kind === 'range' || c.kind === 'number') {
        expect(rule?.kind, f.path).toBe('range');
        if (rule?.kind === 'range') {
          expect(c.min, f.path).toBeGreaterThanOrEqual(rule.min);
          expect(c.max, f.path).toBeLessThanOrEqual(rule.max);
        }
      } else if (c.kind === 'toggle') {
        expect(typeof value, f.path).toBe('boolean');
      } else {
        expect(rule?.kind, f.path).toBe(c.kind);
      }
    }
  });

  it('conditions point at listed settings', () => {
    const listed = new Set(SETTINGS_CATALOG.map((f) => f.path));
    for (const f of SETTINGS_CATALOG)
      if (f.when) expect(listed.has(f.when.path), f.path).toBe(true);
  });
});

describe('paths', () => {
  it('reads, patches and detects a level’s own values', () => {
    expect(settingAt(DEFAULT_SETTINGS, 'page.gap')).toBe(12);
    expect(settingAt(DEFAULT_SETTINGS, 'page.nope.deeper')).toBeUndefined();
    const patch = patchAt('theme.warmFilter.intensity', 0.2);
    expect(patch).toEqual({ theme: { warmFilter: { intensity: 0.2 } } });
    expect(resolveSettings(mergePatch({}, patch)).theme.warmFilter.intensity).toBe(0.2);
    expect(levelSets({ page: { gap: 4 } }, 'page.gap')).toBe(true);
    expect(levelSets({ page: {} }, 'page.gap')).toBe(false);
    expect(levelSets(null, 'page.gap')).toBe(false);
  });
});
