import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings/defaults.ts';
import type { ThemeSettings } from '../settings/types.ts';
import { contrast, isHexColor, luminance, parseHex } from './color.ts';
import { THEME_PRESET_IDS, THEME_PRESETS, isThemePresetId, type Theme } from './presets.ts';
import {
  activeThemeId,
  customTheme,
  inTimeWindow,
  pdfPageColors,
  resolveTheme,
  themeCssVars,
  warmFilterIntensity,
} from './resolve-theme.ts';

const base = DEFAULT_SETTINGS.theme;
const theme = (patch: Partial<ThemeSettings>): ThemeSettings => ({ ...base, ...patch });
const at = (h: number, m = 0) => h * 60 + m;

function colorsOf(t: Theme): string[] {
  return [...Object.values(t.page), ...Object.values(t.ui), ...t.ink, ...t.highlight, ...t.marker];
}

describe('color helpers', () => {
  it('parses hex and computes WCAG contrast', () => {
    expect(parseHex('#ff8000')).toEqual([255, 128, 0]);
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#ffffff')).toBeCloseTo(1);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#777777', '#777777')).toBe(1);
  });

  it('rejects anything but #rrggbb', () => {
    expect(isHexColor('#abc')).toBe(false);
    expect(() => parseHex('red')).toThrow();
  });
});

describe('presets (§10.1)', () => {
  it('match the spec table for page colors', () => {
    const spec: Record<string, [string, string]> = {
      paper: ['#faf8f3', '#1f1f1f'],
      sepia: ['#f4ecd8', '#4a3b2a'],
      dusk: ['#2b2a27', '#dcd6c8'],
      night: ['#1a1a1a', '#c8c4ba'],
    };
    for (const id of THEME_PRESET_IDS) {
      const p = THEME_PRESETS[id];
      expect([p.page.background, p.page.foreground]).toEqual(spec[id]);
      expect(p.id).toBe(id);
    }
  });

  describe.each(THEME_PRESET_IDS)('%s', (id) => {
    const t = THEME_PRESETS[id];

    it('uses only valid lowercase #rrggbb colors', () => {
      for (const c of colorsOf(t)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('never uses pure white or pure black (glare on LCDs)', () => {
      for (const c of colorsOf(t)) expect(['#ffffff', '#000000']).not.toContain(c);
    });

    it('keeps body text comfortably readable (≥ 7:1, WCAG AAA)', () => {
      expect(contrast(t.page.foreground, t.page.background)).toBeGreaterThanOrEqual(7);
      expect(contrast(t.ui.text, t.ui.background)).toBeGreaterThanOrEqual(7);
      expect(contrast(t.ui.text, t.ui.surface)).toBeGreaterThanOrEqual(7);
    });

    it('keeps secondary text and controls legible', () => {
      expect(contrast(t.ui.textMuted, t.ui.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.ui.textMuted, t.ui.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.ui.onAccent, t.ui.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.ui.focus, t.ui.background)).toBeGreaterThanOrEqual(3);
    });

    it('keeps ink visible on the page and markers visible on the UI', () => {
      for (const c of t.ink) expect(contrast(c, t.page.background)).toBeGreaterThanOrEqual(3);
      for (const c of t.marker) expect(contrast(c, t.ui.background)).toBeGreaterThanOrEqual(3);
    });

    it('agrees with its luminance about being dark', () => {
      expect(t.dark).toBe(luminance(t.page.background) < 0.2);
    });
  });

  it('isThemePresetId', () => {
    expect(isThemePresetId('night')).toBe(true);
    expect(isThemePresetId('custom')).toBe(false);
    expect(isThemePresetId(3)).toBe(false);
  });
});

describe('inTimeWindow', () => {
  const w = { enabled: true, from: '20:00', to: '07:00' };
  it('handles windows that wrap past midnight', () => {
    expect(inTimeWindow(w, at(19, 59))).toBe(false);
    expect(inTimeWindow(w, at(20))).toBe(true);
    expect(inTimeWindow(w, at(2))).toBe(true);
    expect(inTimeWindow(w, at(7))).toBe(false);
  });
  it('handles same-day windows', () => {
    const day = { enabled: true, from: '09:00', to: '17:30' };
    expect(inTimeWindow(day, at(9))).toBe(true);
    expect(inTimeWindow(day, at(17, 29))).toBe(true);
    expect(inTimeWindow(day, at(17, 30))).toBe(false);
  });
  it('treats from = to as all day, and disabled as never', () => {
    expect(inTimeWindow({ enabled: true, from: '05:00', to: '05:00' }, at(12))).toBe(true);
    expect(inTimeWindow({ ...w, enabled: false }, at(22))).toBe(false);
  });
});

describe('activeThemeId', () => {
  const env = { systemDark: false, minutesOfDay: at(12) };
  it('uses the chosen preset by default', () => {
    expect(activeThemeId(theme({ preset: 'sepia' }), env)).toBe('sepia');
  });
  it('follows the system when asked, ignoring the schedule', () => {
    const s = theme({
      followSystem: true,
      lightPreset: 'sepia',
      darkPreset: 'dusk',
      darkSchedule: { enabled: true, from: '00:00', to: '00:00' },
    });
    expect(activeThemeId(s, env)).toBe('sepia');
    expect(activeThemeId(s, { ...env, systemDark: true })).toBe('dusk');
  });
  it('switches to the dark preset inside the schedule', () => {
    const s = theme({
      preset: 'paper',
      darkSchedule: { enabled: true, from: '20:00', to: '07:00' },
    });
    expect(activeThemeId(s, { ...env, minutesOfDay: at(21) })).toBe('night');
    expect(activeThemeId(s, env)).toBe('paper');
  });
});

describe('resolveTheme / customTheme', () => {
  const env = { systemDark: false, minutesOfDay: at(12) };
  it('returns the preset object', () => {
    expect(resolveTheme(theme({ preset: 'dusk' }), env)).toBe(THEME_PRESETS.dusk);
  });

  it('derives a light custom theme from Paper', () => {
    const t = resolveTheme(
      theme({
        preset: 'custom',
        custom: {
          pageBackground: '#fdf6e3',
          pageText: '#333333',
          uiBackground: '#eee8d5',
          accent: '#268bd2',
        },
      }),
      env,
    );
    expect(t.id).toBe('custom');
    expect(t.dark).toBe(false);
    expect(t.page).toEqual({ background: '#fdf6e3', foreground: '#333333' });
    expect(t.ink).toBe(THEME_PRESETS.paper.ink);
  });

  it('derives a dark custom theme from Night and picks a readable text-on-accent color', () => {
    const t = customTheme({
      pageBackground: '#101820',
      pageText: '#d0d0c8',
      uiBackground: '#0c1218',
      accent: '#e0b050',
    });
    expect(t.dark).toBe(true);
    expect(t.highlight).toBe(THEME_PRESETS.night.highlight);
    expect(contrast(t.ui.onAccent, t.ui.accent)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('warmFilterIntensity', () => {
  it('is constant when unscheduled', () => {
    expect(
      warmFilterIntensity(
        theme({
          warmFilter: { intensity: 0.3, schedule: { enabled: false, from: '20:00', to: '07:00' } },
        }),
        at(12),
      ),
    ).toBe(0.3);
  });
  it('only applies inside its schedule', () => {
    const s = theme({
      warmFilter: { intensity: 0.4, schedule: { enabled: true, from: '20:00', to: '07:00' } },
    });
    expect(warmFilterIntensity(s, at(12))).toBe(0);
    expect(warmFilterIntensity(s, at(23))).toBe(0.4);
  });
});

describe('pdfPageColors', () => {
  it('passes page colors to PDF.js unless the book keeps its own colors', () => {
    expect(pdfPageColors(THEME_PRESETS.night, false)).toEqual({
      background: '#1a1a1a',
      foreground: '#c8c4ba',
    });
    expect(pdfPageColors(THEME_PRESETS.night, true)).toBeNull();
  });
});

describe('themeCssVars', () => {
  it('emits every token, with blend mode by darkness', () => {
    const light = themeCssVars(THEME_PRESETS.paper);
    expect(light['--color-page-bg']).toBe('#faf8f3');
    expect(light['--color-ink-4']).toBe(THEME_PRESETS.paper.ink[3]);
    expect(light['--color-marker-6']).toBe(THEME_PRESETS.paper.marker[5]);
    expect(light['--highlight-blend']).toBe('multiply');
    expect(themeCssVars(THEME_PRESETS.night)['--highlight-blend']).toBe('screen');
    // Same keys for every theme, so switching never leaves a stale variable behind.
    for (const id of THEME_PRESET_IDS) {
      expect(Object.keys(themeCssVars(THEME_PRESETS[id])).sort()).toEqual(
        Object.keys(light).sort(),
      );
    }
  });
});
