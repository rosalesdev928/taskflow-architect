import { type FormEvent, type ReactNode, useId, useState } from 'react';
import type { TaskContent } from '../api';
import { rejectedField } from '../format';
import { Field } from '../ui';

interface TaskFormProps {
  initial?: TaskContent;
  submitLabel: string;
  pending: boolean;
  /** The last failure, to mark the fields that the API rejected. */
  error: unknown;
  onSubmit: (content: TaskContent, form: HTMLFormElement) => void;
  onCancel?: () => void;
  /** Messages about the submission. */
  children: ReactNode;
}

export function TaskForm(props: TaskFormProps) {
  const { initial, submitLabel, pending, error, onSubmit, onCancel, children } = props;
  const id = useId();
  const [untitled, setUntitled] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const content = {
      title: String(data.get('title')).trim(),
      description: String(data.get('description')).trim(),
    };
    setUntitled(content.title === '');
    if (content.title === '') form.querySelector('input')?.focus();
    else onSubmit(content, form);
  }

  return (
    <form className="task-form" onSubmit={submit} noValidate>
      <Field
        id={`${id}-title`}
        name="title"
        label="Título"
        maxLength={200}
        required
        autoComplete="off"
        readOnly={pending}
        defaultValue={initial?.title}
        error={
          untitled || rejectedField(error, 'title')
            ? 'Escribe un título de hasta 200 caracteres.'
            : undefined
        }
      />
      <Field
        multiline
        id={`${id}-description`}
        name="description"
        label="Descripción (opcional)"
        maxLength={2000}
        rows={2}
        readOnly={pending}
        defaultValue={initial?.description}
        error={
          rejectedField(error, 'description')
            ? 'Escribe una descripción de hasta 2000 caracteres.'
            : undefined
        }
      />
      {children}
      <div className="actions">
        <button type="submit" className="primary" aria-disabled={pending}>
          {pending ? 'Guardando…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}
