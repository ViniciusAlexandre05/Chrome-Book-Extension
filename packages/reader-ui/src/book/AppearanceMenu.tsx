import { useEffect, useId, useRef, useState } from 'react';
import {
  DEFAULT_PAGE_IMAGE,
  THEME_PRESET_IDS,
  THEME_PRESETS,
  type EquationSettings,
  type OrientationLock,
  type PageImageAdjust,
  type ThemePresetId,
  type PageSettings,
  type UiSettings,
} from '@reader/core';
import { useSettings, useSettingsStore } from '../app-context';
import { usePlatform } from '../platform-context';
import { SettingsPanel } from '../settings/SettingsPanel';
import { IconButton } from '../controls/IconButton';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Page-image sliders (§10.1, T2.2.5), per book: a faint scan needs them, a crisp digital PDF
 * doesn't. Ranges match the settings validation.
 */
const PAGE_IMAGE_SLIDERS: {
  key: keyof PageImageAdjust;
  label: string;
  min: number;
  max: number;
  text: (v: number) => string;
}[] = [
  { key: 'gamma', label: 'Darken text', min: 1, max: 2.5, text: (v) => `${v.toFixed(2)}×` },
  { key: 'contrast', label: 'Contrast', min: 0.5, max: 2, text: pct },
  { key: 'brightness', label: 'Brightness', min: 0.5, max: 1.5, text: pct },
  { key: 'sharpen', label: 'Sharpen (scans)', min: 0, max: 1, text: pct },
];

/** Keep-screen-on choices (T2.2.4): idle minutes, 0 = off. */
const KEEP_ON_MINUTES = [0, 5, 10, 30, 60, 120];
const keepOnText = (m: number) =>
  m === 0 ? 'Off' : m < 60 ? `Until ${m} min idle` : `Until ${m / 60} h idle`;

const LINK_HINTS: { value: EquationSettings['linkHint']; label: string }[] = [
  { value: 'settle', label: 'When the page stops' },
  { value: 'always', label: 'Always (underline)' },
  { value: 'off', label: 'Off' },
];

const PAGINGS: { value: PageSettings['layout']; label: string }[] = [
  { value: 'continuous', label: 'Continuous scroll' },
  { value: 'single', label: 'One page at a time' },
  { value: 'horizontal', label: 'Turn pages sideways' },
];

const SPREADS: { value: PageSettings['spread']; label: string }[] = [
  { value: 'none', label: 'One page' },
  { value: 'spread', label: 'Two pages side by side' },
  { value: 'spread-cover', label: 'Two pages, cover alone' },
];

const MOTIONS: { value: UiSettings['motion']; label: string }[] = [
  { value: 'full', label: 'Smooth' },
  { value: 'fast', label: 'Fast (no animations)' },
];

const ORIENTATIONS: { value: OrientationLock; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
];

/**
 * Appearance popover (§10.1): theme presets, this book's original colors, warm filter, extra dim,
 * and when dark themes apply. Every control previews live; the store saves.
 */
export function AppearanceMenu({
  onAdjustTrim,
  scope = 'book',
}: {
  onAdjustTrim?: () => void;
  /**
   * `app`: the start screen's Appearance button (user request 2026-12-01), the same menu
   * without the controls that belong to one open book.
   */
  scope?: 'book' | 'app';
}) {
  const inBook = scope === 'book';
  const store = useSettingsStore();
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  /** The full settings screen (T1.7.1). */
  const [allSettings, setAllSettings] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const t = settings.theme;
  const canRotate = usePlatform().setOrientation !== undefined;
  const keepOn = settings.ui.keepScreenOnMinutes;

  // Esc closes and returns focus; a click outside closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    panel.current?.querySelector<HTMLElement>('input:checked, input')?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const choose = (preset: ThemePresetId) => {
    // bench/ measures from here to the recolored pages (§10.2 "Switch theme ≤ 200 ms").
    performance.clearMarks('theme-switch-start');
    performance.mark('theme-switch-start');
    store.update('global', { theme: { preset } });
  };

  return (
    <div className="appearance">
      <IconButton
        ref={button}
        className={inBook ? 'tool-button tool-button--glyph' : 'appearance__open'}
        label="Appearance"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {/* The type-specimen glyph: reading look (theme, colors, margins). */}
        <span aria-hidden="true" className="appearance__glyph">
          Aa
        </span>
        {!inBook && <span aria-hidden="true">Appearance</span>}
      </IconButton>
      {open && (
        <div
          ref={panel}
          id={id}
          className="appearance__panel"
          role="dialog"
          aria-label="Appearance"
        >
          <fieldset className="appearance__themes">
            <legend>Theme</legend>
            {THEME_PRESET_IDS.map((p) => (
              <label key={p} className="appearance__theme" data-preset={p}>
                <input
                  type="radio"
                  name={`${id}-theme`}
                  checked={t.preset === p}
                  onChange={() => choose(p)}
                />
                <span
                  className="appearance__swatch"
                  aria-hidden="true"
                  // Each preset's own page colors (data from core, not literals here).
                  style={{
                    background: THEME_PRESETS[p].page.background,
                    color: THEME_PRESETS[p].page.foreground,
                  }}
                >
                  Aa
                </span>
                {THEME_PRESETS[p].name}
              </label>
            ))}
          </fieldset>

          {inBook && (
            <>
              <label className="appearance__check">
                <input
                  type="checkbox"
                  checked={t.originalColors}
                  onChange={(e) =>
                    store.update('book', { theme: { originalColors: e.currentTarget.checked } })
                  }
                />
                Original colors for this book
              </label>

              <label className="appearance__check">
                <input
                  type="checkbox"
                  checked={settings.page.trimMargins !== 'off'}
                  onChange={(e) =>
                    store.update('book', {
                      page: { trimMargins: e.currentTarget.checked ? 'auto' : 'off' },
                    })
                  }
                />
                Trim margins (this book)
              </label>
              {onAdjustTrim && (
                <button
                  type="button"
                  className="appearance__link"
                  onClick={() => {
                    setOpen(false);
                    onAdjustTrim();
                  }}
                >
                  Adjust trim…
                </button>
              )}

              {/* T2.2.7: when detection can't tell (or guesses wrong), the reader says where the
                  book's page 1 is; empty = automatic. */}
              <label className="appearance__number">
                <span>Book page 1 is PDF page</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="auto"
                  key={settings.page.firstPrintedPage}
                  defaultValue={settings.page.firstPrintedPage || ''}
                  onKeyDown={(e) => {
                    e.stopPropagation(); // typing isn't a book shortcut
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    const v = Math.floor(Number(e.currentTarget.value));
                    const next = e.currentTarget.value.trim() === '' || !(v >= 1) ? 0 : v;
                    if (next !== settings.page.firstPrintedPage) {
                      store.update('book', { page: { firstPrintedPage: next } });
                    }
                  }}
                />
              </label>

              {/* Two-page spreads (T1.7.2b), per book: a textbook's left/right pages read as printed. */}
              <fieldset className="appearance__choices">
                <legend>Moving through pages (this book)</legend>
                {PAGINGS.map((o) => (
                  <label key={o.value}>
                    <input
                      type="radio"
                      name={`${id}-paging`}
                      checked={settings.page.layout === o.value}
                      onChange={() => store.update('book', { page: { layout: o.value } })}
                    />
                    {o.label}
                  </label>
                ))}
              </fieldset>

              <fieldset className="appearance__choices">
                <legend>Pages (this book)</legend>
                {SPREADS.map((o) => (
                  <label key={o.value}>
                    <input
                      type="radio"
                      name={`${id}-spread`}
                      checked={settings.page.spread === o.value}
                      onChange={() => store.update('book', { page: { spread: o.value } })}
                    />
                    {o.label}
                  </label>
                ))}
              </fieldset>

              <fieldset className="appearance__group">
                <legend>Page image (this book)</legend>
                {PAGE_IMAGE_SLIDERS.map((s) => {
                  const value = settings.page[s.key];
                  return (
                    <label key={s.key} className="appearance__range">
                      <span>{s.label}</span>
                      <input
                        type="range"
                        min={s.min * 100}
                        max={s.max * 100}
                        step={5}
                        value={Math.round(value * 100)}
                        aria-valuetext={s.text(value)}
                        onChange={(e) =>
                          store.update('book', {
                            page: { [s.key]: Number(e.currentTarget.value) / 100 },
                          })
                        }
                      />
                    </label>
                  );
                })}
                <button
                  type="button"
                  className="appearance__link"
                  disabled={PAGE_IMAGE_SLIDERS.every(
                    (s) => settings.page[s.key] === DEFAULT_PAGE_IMAGE[s.key],
                  )}
                  onClick={() => store.update('book', { page: { ...DEFAULT_PAGE_IMAGE } })}
                >
                  Reset page image
                </button>
              </fieldset>
            </>
          )}

          <label className="appearance__range">
            <span>Warm filter</span>
            <input
              type="range"
              min={0}
              max={50}
              step={1}
              value={Math.round(t.warmFilter.intensity * 100)}
              aria-valuetext={`${Math.round(t.warmFilter.intensity * 100)}%`}
              onChange={(e) =>
                store.update('global', {
                  theme: { warmFilter: { intensity: Number(e.currentTarget.value) / 100 } },
                })
              }
            />
          </label>
          <label className="appearance__check appearance__check--indent">
            <input
              type="checkbox"
              checked={t.warmFilter.schedule.enabled}
              onChange={(e) =>
                store.update('global', {
                  theme: { warmFilter: { schedule: { enabled: e.currentTarget.checked } } },
                })
              }
            />
            Only from {t.warmFilter.schedule.from} to {t.warmFilter.schedule.to}
          </label>

          <label className="appearance__range">
            <span>Extra dim</span>
            <input
              type="range"
              min={0}
              max={80}
              step={1}
              value={Math.round(t.extraDim * 100)}
              aria-valuetext={`${Math.round(t.extraDim * 100)}%`}
              onChange={(e) =>
                store.update('global', { theme: { extraDim: Number(e.currentTarget.value) / 100 } })
              }
            />
          </label>

          <label className="appearance__check">
            <input
              type="checkbox"
              checked={t.followSystem}
              onChange={(e) =>
                store.update('global', { theme: { followSystem: e.currentTarget.checked } })
              }
            />
            Follow the system light/dark setting
          </label>
          <label className="appearance__check">
            <input
              type="checkbox"
              checked={t.darkSchedule.enabled}
              disabled={t.followSystem}
              onChange={(e) =>
                store.update('global', {
                  theme: { darkSchedule: { enabled: e.currentTarget.checked } },
                })
              }
            />
            {THEME_PRESETS[t.darkPreset].name} from {t.darkSchedule.from} to {t.darkSchedule.to}
          </label>

          <fieldset className="appearance__choices">
            <legend>Show equation links</legend>
            {LINK_HINTS.map((o) => (
              <label key={o.value}>
                <input
                  type="radio"
                  name={`${id}-link-hint`}
                  checked={settings.equations.linkHint === o.value}
                  onChange={() => store.update('global', { equations: { linkHint: o.value } })}
                />
                {o.label}
              </label>
            ))}
          </fieldset>

          {/* Comfort (§10.1, §10.3, T1.7.3). */}
          <fieldset className="appearance__group">
            <legend>Comfort</legend>
            <label className="appearance__range">
              <span>Interface size</span>
              <input
                type="range"
                min={90}
                max={150}
                step={10}
                value={Math.round(settings.ui.scale * 100)}
                onChange={(e) =>
                  store.update('global', { ui: { scale: Number(e.currentTarget.value) / 100 } })
                }
              />
              <output>{Math.round(settings.ui.scale * 100)}%</output>
            </label>
            <label className="appearance__check">
              <input
                type="checkbox"
                checked={settings.ui.density === 'compact'}
                onChange={(e) =>
                  store.update('global', {
                    ui: { density: e.currentTarget.checked ? 'compact' : 'comfortable' },
                  })
                }
              />
              Compact controls
            </label>
            <label className="appearance__number">
              <span>Reduce motion</span>
              <select
                value={settings.ui.reduceMotion}
                onChange={(e) =>
                  store.update('global', {
                    ui: { reduceMotion: e.currentTarget.value as UiSettings['reduceMotion'] },
                  })
                }
              >
                <option value="system">As the system</option>
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </label>
            <label className="appearance__check">
              <input
                type="checkbox"
                checked={settings.ui.focusMode}
                onChange={(e) =>
                  store.update('global', { ui: { focusMode: e.currentTarget.checked } })
                }
              />
              Focus mode: hide the toolbars while reading
            </label>
            {settings.ui.focusMode && (
              <label className="appearance__number appearance__check--indent">
                <span>Hide after</span>
                <select
                  value={settings.ui.focusModeDelayMs}
                  onChange={(e) =>
                    store.update('global', {
                      ui: { focusModeDelayMs: Number(e.currentTarget.value) },
                    })
                  }
                >
                  {[...new Set([1000, 2000, 3000, 5000, 10000, settings.ui.focusModeDelayMs])]
                    .sort((x, y) => x - y)
                    .map((ms) => (
                      <option key={ms} value={ms}>
                        {ms / 1000} s
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label className="appearance__check">
              <input
                type="checkbox"
                checked={settings.ui.breakReminder}
                onChange={(e) =>
                  store.update('global', { ui: { breakReminder: e.currentTarget.checked } })
                }
              />
              20-20-20 reminder: a break for your eyes every 20 minutes
            </label>
          </fieldset>

          <fieldset className="appearance__group">
            <legend>Screen</legend>
            <label className="appearance__number">
              <span>Keep screen on</span>
              <select
                value={keepOn}
                onChange={(e) =>
                  store.update('global', {
                    ui: { keepScreenOnMinutes: Number(e.currentTarget.value) },
                  })
                }
              >
                {[...new Set([...KEEP_ON_MINUTES, keepOn])]
                  .sort((a, b) => a - b)
                  .map((m) => (
                    <option key={m} value={m}>
                      {keepOnText(m)}
                    </option>
                  ))}
              </select>
            </label>
            {/* Fast mode (T2.8.2): every transition off. Reduce-motion turns them off too. */}
            <fieldset className="appearance__choices">
              <legend>Transitions</legend>
              {MOTIONS.map((o) => (
                <label key={o.value}>
                  <input
                    type="radio"
                    name={`${id}-motion`}
                    checked={settings.ui.motion === o.value}
                    onChange={() => store.update('global', { ui: { motion: o.value } })}
                  />
                  {o.label}
                </label>
              ))}
            </fieldset>
            {canRotate && (
              <fieldset className="appearance__choices">
                <legend>Rotation</legend>
                {ORIENTATIONS.map((o) => (
                  <label key={o.value}>
                    <input
                      type="radio"
                      name={`${id}-rotation`}
                      checked={settings.ui.orientation === o.value}
                      onChange={() => store.update('global', { ui: { orientation: o.value } })}
                    />
                    {o.label}
                  </label>
                ))}
              </fieldset>
            )}
          </fieldset>
          <button
            type="button"
            className="appearance__all"
            onClick={() => {
              setOpen(false);
              setAllSettings(true);
            }}
          >
            All settings…
          </button>
        </div>
      )}
      {allSettings && (
        <SettingsPanel
          inBook={inBook}
          onClose={() => {
            setAllSettings(false);
            button.current?.focus();
          }}
        />
      )}
    </div>
  );
}
