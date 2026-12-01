import { themeCssVars, type Theme, type UiSettings } from '@reader/core';

/**
 * Switches the whole UI by rewriting CSS variables on the root element: one style recalc, no
 * React re-render of the tree (theme-switch budget, §10.2: ≤ 200 ms).
 */
export function applyTheme(root: HTMLElement, theme: Theme): void {
  for (const [name, value] of Object.entries(themeCssVars(theme))) {
    root.style.setProperty(name, value);
  }
  root.dataset.theme = theme.id;
  root.dataset.themeDark = String(theme.dark);
}

/** UI scale, density, reduce-motion and Fast mode, read by styles/tokens.css. */
export function applyUiSettings(root: HTMLElement, ui: UiSettings): void {
  root.style.setProperty('--ui-scale', String(ui.scale));
  root.dataset.density = ui.density;
  root.dataset.reduceMotion = ui.reduceMotion;
  root.dataset.motion = ui.motion;
}

/** Warm filter (0–0.5) and extra dim (0–0.8) overlay strengths. */
export function applyComfortOverlays(root: HTMLElement, warm: number, dim: number): void {
  root.style.setProperty('--warm-filter-opacity', String(warm));
  root.style.setProperty('--dim-opacity', String(dim));
  // Off overlays are display:none: a full-screen blend layer costs compositing on every frame.
  root.dataset.warmFilter = warm > 0 ? 'on' : 'off';
  root.dataset.extraDim = dim > 0 ? 'on' : 'off';
}
