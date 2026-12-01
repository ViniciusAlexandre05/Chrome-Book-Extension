import { useId, useState } from 'react';
import { useTheme } from '../app-context';

const COLOR_NAMES = ['Color 1', 'Color 2', 'Color 3', 'Color 4', 'Color 5', 'Color 6'];

/**
 * Name and color of a folder (T2.4.2), for creating one or editing it. Enter saves, Esc
 * cancels. Colors are the theme's marker palette slots (§10.1), never stored colors.
 */
export function FolderForm({
  title,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  title: string;
  initial: { name: string; colorSlot: number };
  submitLabel: string;
  onSubmit: (name: string, colorSlot: number) => void;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const id = useId();
  const [name, setName] = useState(initial.name);
  const [slot, setSlot] = useState(initial.colorSlot);
  const trimmed = name.trim();
  return (
    <form
      className="folder-form"
      role="dialog"
      aria-labelledby={`${id}-title`}
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed) onSubmit(trimmed, slot);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <h3 id={`${id}-title`}>{title}</h3>
      <label className="folder-form__name">
        Name
        <input
          // A form the user just asked for: its field takes the focus.
          autoFocus
          value={name}
          maxLength={80}
          placeholder="e.g. Robotics"
          onChange={(e) => setName(e.currentTarget.value)}
        />
      </label>
      <fieldset className="folder-form__colors">
        <legend>Color</legend>
        {theme.marker.map((color, i) => (
          <label key={i} className="folder-form__swatch" title={COLOR_NAMES[i]}>
            <input
              type="radio"
              name={`${id}-color`}
              checked={slot === i}
              aria-label={COLOR_NAMES[i]}
              onChange={() => setSlot(i)}
            />
            <span style={{ background: color }} />
          </label>
        ))}
      </fieldset>
      <div className="folder-form__actions">
        <button type="submit" disabled={!trimmed}>
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
