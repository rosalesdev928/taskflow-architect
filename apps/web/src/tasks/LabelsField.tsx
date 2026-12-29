import { X } from 'lucide-react';
import { type KeyboardEvent, useId, useState } from 'react';
import { t } from '../i18n';
import { Label } from './labels';

const MAX_LABELS = 5;

/** Ignores blanks, repeated labels and those over the limit. */
export function addLabel(labels: string[], text: string): string[] {
  const name = text.trim();
  const isKnown = labels.some((label) => label.toLowerCase() === name.toLowerCase());
  return name && !isKnown && labels.length < MAX_LABELS ? [...labels, name] : labels;
}

interface LabelsFieldProps {
  labels: string[];
  onChange: (labels: string[]) => void;
}

export function LabelsField({ labels, onChange }: LabelsFieldProps) {
  const id = useId();
  const [text, setText] = useState('');
  const isFull = labels.length >= MAX_LABELS;

  function onKeyDown(event: KeyboardEvent) {
    if ((event.key === 'Enter' && text.trim()) || event.key === ',') {
      event.preventDefault();
      onChange(addLabel(labels, text));
      setText('');
    }
  }

  return (
    <div className="field">
      <label htmlFor={id}>{t.fields.labels}</label>
      {labels.length > 0 && (
        <ul className="labels">
          {labels.map((name) => (
            <li key={name}>
              <Label name={name} />
              <button
                type="button"
                className="icon"
                onClick={() => {
                  onChange(labels.filter((label) => label !== name));
                  document.getElementById(id)?.focus();
                }}
              >
                <X aria-hidden="true" />
                <span className="visually-hidden">{t.fields.removeLabel(name)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id={id}
        // The form also saves the text that was not confirmed with Enter.
        name="label"
        value={text}
        maxLength={30}
        autoComplete="off"
        readOnly={isFull}
        aria-describedby={`${id}-hint`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <p className="field-hint" id={`${id}-hint`}>
        {isFull ? t.fields.labelsFull(MAX_LABELS) : t.fields.labelsHint}
      </p>
    </div>
  );
}
