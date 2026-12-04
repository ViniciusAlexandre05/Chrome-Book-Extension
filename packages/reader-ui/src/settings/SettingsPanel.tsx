import { useEffect, useId, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  levelSets,
  patchAt,
  settingAt,
  SETTING_SECTIONS,
  SETTINGS_CATALOG,
  type SettingField,
  type SettingsPatch,
} from '@reader/core';
import { useSettings, useSettingsStore } from '../app-context';
import { usePlatform } from '../platform-context';
import { ShortcutsHelp } from './ShortcutsHelp';

type Scope = 'global' | 'book';

/**
 * The settings screen (§10.3, T1.7.1): every option, drawn from core's catalog, grouped by
 * section. A panel docked to the side, so the pages stay in view and every change previews live.
 * With a book open, *For: this book* writes the book's own values (shown as such, with Reset);
 * options that only make sense for every book stay global.
 */
export function SettingsPanel({ inBook, onClose }: { inBook: boolean; onClose: () => void }) {
  /** The keyboard shortcuts list (T1.7.4), opened from the Input section. */
  const [shortcuts, setShortcuts] = useState(false);
  const settings = useSettings();
  const store = useSettingsStore();
  const canRotate = usePlatform().setOrientation !== undefined;
  const [scope, setScope] = useState<Scope>(inBook ? 'book' : 'global');
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => panel.current?.focus(), []);
  const bookLevel = inBook ? store.level('book') : {};

  const write = (f: SettingField, value: unknown) => {
    const to: Scope = scope === 'book' && f.scopes === 'global-and-book' ? 'book' : 'global';
    store.update(to, patchAt(f.path, value) as SettingsPatch);
  };

  const shown = (f: SettingField) =>
    (!f.when || settingAt(settings, f.when.path) === f.when.equals) &&
    (f.requires !== 'orientation' || canRotate);

  return (
    <div
      ref={panel}
      className="settings-panel"
      role="dialog"
      aria-label="Settings"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="settings-panel__head">
        <h2>Settings</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {inBook && (
        <fieldset className="settings-panel__scope">
          <legend>Change for</legend>
          {(['book', 'global'] as const).map((s) => (
            <label key={s}>
              <input
                type="radio"
                name={`${id}-scope`}
                checked={scope === s}
                onChange={() => setScope(s)}
              />
              {s === 'book' ? 'This book' : 'All books'}
            </label>
          ))}
        </fieldset>
      )}
      <div className="settings-panel__body">
        {SETTING_SECTIONS.map((section) => {
          const fields = SETTINGS_CATALOG.filter((f) => f.section === section && shown(f));
          if (fields.length === 0) return null;
          return (
            <section key={section} className="settings-panel__section" aria-label={section}>
              <h3>{section}</h3>
              {fields.map((f) => {
                const own = inBook && levelSets(bookLevel, f.path);
                const globalOnly = f.scopes === 'global';
                return (
                  <div key={f.path} className="settings-panel__field" data-setting={f.path}>
                    <Control
                      field={f}
                      value={settingAt(settings, f.path)}
                      onChange={(v) => write(f, v)}
                    />
                    {f.hint && <span className="settings-panel__hint">{f.hint}</span>}
                    {own && (
                      <span className="settings-panel__own">
                        This book’s own value
                        <button
                          type="button"
                          aria-label={`Use the all-books value: ${f.label}`}
                          onClick={() => store.reset('book', f.path)}
                        >
                          Reset
                        </button>
                      </span>
                    )}
                    {inBook && scope === 'book' && globalOnly && (
                      <span className="settings-panel__hint">For all books</span>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}
        <section className="settings-panel__section" aria-label="Input">
          <h3>Input</h3>
          <button type="button" onClick={() => setShortcuts(true)}>
            Keyboard shortcuts…
          </button>
        </section>
      </div>
      {shortcuts && <ShortcutsHelp onClose={() => setShortcuts(false)} />}
    </div>
  );
}

function format(field: SettingField, value: number): string {
  const c = field.control;
  if (c.kind !== 'range') return String(value);
  switch (c.unit) {
    case 'percent':
      return `${Math.round(value * 100)}%`;
    case 'px':
      return `${Math.round(value)} px`;
    case 'ms':
      return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
    case 'x':
      return `${value.toFixed(2)}×`;
    case 'min':
      return value === 0 ? 'Off' : `${value} min`;
    case 'MB':
      return value === 0 ? 'Automatic' : `${value} MB`;
    default:
      return String(value);
  }
}

function Control({
  field,
  value,
  onChange,
}: {
  field: SettingField;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const c = field.control;
  switch (c.kind) {
    case 'toggle':
      return (
        <label className="settings-panel__toggle">
          <input
            type="checkbox"
            checked={value === true}
            onChange={(e) => onChange(e.currentTarget.checked)}
          />
          {field.label}
        </label>
      );
    case 'choice':
      return (
        <label className="settings-panel__row">
          <span>{field.label}</span>
          <select value={String(value)} onChange={(e) => onChange(e.currentTarget.value)}>
            {c.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      );
    case 'range': {
      const n = typeof value === 'number' ? value : c.min;
      return (
        <label className="settings-panel__row">
          <span>{field.label}</span>
          <input
            type="range"
            min={c.min}
            max={c.max}
            step={c.step}
            value={n}
            onChange={(e) => onChange(Number(e.currentTarget.value))}
          />
          <output>{format(field, n)}</output>
        </label>
      );
    }
    case 'number':
      return (
        <label className="settings-panel__row">
          <span>{field.label}</span>
          <input
            type="number"
            min={c.min}
            max={c.max}
            value={typeof value === 'number' ? value : 0}
            onChange={(e) => {
              const n = Number(e.currentTarget.value);
              if (Number.isFinite(n)) onChange(Math.min(c.max, Math.max(c.min, Math.round(n))));
            }}
          />
        </label>
      );
    case 'color':
      return (
        <label className="settings-panel__row">
          <span>{field.label}</span>
          <input
            type="color"
            value={
              typeof value === 'string' ? value : String(settingAt(DEFAULT_SETTINGS, field.path))
            }
            onChange={(e) => onChange(e.currentTarget.value)}
          />
        </label>
      );
    case 'time':
      return (
        <label className="settings-panel__row">
          <span>{field.label}</span>
          <input
            type="time"
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => e.currentTarget.value && onChange(e.currentTarget.value)}
          />
        </label>
      );
    case 'key':
      return (
        <label className="settings-panel__row">
          <span>{field.label}</span>
          <input
            className="settings-panel__key"
            value={typeof value === 'string' ? value : ''}
            maxLength={1}
            onChange={(e) => {
              const k = e.currentTarget.value.toLowerCase();
              if (k.length === 1 && k.trim() !== '') onChange(k);
            }}
          />
        </label>
      );
  }
}
