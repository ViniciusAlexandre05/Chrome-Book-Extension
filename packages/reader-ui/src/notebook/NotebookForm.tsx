import { useId, useState } from 'react';
import {
  cleanNotebookTitle,
  NOTEBOOK_TEMPLATES,
  NOTEBOOK_TITLE_MAX,
  type NotebookTemplate,
} from '@reader/core';

const TEMPLATE_NAMES: Record<NotebookTemplate, string> = {
  blank: 'Blank',
  lined: 'Lined',
  grid: 'Grid',
};

export const templateName = (t: NotebookTemplate): string => TEMPLATE_NAMES[t];

/**
 * Title and paper of a notebook (T2.5.1), for a new one or a rename (`template` null: the paper
 * of an existing notebook isn't changed here). Enter saves, Esc cancels.
 */
export function NotebookForm({
  title,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  title: string;
  initial: { title: string; template: NotebookTemplate | null };
  submitLabel: string;
  onSubmit: (title: string, template: NotebookTemplate) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(initial.title);
  const [template, setTemplate] = useState<NotebookTemplate>(initial.template ?? 'lined');
  const clean = cleanNotebookTitle(name);
  return (
    <form
      className="folder-form"
      role="dialog"
      aria-labelledby={`${id}-title`}
      onSubmit={(e) => {
        e.preventDefault();
        if (clean) onSubmit(clean, template);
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
        Title
        <input
          autoFocus
          value={name}
          maxLength={NOTEBOOK_TITLE_MAX}
          onChange={(e) => setName(e.currentTarget.value)}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      {initial.template !== null && (
        <fieldset className="notebook-form__paper">
          <legend>Paper</legend>
          {NOTEBOOK_TEMPLATES.map((t) => (
            <label key={t} className="notebook-form__template">
              <input
                type="radio"
                name={`${id}-paper`}
                checked={template === t}
                onChange={() => setTemplate(t)}
              />
              <span className="notebook-form__sample" data-template={t} aria-hidden="true" />
              {TEMPLATE_NAMES[t]}
            </label>
          ))}
        </fieldset>
      )}
      <div className="folder-form__actions">
        <button type="submit" disabled={!clean}>
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
