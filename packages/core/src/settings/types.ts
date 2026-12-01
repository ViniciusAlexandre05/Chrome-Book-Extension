/**
 * Settings (PLAN.md §10.3). Stored as one partial record per level (global → folder → book);
 * `resolveSettings` merges them over the defaults, the more specific level winning.
 */
import type { OrientationLock } from '../platform.ts';
import type { ThemePresetId } from '../theme/presets.ts';

/** `HH:MM`, 24-hour, local time. */
export type ClockTime = string;

export interface TimeWindow {
  enabled: boolean;
  from: ClockTime;
  to: ClockTime;
}

export interface ThemeSettings {
  preset: ThemePresetId | 'custom';
  /** Base colors of the custom theme; everything else derives from the nearest preset. */
  custom: { pageBackground: string; pageText: string; uiBackground: string; accent: string };
  /** Follow the system light/dark setting, using `lightPreset` / `darkPreset`. */
  followSystem: boolean;
  lightPreset: ThemePresetId;
  darkPreset: ThemePresetId;
  /** Use `darkPreset` inside this window (e.g. 20:00–07:00). Ignored when following the system. */
  darkSchedule: TimeWindow;
  /** Amber overlay, 0–0.5 (§10.1). */
  warmFilter: { intensity: number; schedule: TimeWindow };
  /** Extra dim overlay opacity, 0–0.8. */
  extraDim: number;
  /** Per-book: render pages in their own colors (no `pageColors`). */
  originalColors: boolean;
}

export interface PageSettings {
  layout: 'continuous' | 'horizontal' | 'single';
  spread: 'none' | 'spread' | 'spread-cover';
  /** Gap between pages in CSS px at 100% zoom, 0–64. */
  gap: number;
  trimMargins: 'off' | 'auto' | 'manual';
  /** Manual trim (T1.1.7b): `[x0, y0, x1, y1]` fractions of the page, same for every page. */
  manualCrop: [number, number, number, number];
  zoom: 'fit-width' | 'fit-page' | 'remembered';
  /** Page image adjustments, applied in the render pass. 1 = unchanged. */
  brightness: number;
  contrast: number;
  gamma: number;
  /** Sharpening for soft scans, 0 (off) to 1. */
  sharpen: number;
  /** PDF page number (1-based) of printed page 1 for this book; 0 = automatic (T2.2.7). */
  firstPrintedPage: number;
}

export interface EquationSettings {
  /** Hover preview delay, 0–2000 ms (§13.2 default 300). */
  hoverDelayMs: number;
  display: 'popup' | 'side-panel';
  /** Default window size in CSS px. */
  windowWidth: number;
  windowHeight: number;
  /** Pinned windows kept open before the oldest closes, 1–12. */
  maxPinnedWindows: number;
  /**
   * Showing which references are links (T2.2.10): a brief soft tint when the page stops moving
   * ('settle'), a faint underline all the time ('always'), or nothing ('off').
   */
  linkHint: 'off' | 'settle' | 'always';
}

export interface InkPreset {
  /** Palette slot 0–3, resolved through the theme. */
  slot: number;
  /** Width in PDF points. */
  width: number;
}

export interface InkSettings {
  penPresets: InkPreset[];
  highlighterPresets: InkPreset[];
  /** Exponent applied to pressure: < 1 softer, > 1 firmer, 0.3–3. */
  pressureCurve: number;
  toolbarSide: 'left' | 'right';
  /** PC: key that toggles the mouse between scroll/select and drawing. */
  drawToggleKey: string;
}

export interface MarkerSettings {
  bar: 'always' | 'auto-hide';
}

export interface UiSettings {
  /** UI font scale, 0.9–1.5. */
  scale: number;
  density: 'comfortable' | 'compact';
  focusMode: boolean;
  /** Toolbars hide after this much idle time in focus mode, 500–10000 ms. */
  focusModeDelayMs: number;
  reduceMotion: 'system' | 'on' | 'off';
  /**
   * Transitions (T2.8.2): 'fast' turns every transition and animation off, so everything appears
   * at once. Reduce-motion (system or app) implies fast.
   */
  motion: 'full' | 'fast';
  /** Optional 20-20-20 nudge, off by default (§10.1). */
  breakReminder: boolean;
  /**
   * Keep the screen on while a book is open (§10.1, T2.2.4), until this many minutes pass with
   * no input; 0 = off (the system timeout applies), 1–120.
   */
  keepScreenOnMinutes: number;
  /** Rotation lock (T2.2.4); only hosts with `Platform.setOrientation` apply it. */
  orientation: OrientationLock;
}

export type GestureAction = 'none' | 'undo' | 'redo' | 'return' | 'toggle-focus-mode';

export interface InputSettings {
  /** Remapped shortcuts: command id → key combo. Unlisted commands keep their default. */
  shortcuts: Record<string, string>;
  gestures: { twoFingerTap: GestureAction; threeFingerTap: GestureAction };
}

/** Memory use (PLAN.md §4). */
export interface MemorySettings {
  /** Render cache budget in MB; 0 = automatic by device (PC 150 MB, tablet 60 MB). */
  renderCacheMB: number;
}

export interface Settings {
  theme: ThemeSettings;
  page: PageSettings;
  equations: EquationSettings;
  ink: InkSettings;
  markers: MarkerSettings;
  ui: UiSettings;
  input: InputSettings;
  memory: MemorySettings;
}

/** What a level stores: any subset of the settings, at any depth. */
export type SettingsPatch = DeepPartial<Settings>;

export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export type SettingsScope = 'global' | 'folder' | 'book';
