/**
 * Reading themes as data (PLAN.md §10.1). reader-ui turns a `Theme` into CSS variables; PDF.js
 * gets `page.background/foreground` as `pageColors`. Ink and markers store *slots* (0–3, 0–5),
 * never colors, so switching themes recolors them.
 */

export const THEME_PRESET_IDS = ['paper', 'sepia', 'dusk', 'night'] as const;
export type ThemePresetId = (typeof THEME_PRESET_IDS)[number];

export const INK_SLOTS = 4;
export const MARKER_SLOTS = 6;

export interface Theme {
  id: ThemePresetId | 'custom';
  name: string;
  /** Dark themes blend highlighter with `screen` instead of `multiply` (§10.1). */
  dark: boolean;
  page: { background: string; foreground: string };
  ui: {
    background: string;
    surface: string;
    text: string;
    textMuted: string;
    border: string;
    accent: string;
    /** Text drawn on top of `accent`. */
    onAccent: string;
    focus: string;
    /** Error messages (T2.8.1): a red tone readable on `background` and `surface`. */
    danger: string;
  };
  ink: readonly [string, string, string, string];
  highlight: readonly [string, string, string, string];
  marker: readonly [string, string, string, string, string, string];
}

// Marker chips sit on UI surfaces; light and dark themes need different lightness to stay visible.
const MARKERS_LIGHT = ['#b5473f', '#b86a1f', '#8f7414', '#3f8550', '#3a6f9e', '#7d52a3'] as const;
const MARKERS_DARK = ['#d9776f', '#e09a55', '#d6b850', '#7db88a', '#7aa9d6', '#b08fd0'] as const;

export const THEME_PRESETS: Readonly<Record<ThemePresetId, Theme>> = {
  paper: {
    id: 'paper',
    name: 'Paper',
    dark: false,
    page: { background: '#faf8f3', foreground: '#1f1f1f' },
    ui: {
      background: '#efece4',
      surface: '#f7f5ef',
      text: '#2a2926',
      textMuted: '#625e56',
      border: '#d9d4c7',
      accent: '#3e6c8c',
      onAccent: '#faf8f3',
      focus: '#3e6c8c',
      danger: '#a8372f',
    },
    ink: ['#1f1f1f', '#b23a3a', '#2f5f9e', '#2e7d4f'],
    // Highlighters multiply on light pages, so they can be fairly saturated.
    highlight: ['#f2d55c', '#a6dcb0', '#9fcdf2', '#f2b0c2'],
    marker: MARKERS_LIGHT,
  },
  sepia: {
    id: 'sepia',
    name: 'Sepia',
    dark: false,
    page: { background: '#f4ecd8', foreground: '#4a3b2a' },
    ui: {
      background: '#eadfc6',
      surface: '#f1e7d0',
      text: '#4a3b2a',
      textMuted: '#6d5b45',
      border: '#d6c7a6',
      accent: '#8c5a2b',
      onAccent: '#f4ecd8',
      focus: '#8c5a2b',
      danger: '#9b3324',
    },
    ink: ['#3b2e20', '#a63d2f', '#2f5b8a', '#3d6e3a'],
    highlight: ['#ebc85a', '#a9d29b', '#a3c8de', '#e9adb2'],
    marker: MARKERS_LIGHT,
  },
  dusk: {
    id: 'dusk',
    name: 'Dusk',
    dark: true,
    page: { background: '#2b2a27', foreground: '#dcd6c8' },
    ui: {
      background: '#232220',
      surface: '#302f2b',
      text: '#dcd6c8',
      textMuted: '#a39d8f',
      border: '#45433d',
      accent: '#8fb3c9',
      onAccent: '#1f1e1c',
      focus: '#8fb3c9',
      danger: '#e58f82',
    },
    ink: ['#dcd6c8', '#e08a7e', '#8fb8e8', '#93c99a'],
    // Highlighters use `screen` on dark pages: dark, muted tones brighten the area only gently.
    highlight: ['#6b5a1e', '#2f5a38', '#2b4c66', '#6a3348'],
    marker: MARKERS_DARK,
  },
  night: {
    id: 'night',
    name: 'Night',
    dark: true,
    page: { background: '#1a1a1a', foreground: '#c8c4ba' },
    ui: {
      background: '#141414',
      surface: '#222222',
      text: '#c8c4ba',
      textMuted: '#8f8b82',
      border: '#333333',
      accent: '#7fa6bf',
      onAccent: '#141414',
      focus: '#7fa6bf',
      danger: '#dd8478',
    },
    ink: ['#c8c4ba', '#d98073', '#86addb', '#8bbf92'],
    highlight: ['#5e4f1a', '#29502f', '#24425a', '#5c2c3e'],
    marker: MARKERS_DARK,
  },
};

export function isThemePresetId(value: unknown): value is ThemePresetId {
  return typeof value === 'string' && (THEME_PRESET_IDS as readonly string[]).includes(value);
}
