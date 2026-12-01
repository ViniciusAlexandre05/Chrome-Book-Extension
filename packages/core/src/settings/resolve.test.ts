import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './defaults.ts';
import { mergePatch, resolveSettings, unsetPath } from './resolve.ts';
import type { SettingsPatch } from './types.ts';

describe('resolveSettings', () => {
  it('returns the defaults when no level is set', () => {
    expect(resolveSettings()).toEqual(DEFAULT_SETTINGS);
    expect(resolveSettings({}, {}, {})).toEqual(DEFAULT_SETTINGS);
  });

  it('never mutates or aliases the defaults', () => {
    const before: unknown = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    const s = resolveSettings({ input: { shortcuts: { 'go-to-page': 'g' } } });
    s.page.gap = 99;
    expect(DEFAULT_SETTINGS).toEqual(before);
    expect(resolveSettings().input.shortcuts).toEqual({});
  });

  it('lets the more specific level win: global < folder < book', () => {
    const global: SettingsPatch = { theme: { preset: 'sepia' }, ui: { scale: 1.2 } };
    const folder: SettingsPatch = { theme: { preset: 'dusk' } };
    const book: SettingsPatch = { theme: { preset: 'night', originalColors: true } };
    const s = resolveSettings(global, folder, book);
    expect(s.theme.preset).toBe('night');
    expect(s.theme.originalColors).toBe(true);
    expect(s.ui.scale).toBe(1.2); // only global set it
  });

  it('deep-merges: a nested override keeps its siblings', () => {
    const s = resolveSettings({ theme: { warmFilter: { intensity: 0.3 } } });
    expect(s.theme.warmFilter).toEqual({
      intensity: 0.3,
      schedule: DEFAULT_SETTINGS.theme.warmFilter.schedule,
    });
    expect(s.theme.darkSchedule).toEqual(DEFAULT_SETTINGS.theme.darkSchedule);
  });

  it('skips a missing middle level (no folders in v1)', () => {
    const s = resolveSettings({ page: { gap: 20 } }, undefined, { page: { zoom: 'fit-page' } });
    expect(s.page.gap).toBe(20);
    expect(s.page.zoom).toBe('fit-page');
  });

  it('merges shortcut maps per key across levels', () => {
    const s = resolveSettings(
      { input: { shortcuts: { 'go-to-page': 'g', 'drop-marker': 'Alt+M' } } },
      undefined,
      { input: { shortcuts: { 'drop-marker': 'Alt+K' } } },
    );
    expect(s.input.shortcuts).toEqual({ 'go-to-page': 'g', 'drop-marker': 'Alt+K' });
  });

  it('replaces arrays as a whole instead of merging elements', () => {
    const s = resolveSettings({ ink: { penPresets: [{ slot: 3, width: 0.5 }] } });
    expect(s.ink.penPresets).toEqual([{ slot: 3, width: 0.5 }]);
  });

  describe('untrusted levels (storage, imported bundles)', () => {
    it('ignores values of the wrong type, keeping the lower level', () => {
      const s = resolveSettings({ page: { gap: 20 } }, undefined, {
        page: { gap: '30' },
        theme: 'night',
        ui: { focusMode: 'yes' },
      });
      expect(s.page.gap).toBe(20);
      expect(s.theme).toEqual(DEFAULT_SETTINGS.theme);
      expect(s.ui.focusMode).toBe(false);
    });

    it('ignores unknown keys, e.g. from a newer version', () => {
      const s = resolveSettings({ futureArea: { x: 1 }, page: { futureKnob: 2 } }) as unknown;
      expect(s).toEqual(DEFAULT_SETTINGS);
    });

    it('rejects values outside an enum', () => {
      expect(resolveSettings({ theme: { preset: 'neon' } }).theme.preset).toBe('paper');
      expect(resolveSettings({ theme: { darkPreset: 'custom' } }).theme.darkPreset).toBe('night');
      expect(resolveSettings({ theme: { preset: 'custom' } }).theme.preset).toBe('custom');
    });

    it('clamps numbers to their range and rounds integer fields', () => {
      const s = resolveSettings({
        ui: { scale: 3 },
        theme: { warmFilter: { intensity: -1 }, extraDim: 0.95 },
        equations: { maxPinnedWindows: 4.6, hoverDelayMs: 99999 },
      });
      expect(s.ui.scale).toBe(1.5);
      expect(s.theme.warmFilter.intensity).toBe(0);
      expect(s.theme.extraDim).toBe(0.8);
      expect(s.equations.maxPinnedWindows).toBe(5);
      expect(s.equations.hoverDelayMs).toBe(2000);
    });

    it('rejects NaN and infinities', () => {
      const s = resolveSettings({ ui: { scale: Number.NaN }, page: { gap: Infinity } });
      expect(s.ui.scale).toBe(1);
      expect(s.page.gap).toBe(12);
    });

    it('validates colors and normalizes them to lowercase', () => {
      const s = resolveSettings({ theme: { custom: { accent: '#AABBCC', pageText: 'red' } } });
      expect(s.theme.custom.accent).toBe('#aabbcc');
      expect(s.theme.custom.pageText).toBe(DEFAULT_SETTINGS.theme.custom.pageText);
    });

    it('validates clock times', () => {
      const s = resolveSettings({ theme: { darkSchedule: { from: '24:00', to: '06:30' } } });
      expect(s.theme.darkSchedule.from).toBe('20:00');
      expect(s.theme.darkSchedule.to).toBe('06:30');
    });

    it('rejects malformed ink presets as a whole', () => {
      for (const bad of [
        [],
        [{ slot: 4, width: 1 }],
        [{ slot: 0 }],
        'pen',
        [{ slot: 0.5, width: 1 }],
      ]) {
        expect(resolveSettings({ ink: { penPresets: bad } }).ink.penPresets).toEqual(
          DEFAULT_SETTINGS.ink.penPresets,
        );
      }
    });

    it('drops non-string shortcut bindings', () => {
      const s = resolveSettings({ input: { shortcuts: { a: 'x', b: 3, c: '' } } });
      expect(s.input.shortcuts).toEqual({ a: 'x' });
    });

    it('survives garbage at the top level', () => {
      for (const junk of [null, 42, 'x', [], true]) {
        expect(resolveSettings(junk, junk, junk)).toEqual(DEFAULT_SETTINGS);
      }
    });
  });
});

describe('memory settings', () => {
  it('defaults to automatic and clamps the render cache size', () => {
    expect(resolveSettings().memory.renderCacheMB).toBe(0);
    expect(resolveSettings({ memory: { renderCacheMB: 99999 } }).memory.renderCacheMB).toBe(2048);
    expect(resolveSettings({ memory: { renderCacheMB: 80.6 } }).memory.renderCacheMB).toBe(81);
  });
});

describe('override levels', () => {
  it('apply above the book level', () => {
    const s = resolveSettings(
      { theme: { preset: 'sepia' } },
      undefined,
      { theme: { preset: 'dusk' } },
      {
        theme: { preset: 'night' },
      },
    );
    expect(s.theme.preset).toBe('night');
  });
});

describe('mergePatch / unsetPath', () => {
  it('deep-merges objects and replaces arrays and leaves', () => {
    const level = {
      theme: { preset: 'sepia', warmFilter: { intensity: 0.2 } },
      ink: { penPresets: [1] },
    };
    const out = mergePatch(level, {
      theme: { warmFilter: { intensity: 0.4 } },
      ink: { penPresets: [2, 3] },
    });
    expect(out).toEqual({
      theme: { preset: 'sepia', warmFilter: { intensity: 0.4 } },
      ink: { penPresets: [2, 3] },
    });
    expect(level.theme.warmFilter.intensity).toBe(0.2); // not mutated
  });

  it('keeps keys it does not know (written by a newer version)', () => {
    expect(mergePatch({ future: { x: 1 } }, { theme: { preset: 'night' } })).toEqual({
      future: { x: 1 },
      theme: { preset: 'night' },
    });
  });

  it('starts from nothing for missing or junk levels', () => {
    expect(mergePatch(undefined, { a: 1 })).toEqual({ a: 1 });
    expect(mergePatch(42, { a: 1 })).toEqual({ a: 1 });
    expect(mergePatch({ a: 1 }, null)).toEqual({ a: 1 });
  });

  it('unsets a path and prunes empty parents', () => {
    const level = { theme: { originalColors: true }, page: { gap: 4, zoom: 'fit-page' } };
    expect(unsetPath(level, 'theme.originalColors')).toEqual({
      page: { gap: 4, zoom: 'fit-page' },
    });
    expect(unsetPath(level, 'page.gap')).toEqual({
      theme: { originalColors: true },
      page: { zoom: 'fit-page' },
    });
    expect(unsetPath(level, 'nope.x')).toEqual(level);
    expect(unsetPath(undefined, 'a')).toEqual({});
  });
});

describe('page.manualCrop', () => {
  it('defaults to the whole page and accepts a sensible crop', () => {
    expect(resolveSettings().page.manualCrop).toEqual([0, 0, 1, 1]);
    expect(
      resolveSettings({ page: { manualCrop: [0.1, 0.05, 0.9, 0.95] } }).page.manualCrop,
    ).toEqual([0.1, 0.05, 0.9, 0.95]);
  });

  it('clamps to the page and rejects degenerate or malformed crops', () => {
    expect(resolveSettings({ page: { manualCrop: [-0.2, 0, 1.4, 1] } }).page.manualCrop).toEqual([
      0, 0, 1, 1,
    ]);
    for (const bad of [
      [0.5, 0.5, 0.55, 0.9],
      [0.9, 0, 0.1, 1],
      [0, 0, 1],
      'all',
      [0, 0, 1, Number.NaN],
    ]) {
      expect(resolveSettings({ page: { manualCrop: bad } }).page.manualCrop).toEqual([0, 0, 1, 1]);
    }
  });
});

describe('tablet comfort settings (T2.2.4)', () => {
  it('defaults: screen kept on for 10 idle minutes, rotation follows the device', () => {
    expect(resolveSettings().ui.keepScreenOnMinutes).toBe(10);
    expect(resolveSettings().ui.orientation).toBe('auto');
  });

  it('clamps minutes to whole 0–120 and rejects unknown orientations', () => {
    const s = resolveSettings({
      ui: { keepScreenOnMinutes: 500, orientation: 'sideways' as 'auto' },
    });
    expect(s.ui.keepScreenOnMinutes).toBe(120);
    expect(s.ui.orientation).toBe('auto');
    expect(resolveSettings({ ui: { keepScreenOnMinutes: 2.6 } }).ui.keepScreenOnMinutes).toBe(3);
    expect(resolveSettings({ ui: { orientation: 'landscape' } }).ui.orientation).toBe('landscape');
  });
});

describe('motion (T2.8.2)', () => {
  it('defaults to full motion; stored settings without the key still resolve', () => {
    expect(resolveSettings().ui.motion).toBe('full');
    expect(resolveSettings({ ui: { scale: 1.2 } }).ui.motion).toBe('full');
  });

  it('accepts fast and rejects unknown values', () => {
    expect(resolveSettings({ ui: { motion: 'fast' } }).ui.motion).toBe('fast');
    expect(resolveSettings({ ui: { motion: 'slow' as 'fast' } }).ui.motion).toBe('full');
  });
});

describe('equation link hint (T2.2.10)', () => {
  it('defaults to a hint when the page settles, and rejects unknown values', () => {
    expect(resolveSettings().equations.linkHint).toBe('settle');
    expect(resolveSettings({ equations: { linkHint: 'always' } }).equations.linkHint).toBe(
      'always',
    );
    expect(resolveSettings({ equations: { linkHint: 'blink' as 'off' } }).equations.linkHint).toBe(
      'settle',
    );
  });
});
