import { X } from 'lucide-react';
import { type KeyboardEvent, useId, useState } from 'react';
import { Label } from './labels';

export const MAX_LABELS = 5;

interface LabelsFieldProps {
  labels: string[];
  onChange: (labels: string[]) => void;
}

export function LabelsField({ labels, onChange }: LabelsFieldProps) {
  const id = useId();
  const [text, setText] = useState('');
  const isFull = labels.length >= MAX_LABELS;

  function add() {
    const name = text.trim();
    setText('');
    const isNew = !labels.some((label) => label.toLowerCase() === name.toLowerCase());
    if (name && isNew && !isFull) onChange([...labels, name]);
  }

  function onKeyDown(event: KeyboardEvent) {
    if ((event.key === 'Enter' && text.trim()) || event.key === ',') {
      event.preventDefault();
      add();
    }
  }

  return (
    <div className="field">
      <label htmlFor={id}>Etiquetas</label>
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
                <span className="visually-hidden">Quitar etiqueta {name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id={id}
        value={text}
        maxLength={30}
        autoComplete="off"
        readOnly={isFull}
        aria-describedby={`${id}-hint`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        // Text left here would be lost when saving.
        onBlur={add}
      />
      <p className="field-hint" id={`${id}-hint`}>
        {isFull ? `Llegaste al máximo de ${MAX_LABELS}.` : 'Pulsa Enter para agregar cada una.'}
      </p>
    </div>
  );
}
