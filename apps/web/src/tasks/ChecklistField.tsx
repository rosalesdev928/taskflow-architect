import { X } from 'lucide-react';
import { type KeyboardEvent, useId, useState } from 'react';
import type { ChecklistItem } from '../api';
import { t } from '../i18n';

const MAX_ITEMS = 30;

/** Ignores blanks and those over the limit. */
export function addStep(steps: ChecklistItem[], text: string): ChecklistItem[] {
  const trimmed = text.trim();
  return trimmed && steps.length < MAX_ITEMS ? [...steps, { text: trimmed, done: false }] : steps;
}

interface ChecklistFieldProps {
  steps: ChecklistItem[];
  onChange: (steps: ChecklistItem[]) => void;
}

export function ChecklistField({ steps, onChange }: ChecklistFieldProps) {
  const id = useId();
  const [text, setText] = useState('');
  const isFull = steps.length >= MAX_ITEMS;
  const done = steps.filter((step) => step.done).length;

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !text.trim()) return;
    event.preventDefault();
    onChange(addStep(steps, text));
    setText('');
  }

  return (
    <div className="field">
      <label htmlFor={id}>
        {t.fields.steps}
        {steps.length > 0 && (
          <span className="count">{t.fields.stepsCount(done, steps.length)}</span>
        )}
      </label>
      {steps.length > 0 && (
        <>
          <progress value={done} max={steps.length} aria-hidden="true" />
          <ul className="steps">
            {steps.map((step, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two steps can be equal, and none has state.
              <li key={index}>
                <label className="step">
                  <input
                    className="step-check"
                    type="checkbox"
                    checked={step.done}
                    onChange={() =>
                      onChange(steps.map((s) => (s === step ? { ...s, done: !s.done } : s)))
                    }
                  />
                  <span>{step.text}</span>
                </label>
                <button
                  type="button"
                  className="icon"
                  onClick={() => {
                    onChange(steps.filter((s) => s !== step));
                    document.getElementById(id)?.focus();
                  }}
                >
                  <X aria-hidden="true" />
                  <span className="visually-hidden">{t.fields.removeStep(step.text)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <input
        id={id}
        // The form also saves the text that was not confirmed with Enter.
        name="step"
        value={text}
        maxLength={200}
        autoComplete="off"
        placeholder={isFull ? t.fields.stepsFull(MAX_ITEMS) : t.fields.addStep}
        readOnly={isFull}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
