import type { Settings } from './types.ts';

/** Render cache budgets when `memory.renderCacheMB` is 0 (PLAN.md §4). */
export const AUTO_RENDER_CACHE_MB = { desktop: 150, tablet: 60 } as const;

export const DEFAULT_SETTINGS: Settings = {
  theme: {
    preset: 'paper',
    custom: {
      pageBackground: '#faf8f3',
      pageText: '#1f1f1f',
      uiBackground: '#efece4',
      accent: '#3e6c8c',
    },
    followSystem: false,
    lightPreset: 'paper',
    darkPreset: 'night',
    darkSchedule: { enabled: false, from: '20:00', to: '07:00' },
    warmFilter: { intensity: 0, schedule: { enabled: false, from: '20:00', to: '07:00' } },
    extraDim: 0,
    originalColors: false,
  },
  page: {
    layout: 'continuous',
    spread: 'none',
    gap: 12,
    trimMargins: 'off',
    manualCrop: [0, 0, 1, 1],
    zoom: 'fit-width',
    brightness: 1,
    contrast: 1,
    gamma: 1,
    sharpen: 0,
    firstPrintedPage: 0,
  },
  equations: {
    hoverDelayMs: 300,
    display: 'popup',
    windowWidth: 480,
    windowHeight: 200,
    maxPinnedWindows: 6,
    linkHint: 'settle',
  },
  ink: {
    penPresets: [
      { slot: 0, width: 1 },
      { slot: 1, width: 2 },
    ],
    highlighterPresets: [
      { slot: 0, width: 10 },
      { slot: 1, width: 16 },
    ],
    pressureCurve: 1,
    toolbarSide: 'right',
    drawToggleKey: 'd',
  },
  markers: { bar: 'always' },
  ui: {
    scale: 1,
    density: 'comfortable',
    focusMode: false,
    focusModeDelayMs: 2000,
    reduceMotion: 'system',
    motion: 'full',
    breakReminder: false,
    keepScreenOnMinutes: 10,
    orientation: 'auto',
  },
  input: {
    shortcuts: {},
    gestures: { twoFingerTap: 'undo', threeFingerTap: 'return' },
  },
  memory: { renderCacheMB: 0 },
};
