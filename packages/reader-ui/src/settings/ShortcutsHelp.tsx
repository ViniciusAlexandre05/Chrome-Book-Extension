import { useEffect, useMemo, useRef, useState } from 'react';
import {
  comboOf,
  formatCombo,
  resolveShortcuts,
  SHORTCUT_DEFS,
  shortcutConflicts,
  SHORTCUT_OFF,
} from '@reader/core';
import { useSettings, useSettingsStore } from '../app-context';

/**
 * The keyboard shortcuts overlay (§10.3, T1.7.4), opened with `?`: every shortcut and its keys,
 * **Change** (press the new keys; Esc cancels), **Off**, **Reset**, and a warning on shortcuts
 * that share keys. Remappings are global settings (`input.shortcuts`) and apply at once.
 */
export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const settings = useSettings();
  const store = useSettingsStore();
  const overrides = settings.input.shortcuts;
  const list = useMemo(() => resolveShortcuts(overrides), [overrides]);
  const conflicts = useMemo(() => shortcutConflicts(list), [list]);
  const [capturing, setCapturing] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => panel.current?.focus(), []);

  // While changing one: the next key press (with its modifiers) is its new combo.
  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturing(null);
        return;
      }
      const combo = comboOf(e);
      if (!combo) return; // a modifier alone: wait for the key
      store.update('global', { input: { shortcuts: { [capturing]: combo } } });
      setCapturing(null);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [capturing, store]);

  const name = (id: string) => SHORTCUT_DEFS.find((s) => s.id === id)?.description ?? id;

  return (
    <div
      className="shortcuts-help__backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panel}
        className="shortcuts-help"
        role="dialog"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        onKeyDown={(e) => {
          // The book's shortcuts stay quiet while the list is open.
          e.stopPropagation();
          if (e.key === 'Escape' && !capturing) onClose();
        }}
      >
        <div className="shortcuts-help__head">
          <h2>Keyboard shortcuts</h2>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <ul className="shortcuts-help__list">
          {list.map((s) => {
            const shared = s.keys.flatMap((k) =>
              (conflicts.get(k) ?? []).filter((id) => id !== s.id),
            );
            const changed = Object.prototype.hasOwnProperty.call(overrides, s.id);
            return (
              <li key={s.id} className="shortcuts-help__row" data-shortcut={s.id}>
                <span className="shortcuts-help__what">{s.description}</span>
                <span className="shortcuts-help__keys">
                  {capturing === s.id ? (
                    <em>Press the new keys… (Esc cancels)</em>
                  ) : s.keys.length === 0 ? (
                    <em>Off</em>
                  ) : (
                    s.keys.map((k) => <kbd key={k}>{formatCombo(k)}</kbd>)
                  )}
                </span>
                {shared.length > 0 && (
                  <span className="shortcuts-help__conflict" role="note">
                    Same keys as {[...new Set(shared)].map(name).join(', ')}
                  </span>
                )}
                {!s.fixed && (
                  <span className="shortcuts-help__actions">
                    <button
                      type="button"
                      aria-label={`Change: ${s.description}`}
                      aria-pressed={capturing === s.id}
                      onClick={() => setCapturing(capturing === s.id ? null : s.id)}
                    >
                      Change
                    </button>
                    {s.keys.length > 0 && (
                      <button
                        type="button"
                        aria-label={`Turn off: ${s.description}`}
                        onClick={() =>
                          store.update('global', { input: { shortcuts: { [s.id]: SHORTCUT_OFF } } })
                        }
                      >
                        Off
                      </button>
                    )}
                    {changed && (
                      <button
                        type="button"
                        aria-label={`Reset: ${s.description}`}
                        onClick={() => store.reset('global', `input.shortcuts.${s.id}`)}
                      >
                        Reset
                      </button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
