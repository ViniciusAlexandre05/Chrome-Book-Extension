import { useEffect, useId, useRef, useState } from 'react';
import { THEME_PRESET_IDS, THEME_PRESETS, type ThemePresetId } from '@reader/core';
import { useSettings, useSettingsStore } from '../app-context';

/**
 * Appearance popover (§10.1): theme presets, this book's original colors, warm filter, extra dim,
 * and when dark themes apply. Every control previews live; the store saves.
 */
export function AppearanceMenu({ onAdjustTrim }: { onAdjustTrim?: () => void }) {
  const store = useSettingsStore();
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const t = settings.theme;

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
      <button
        ref={button}
        type="button"
        className="tool-button tool-button--glyph"
        aria-label="Appearance"
        title="Appearance"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {/* The type-specimen glyph: reading look (theme, colors, margins). */}
        <span aria-hidden="true">Aa</span>
      </button>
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
        </div>
      )}
    </div>
  );
}
