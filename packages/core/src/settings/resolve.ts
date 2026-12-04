import { isHexColor } from '../theme/color.ts';
import { THEME_PRESET_IDS } from '../theme/presets.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import type { InkPreset, Settings } from './types.ts';

/**
 * Validation per leaf path. Levels come from IndexedDB and imported bundles (possibly written by
 * an older or newer version), so nothing is trusted: a value that fails its rule is ignored and
 * the less specific level shows through. Numbers out of range are clamped rather than dropped.
 */
export type SettingRule =
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'range'; min: number; max: number; int?: boolean }
  | { kind: 'color' }
  | { kind: 'time' }
  | { kind: 'key' };

const oneOf = (...values: string[]): SettingRule => ({ kind: 'enum', values });
const range = (min: number, max: number, int = false): SettingRule => ({
  kind: 'range',
  min,
  max,
  int,
});
const GESTURES = oneOf('none', 'undo', 'redo', 'return', 'toggle-focus-mode');

const RULES: Record<string, SettingRule> = {
  'theme.preset': oneOf(...THEME_PRESET_IDS, 'custom'),
  'theme.custom.pageBackground': { kind: 'color' },
  'theme.custom.pageText': { kind: 'color' },
  'theme.custom.uiBackground': { kind: 'color' },
  'theme.custom.accent': { kind: 'color' },
  'theme.lightPreset': oneOf(...THEME_PRESET_IDS),
  'theme.darkPreset': oneOf(...THEME_PRESET_IDS),
  'theme.darkSchedule.from': { kind: 'time' },
  'theme.darkSchedule.to': { kind: 'time' },
  'theme.warmFilter.intensity': range(0, 0.5),
  'theme.warmFilter.schedule.from': { kind: 'time' },
  'theme.warmFilter.schedule.to': { kind: 'time' },
  'theme.extraDim': range(0, 0.8),
  'page.layout': oneOf('continuous', 'horizontal', 'single'),
  'page.spread': oneOf('none', 'spread', 'spread-cover'),
  'page.gap': range(0, 64),
  'page.trimMargins': oneOf('off', 'auto', 'manual'),
  'page.zoom': oneOf('fit-width', 'fit-page', 'remembered'),
  'page.brightness': range(0.5, 1.5),
  'page.contrast': range(0.5, 2),
  'page.gamma': range(0.5, 2.5),
  'page.sharpen': range(0, 1),
  'page.firstPrintedPage': range(0, 100000, true),
  'equations.hoverDelayMs': range(0, 2000, true),
  'equations.display': oneOf('popup', 'side-panel'),
  'equations.windowWidth': range(200, 1600, true),
  'equations.windowHeight': range(100, 1200, true),
  'equations.maxPinnedWindows': range(1, 12, true),
  'equations.linkHint': oneOf('off', 'settle', 'always'),
  'ink.pressureCurve': range(0.3, 3),
  'ink.toolbarSide': oneOf('left', 'right'),
  'ink.drawToggleKey': { kind: 'key' },
  'markers.bar': oneOf('always', 'auto-hide'),
  'ui.scale': range(0.9, 1.5),
  'ui.density': oneOf('comfortable', 'compact'),
  'ui.focusModeDelayMs': range(500, 10000, true),
  'ui.reduceMotion': oneOf('system', 'on', 'off'),
  'ui.motion': oneOf('full', 'fast'),
  'ui.keepScreenOnMinutes': range(0, 120, true),
  'ui.orientation': oneOf('auto', 'portrait', 'landscape'),
  'input.gestures.twoFingerTap': GESTURES,
  'input.gestures.threeFingerTap': GESTURES,
  'memory.renderCacheMB': range(0, 2048, true),
};

/** The validation rule of a leaf setting (the settings screen checks its controls against it). */
export function settingRule(path: string): SettingRule | undefined {
  return RULES[path];
}

/** Every leaf setting with a validation rule. */
export const RULED_SETTING_PATHS: readonly string[] = Object.keys(RULES);

/** Maps whose keys are open-ended (merged per key) rather than a fixed shape. */
const OPEN_MAPS = new Set(['input.shortcuts']);

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function checkLeaf(path: string, fallback: unknown, value: unknown): unknown {
  if (typeof value !== typeof fallback) return fallback;
  const rule = RULES[path];
  if (!rule) return value; // booleans and other unconstrained leaves: the type check suffices
  switch (rule.kind) {
    case 'enum':
      return rule.values.includes(value as string) ? value : fallback;
    case 'range': {
      const n = value as number;
      if (!Number.isFinite(n)) return fallback;
      const clamped = Math.min(rule.max, Math.max(rule.min, n));
      return rule.int ? Math.round(clamped) : clamped;
    }
    case 'color':
      return isHexColor(value as string) ? (value as string).toLowerCase() : fallback;
    case 'time':
      return TIME.test(value as string) ? value : fallback;
    case 'key':
      return (value as string).length > 0 && (value as string).length <= 20 ? value : fallback;
  }
}

/** A crop rectangle in page fractions, reasonable size (≥ 20% each way), else the fallback. */
function manualCrop(fallback: number[], value: unknown): number[] {
  if (!Array.isArray(value) || value.length !== 4) return fallback;
  if (!value.every((v) => typeof v === 'number' && Number.isFinite(v))) return fallback;
  const [x0, y0, x1, y1] = (value as number[]).map((v) => Math.min(1, Math.max(0, v))) as [
    number,
    number,
    number,
    number,
  ];
  return x1 - x0 >= 0.2 && y1 - y0 >= 0.2 ? [x0, y0, x1, y1] : fallback;
}

function inkPresets(fallback: InkPreset[], value: unknown): InkPreset[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 8) return fallback;
  const ok = value.every(
    (p: unknown) =>
      isPlainObject(p) &&
      Number.isInteger(p.slot) &&
      (p.slot as number) >= 0 &&
      (p.slot as number) <= 3 &&
      typeof p.width === 'number' &&
      p.width >= 0.1 &&
      p.width <= 50,
  );
  return ok ? value.map((p: InkPreset) => ({ slot: p.slot, width: p.width })) : fallback;
}

/** Merges one level over `base`, following `base`'s shape. Unknown keys are dropped. */
function mergeLevel(base: unknown, patch: unknown, path: string): unknown {
  if (patch === undefined) return base;
  if (OPEN_MAPS.has(path)) {
    if (!isPlainObject(patch) || !isPlainObject(base)) return base;
    const out: Record<string, unknown> = { ...base };
    for (const [k, v] of Object.entries(patch)) if (typeof v === 'string' && v) out[k] = v;
    return out;
  }
  if (path === 'page.manualCrop') return manualCrop(base as number[], patch);
  if (Array.isArray(base)) return inkPresets(base as InkPreset[], patch);
  if (isPlainObject(base)) {
    if (!isPlainObject(patch)) return base;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(base)) {
      out[k] = mergeLevel(v, patch[k], path ? `${path}.${k}` : k);
    }
    return out;
  }
  return checkLeaf(path, base, patch);
}

/**
 * Effective settings: defaults ← global ← folder ← book. Levels are `unknown` because they come
 * from storage; invalid parts are ignored, never thrown on, so a bad record can't break reading.
 */
export function resolveSettings(
  global?: unknown,
  folder?: unknown,
  book?: unknown,
  ...overrides: unknown[]
): Settings {
  // A fresh copy: unset branches are returned by reference, and callers may mutate the result.
  // (JSON, not structuredClone: core has no DOM/Node lib, and the defaults are plain data.)
  let out: unknown = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  // `overrides`: temporary levels above the book (e.g. a test harness's ?theme=).
  for (const level of [global, folder, book, ...overrides]) out = mergeLevel(out, level, '');
  return out as Settings;
}

/**
 * A stored level with `patch` merged in (deep for objects, whole for arrays and leaves). This is
 * what the settings UI writes; validation happens in `resolveSettings`, never here, so data the
 * current version doesn't understand (from a newer one) is kept, not dropped.
 */
export function mergePatch(level: unknown, patch: unknown): Record<string, unknown> {
  const base: Record<string, unknown> = isPlainObject(level) ? { ...level } : {};
  if (!isPlainObject(patch)) return base;
  for (const [k, v] of Object.entries(patch)) {
    base[k] = isPlainObject(v) && isPlainObject(base[k]) ? mergePatch(base[k], v) : v;
  }
  return base;
}

/** A level without `path` (`'theme.preset'`): the setting falls back to the less specific level. */
export function unsetPath(level: unknown, path: string): Record<string, unknown> {
  const base: Record<string, unknown> = isPlainObject(level) ? { ...level } : {};
  const [head, ...rest] = path.split('.');
  if (!head || !(head in base)) return base;
  const without = (key: string) =>
    Object.fromEntries(Object.entries(base).filter(([k]) => k !== key));
  if (rest.length === 0) return without(head);
  const child = unsetPath(base[head], rest.join('.'));
  return Object.keys(child).length === 0 ? without(head) : { ...base, [head]: child };
}
