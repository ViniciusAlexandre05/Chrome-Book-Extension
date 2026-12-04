import { THEME_PRESET_IDS } from '../theme/presets.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import type { Settings } from './types.ts';

/**
 * Every option of the settings screen (§10.3, T1.7.1), declared once: where it lives, how it's
 * edited, and at which levels. The screen is drawn from this list; a test checks it against the
 * defaults and the validation rules, so the screen can't drift from the settings model.
 */
export type SettingSection =
  | 'Theme'
  | 'Page layout'
  | 'Page image'
  | 'Equations'
  | 'Ink'
  | 'Markers'
  | 'Interface'
  | 'Gestures'
  | 'Memory';

export const SETTING_SECTIONS: readonly SettingSection[] = [
  'Theme',
  'Page layout',
  'Page image',
  'Equations',
  'Ink',
  'Markers',
  'Interface',
  'Gestures',
  'Memory',
];

export type SettingControl =
  | { kind: 'choice'; options: readonly { value: string; label: string }[] }
  | {
      kind: 'range';
      min: number;
      max: number;
      step: number;
      unit: 'percent' | 'px' | 'ms' | 'x' | 'min' | 'MB' | '';
    }
  | { kind: 'toggle' }
  | { kind: 'color' }
  | { kind: 'time' }
  | { kind: 'key' }
  | { kind: 'number'; min: number; max: number };

/** Where a setting can be changed: for every book, or also for the open book only. */
export type SettingScopes = 'global' | 'global-and-book';

export interface SettingField {
  path: string;
  section: SettingSection;
  label: string;
  hint?: string;
  control: SettingControl;
  scopes: SettingScopes;
  /** Shown only when this other setting has this value (e.g. custom colors with 'custom'). */
  when?: { path: string; equals: unknown };
  /** Needs a host feature (rotation lock). */
  requires?: 'orientation';
}

const choice = (...options: [string, string][]): SettingControl => ({
  kind: 'choice',
  options: options.map(([value, label]) => ({ value, label })),
});

const PRESETS: [string, string][] = THEME_PRESET_IDS.map((id) => [
  id,
  id.charAt(0).toUpperCase() + id.slice(1),
]);

const GESTURE_CHOICES: [string, string][] = [
  ['none', 'Nothing'],
  ['undo', 'Undo ink'],
  ['redo', 'Redo ink'],
  ['return', 'Return (↩)'],
  ['toggle-focus-mode', 'Focus mode on or off'],
];

export const SETTINGS_CATALOG: readonly SettingField[] = [
  // ---- Theme ----
  {
    path: 'theme.preset',
    section: 'Theme',
    label: 'Theme',
    control: choice(...PRESETS, ['custom', 'Custom']),
    scopes: 'global-and-book',
  },
  {
    path: 'theme.custom.pageBackground',
    section: 'Theme',
    label: 'Page background',
    control: { kind: 'color' },
    scopes: 'global-and-book',
    when: { path: 'theme.preset', equals: 'custom' },
  },
  {
    path: 'theme.custom.pageText',
    section: 'Theme',
    label: 'Page text',
    control: { kind: 'color' },
    scopes: 'global-and-book',
    when: { path: 'theme.preset', equals: 'custom' },
  },
  {
    path: 'theme.custom.uiBackground',
    section: 'Theme',
    label: 'Interface background',
    control: { kind: 'color' },
    scopes: 'global-and-book',
    when: { path: 'theme.preset', equals: 'custom' },
  },
  {
    path: 'theme.custom.accent',
    section: 'Theme',
    label: 'Accent',
    control: { kind: 'color' },
    scopes: 'global-and-book',
    when: { path: 'theme.preset', equals: 'custom' },
  },
  {
    path: 'theme.followSystem',
    section: 'Theme',
    label: 'Follow the system’s light and dark',
    control: { kind: 'toggle' },
    scopes: 'global',
  },
  {
    path: 'theme.lightPreset',
    section: 'Theme',
    label: 'Light theme',
    control: choice(...PRESETS),
    scopes: 'global',
    when: { path: 'theme.followSystem', equals: true },
  },
  {
    path: 'theme.darkPreset',
    section: 'Theme',
    label: 'Dark theme',
    control: choice(...PRESETS),
    scopes: 'global',
  },
  {
    path: 'theme.darkSchedule.enabled',
    section: 'Theme',
    label: 'Dark theme on a schedule',
    control: { kind: 'toggle' },
    scopes: 'global',
  },
  {
    path: 'theme.darkSchedule.from',
    section: 'Theme',
    label: 'Dark from',
    control: { kind: 'time' },
    scopes: 'global',
    when: { path: 'theme.darkSchedule.enabled', equals: true },
  },
  {
    path: 'theme.darkSchedule.to',
    section: 'Theme',
    label: 'Dark until',
    control: { kind: 'time' },
    scopes: 'global',
    when: { path: 'theme.darkSchedule.enabled', equals: true },
  },
  {
    path: 'theme.warmFilter.intensity',
    section: 'Theme',
    label: 'Warm filter',
    control: { kind: 'range', min: 0, max: 0.5, step: 0.05, unit: 'percent' },
    scopes: 'global',
  },
  {
    path: 'theme.warmFilter.schedule.enabled',
    section: 'Theme',
    label: 'Warm filter on a schedule',
    control: { kind: 'toggle' },
    scopes: 'global',
  },
  {
    path: 'theme.warmFilter.schedule.from',
    section: 'Theme',
    label: 'Warm from',
    control: { kind: 'time' },
    scopes: 'global',
    when: { path: 'theme.warmFilter.schedule.enabled', equals: true },
  },
  {
    path: 'theme.warmFilter.schedule.to',
    section: 'Theme',
    label: 'Warm until',
    control: { kind: 'time' },
    scopes: 'global',
    when: { path: 'theme.warmFilter.schedule.enabled', equals: true },
  },
  {
    path: 'theme.extraDim',
    section: 'Theme',
    label: 'Extra dim',
    control: { kind: 'range', min: 0, max: 0.8, step: 0.05, unit: 'percent' },
    scopes: 'global',
  },
  {
    path: 'theme.originalColors',
    section: 'Theme',
    label: 'Original page colors',
    hint: 'Show pages as printed, without the theme',
    control: { kind: 'toggle' },
    scopes: 'global-and-book',
  },

  // ---- Page layout ----
  {
    path: 'page.layout',
    section: 'Page layout',
    label: 'Moving through pages',
    control: choice(
      ['continuous', 'Continuous scroll'],
      ['single', 'One page at a time'],
      ['horizontal', 'Turn pages sideways'],
    ),
    scopes: 'global-and-book',
  },
  {
    path: 'page.spread',
    section: 'Page layout',
    label: 'Pages',
    control: choice(
      ['none', 'One page'],
      ['spread', 'Two pages side by side'],
      ['spread-cover', 'Two pages, cover alone'],
    ),
    scopes: 'global-and-book',
  },
  {
    path: 'page.gap',
    section: 'Page layout',
    label: 'Gap between pages',
    control: { kind: 'range', min: 0, max: 64, step: 2, unit: 'px' },
    scopes: 'global-and-book',
  },
  {
    path: 'page.trimMargins',
    section: 'Page layout',
    label: 'Trim margins',
    control: choice(['off', 'Off'], ['auto', 'Automatic'], ['manual', 'Manual']),
    scopes: 'global-and-book',
  },
  {
    path: 'page.zoom',
    section: 'Page layout',
    label: 'Zoom on open',
    control: choice(
      ['fit-width', 'Fit width'],
      ['fit-page', 'Fit page'],
      ['remembered', 'Where I left it'],
    ),
    scopes: 'global-and-book',
  },
  {
    path: 'page.firstPrintedPage',
    section: 'Page layout',
    label: 'PDF page of printed page 1',
    hint: '0 = found automatically',
    control: { kind: 'number', min: 0, max: 100000 },
    scopes: 'global-and-book',
  },

  // ---- Page image ----
  {
    path: 'page.brightness',
    section: 'Page image',
    label: 'Brightness',
    control: { kind: 'range', min: 0.5, max: 1.5, step: 0.05, unit: 'x' },
    scopes: 'global-and-book',
  },
  {
    path: 'page.contrast',
    section: 'Page image',
    label: 'Contrast',
    control: { kind: 'range', min: 0.5, max: 2, step: 0.05, unit: 'x' },
    scopes: 'global-and-book',
  },
  {
    path: 'page.gamma',
    section: 'Page image',
    label: 'Darken text',
    control: { kind: 'range', min: 0.5, max: 2.5, step: 0.05, unit: 'x' },
    scopes: 'global-and-book',
  },
  {
    path: 'page.sharpen',
    section: 'Page image',
    label: 'Sharpen',
    control: { kind: 'range', min: 0, max: 1, step: 0.05, unit: 'percent' },
    scopes: 'global-and-book',
  },

  // ---- Equations ----
  {
    path: 'equations.hoverDelayMs',
    section: 'Equations',
    label: 'Hover preview delay',
    control: { kind: 'range', min: 0, max: 2000, step: 50, unit: 'ms' },
    scopes: 'global-and-book',
  },
  {
    path: 'equations.display',
    section: 'Equations',
    label: 'Open equations in',
    control: choice(['popup', 'A floating window'], ['side-panel', 'A side panel']),
    scopes: 'global-and-book',
  },
  {
    path: 'equations.windowWidth',
    section: 'Equations',
    label: 'Window width',
    control: { kind: 'range', min: 200, max: 1600, step: 20, unit: 'px' },
    scopes: 'global-and-book',
  },
  {
    path: 'equations.windowHeight',
    section: 'Equations',
    label: 'Window height',
    control: { kind: 'range', min: 100, max: 1200, step: 20, unit: 'px' },
    scopes: 'global-and-book',
  },
  {
    path: 'equations.maxPinnedWindows',
    section: 'Equations',
    label: 'Pinned windows before the oldest closes',
    control: { kind: 'range', min: 1, max: 12, step: 1, unit: '' },
    scopes: 'global-and-book',
  },
  {
    path: 'equations.linkHint',
    section: 'Equations',
    label: 'Show equation links',
    control: choice(['off', 'Never'], ['settle', 'When scrolling stops'], ['always', 'Always']),
    scopes: 'global-and-book',
  },

  // ---- Ink ----
  {
    path: 'ink.pressureCurve',
    section: 'Ink',
    label: 'Pen pressure',
    hint: 'Lower: thicker with light pressure',
    control: { kind: 'range', min: 0.3, max: 3, step: 0.1, unit: 'x' },
    scopes: 'global',
  },
  {
    path: 'ink.toolbarSide',
    section: 'Ink',
    label: 'Ink toolbar side',
    control: choice(['right', 'Right (right-handed)'], ['left', 'Left (left-handed)']),
    scopes: 'global',
  },
  {
    path: 'ink.drawToggleKey',
    section: 'Ink',
    label: 'Draw with the mouse: key',
    control: { kind: 'key' },
    scopes: 'global',
  },

  // ---- Markers ----
  {
    path: 'markers.bar',
    section: 'Markers',
    label: 'Marker bar',
    control: choice(['always', 'Always shown'], ['auto-hide', 'Hide when not in use']),
    scopes: 'global-and-book',
  },

  // ---- Interface ----
  {
    path: 'ui.scale',
    section: 'Interface',
    label: 'Interface size',
    control: { kind: 'range', min: 0.9, max: 1.5, step: 0.1, unit: 'percent' },
    scopes: 'global',
  },
  {
    path: 'ui.density',
    section: 'Interface',
    label: 'Controls',
    control: choice(['comfortable', 'Comfortable'], ['compact', 'Compact']),
    scopes: 'global',
  },
  {
    path: 'ui.focusMode',
    section: 'Interface',
    label: 'Focus mode: hide the toolbars while reading',
    control: { kind: 'toggle' },
    scopes: 'global',
  },
  {
    path: 'ui.focusModeDelayMs',
    section: 'Interface',
    label: 'Hide toolbars after',
    control: { kind: 'range', min: 500, max: 10000, step: 500, unit: 'ms' },
    scopes: 'global',
    when: { path: 'ui.focusMode', equals: true },
  },
  {
    path: 'ui.reduceMotion',
    section: 'Interface',
    label: 'Reduce motion',
    control: choice(['system', 'As the system'], ['on', 'On'], ['off', 'Off']),
    scopes: 'global',
  },
  {
    path: 'ui.motion',
    section: 'Interface',
    label: 'Transitions',
    control: choice(['full', 'Smooth'], ['fast', 'Fast (none)']),
    scopes: 'global',
  },
  {
    path: 'ui.breakReminder',
    section: 'Interface',
    label: '20-20-20 reminder',
    hint: 'A break for your eyes every 20 minutes',
    control: { kind: 'toggle' },
    scopes: 'global',
  },
  {
    path: 'ui.keepScreenOnMinutes',
    section: 'Interface',
    label: 'Keep the screen on while reading',
    hint: '0 = the system’s timeout',
    control: { kind: 'range', min: 0, max: 120, step: 5, unit: 'min' },
    scopes: 'global',
  },
  {
    path: 'ui.orientation',
    section: 'Interface',
    label: 'Rotation',
    control: choice(
      ['auto', 'Follow the device'],
      ['portrait', 'Portrait'],
      ['landscape', 'Landscape'],
    ),
    scopes: 'global',
    requires: 'orientation',
  },

  // ---- Gestures (tablet, T2.2.11) ----
  {
    path: 'input.gestures.twoFingerTap',
    section: 'Gestures',
    label: 'Two-finger tap',
    control: choice(...GESTURE_CHOICES),
    scopes: 'global',
  },
  {
    path: 'input.gestures.threeFingerTap',
    section: 'Gestures',
    label: 'Three-finger tap',
    control: choice(...GESTURE_CHOICES),
    scopes: 'global',
  },

  // ---- Memory ----
  {
    path: 'memory.renderCacheMB',
    section: 'Memory',
    label: 'Page image memory',
    hint: '0 = automatic for this device',
    control: { kind: 'range', min: 0, max: 1000, step: 10, unit: 'MB' },
    scopes: 'global',
  },
];

/**
 * Settings deliberately not on the screen, and why (the test requires every setting to be on
 * the screen or here).
 */
export const NOT_ON_SETTINGS_SCREEN: Readonly<Record<string, string>> = {
  'page.manualCrop': 'set by dragging the crop edges (Trim editor)',
  'ink.penPresets': 'set from the ink toolbar',
  'ink.highlighterPresets': 'set from the ink toolbar',
  'input.shortcuts': 'the keyboard shortcuts list (?)',
};

/** The value at a dotted path (`page.gap`) of a settings object. */
export function settingAt(settings: Settings | Record<string, unknown>, path: string): unknown {
  let v: unknown = settings;
  for (const k of path.split('.')) {
    if (typeof v !== 'object' || v === null) return undefined;
    v = (v as Record<string, unknown>)[k];
  }
  return v;
}

/** A patch setting one path: `patchAt('page.gap', 8)` → `{ page: { gap: 8 } }`. */
export function patchAt(path: string, value: unknown): Record<string, unknown> {
  return path
    .split('.')
    .reverse()
    .reduce<unknown>((inner, key) => ({ [key]: inner }), value) as Record<string, unknown>;
}

/** Whether a level (a partial settings object) sets this path itself. */
export function levelSets(level: unknown, path: string): boolean {
  let v: unknown = level;
  for (const k of path.split('.')) {
    if (typeof v !== 'object' || v === null || !(k in v)) return false;
    v = (v as Record<string, unknown>)[k];
  }
  return true;
}

/** Every leaf path of the default settings (arrays are leaves). */
export function settingLeaves(obj: unknown = DEFAULT_SETTINGS, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return [prefix];
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (p === 'input.shortcuts')
      out.push(p); // an open map: one entry
    else out.push(...settingLeaves(v, p));
  }
  return out;
}
