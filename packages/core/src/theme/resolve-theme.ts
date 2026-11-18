import type { ClockTime, ThemeSettings, TimeWindow } from '../settings/types.ts';
import { contrast, luminance } from './color.ts';
import { THEME_PRESETS, type Theme, type ThemePresetId } from './presets.ts';

/** What the host tells us about the environment; passed in so this stays pure and testable. */
export interface ThemeEnv {
  systemDark: boolean;
  /** Local time as minutes since midnight. */
  minutesOfDay: number;
}

export function parseClock(time: ClockTime): number {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** `from` inclusive, `to` exclusive; windows may wrap past midnight (20:00–07:00). */
export function inTimeWindow(window: TimeWindow, minutesOfDay: number): boolean {
  if (!window.enabled) return false;
  const from = parseClock(window.from);
  const to = parseClock(window.to);
  if (from === to) return true; // a full day
  return from < to
    ? minutesOfDay >= from && minutesOfDay < to
    : minutesOfDay >= from || minutesOfDay < to;
}

/** Which theme applies right now: system following beats the schedule, which beats `preset`. */
export function activeThemeId(s: ThemeSettings, env: ThemeEnv): ThemePresetId | 'custom' {
  if (s.followSystem) return env.systemDark ? s.darkPreset : s.lightPreset;
  if (inTimeWindow(s.darkSchedule, env.minutesOfDay)) return s.darkPreset;
  return s.preset;
}

/** A full theme from the four custom base colors, filling the rest from the nearest preset. */
export function customTheme(custom: ThemeSettings['custom']): Theme {
  const dark = luminance(custom.uiBackground) < 0.2;
  const base = THEME_PRESETS[dark ? 'night' : 'paper'];
  const onAccent =
    contrast(custom.accent, base.ui.background) >= contrast(custom.accent, base.ui.text)
      ? base.ui.background
      : base.ui.text;
  return {
    ...base,
    id: 'custom',
    name: 'Custom',
    dark,
    page: { background: custom.pageBackground, foreground: custom.pageText },
    ui: {
      ...base.ui,
      background: custom.uiBackground,
      surface: custom.pageBackground,
      text: custom.pageText,
      accent: custom.accent,
      focus: custom.accent,
      onAccent,
    },
  };
}

export function resolveTheme(s: ThemeSettings, env: ThemeEnv): Theme {
  const id = activeThemeId(s, env);
  return id === 'custom' ? customTheme(s.custom) : THEME_PRESETS[id];
}

/** Warm filter strength right now: always on when unscheduled, else only inside its window. */
export function warmFilterIntensity(s: ThemeSettings, minutesOfDay: number): number {
  const { intensity, schedule } = s.warmFilter;
  if (!schedule.enabled) return intensity;
  return inTimeWindow(schedule, minutesOfDay) ? intensity : 0;
}

/**
 * PDF.js `pageColors` for the page renderer, or null for the book's own colors. Recoloring happens
 * while PDF.js draws, so dark themes cost no extra pixel work (§10.1).
 */
export function pdfPageColors(
  theme: Theme,
  originalColors: boolean,
): { background: string; foreground: string } | null {
  return originalColors ? null : { ...theme.page };
}

/** CSS custom properties for a theme; reader-ui sets them on `:root` (styles/tokens.css names). */
export function themeCssVars(theme: Theme): Record<string, string> {
  const vars: Record<string, string> = {
    '--color-page-bg': theme.page.background,
    '--color-page-fg': theme.page.foreground,
    '--color-ui-bg': theme.ui.background,
    '--color-surface': theme.ui.surface,
    '--color-text': theme.ui.text,
    '--color-text-muted': theme.ui.textMuted,
    '--color-border': theme.ui.border,
    '--color-accent': theme.ui.accent,
    '--color-on-accent': theme.ui.onAccent,
    '--color-focus': theme.ui.focus,
    '--highlight-blend': theme.dark ? 'screen' : 'multiply',
    'color-scheme': theme.dark ? 'dark' : 'light',
  };
  theme.ink.forEach((c, i) => (vars[`--color-ink-${i + 1}`] = c));
  theme.highlight.forEach((c, i) => (vars[`--color-highlight-${i + 1}`] = c));
  theme.marker.forEach((c, i) => (vars[`--color-marker-${i + 1}`] = c));
  return vars;
}
