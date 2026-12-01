import { useId, useState } from 'react';
import type { KeepMode } from '@reader/core';

/**
 * How picked PDFs are kept when added to a folder (T2.4.3b, user decision 2026-11-27): asked once
 * per batch. "Keep where they are" is the default: books are read in place, nothing is copied.
 */
export function KeepChoice({
  count,
  folderName,
  modes,
  onChoose,
  onCancel,
}: {
  count: number;
  folderName: string;
  /** Offered besides 'place' by this device. */
  modes: readonly KeepMode[];
  onChoose: (mode: KeepMode) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [mode, setMode] = useState<KeepMode>('place');
  const what = count === 1 ? 'this PDF' : `these ${count} PDFs`;
  const options: { value: KeepMode; label: string; hint: string }[] = [
    {
      value: 'place',
      label: 'Keep where they are',
      hint: 'Read from their current place. Nothing is copied.',
    },
    ...(modes.includes('copy')
      ? [
          {
            value: 'copy' as const,
            label: 'Copy into the app',
            hint: 'A copy in the app’s own storage. The originals stay where they are.',
          },
        ]
      : []),
    ...(modes.includes('move')
      ? [
          {
            value: 'move' as const,
            label: `Move to Documents/Reader/${folderName}`,
            hint: 'Copied there and checked, then the originals are deleted. The Files app can reach them.',
          },
        ]
      : []),
  ];
  return (
    <form
      className="folder-form"
      role="dialog"
      aria-labelledby={`${id}-title`}
      onSubmit={(e) => {
        e.preventDefault();
        onChoose(mode);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <h3 id={`${id}-title`}>
        Add {what} to “{folderName}”
      </h3>
      <fieldset className="keep-choice">
        <legend>Where should {count === 1 ? 'it' : 'they'} be kept?</legend>
        {options.map((o, i) => (
          <label key={o.value}>
            <input
              type="radio"
              name={`${id}-mode`}
              checked={mode === o.value}
              // The dialog the user just opened: the choice takes the focus.
              autoFocus={i === 0}
              onChange={() => setMode(o.value)}
            />
            <span>
              <span className="keep-choice__label">{o.label}</span>
              <span className="keep-choice__hint">{o.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="folder-form__actions">
        <button type="submit">{count === 1 ? 'Add' : `Add ${count} PDFs`}</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
