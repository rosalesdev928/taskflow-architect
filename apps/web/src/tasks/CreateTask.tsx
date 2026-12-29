import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { createTask, type TaskContent } from '../api';
import { describeError } from '../format';
import { hasStatus } from '../http';
import { ErrorNotice } from '../ui';
import { TaskForm } from './TaskForm';
import { useTaskCache } from './useTaskCache';

export function CreateTask({ onCreated }: { onCreated: (title: string) => void }) {
  const cache = useTaskCache();
  const submission = useRef<{ content: string; key: string } | null>(null);

  const create = useMutation({
    mutationFn: (content: TaskContent) => createTask(content, keyFor(content)),
    onSuccess: ({ title }) => {
      submission.current = null;
      onCreated(title);
      void cache.refresh();
    },
    onError: (error) => {
      // The API holds this key for other content, so it can never succeed.
      if (hasStatus(error, 422)) submission.current = null;
    },
  });

  /** Sending the same content again keeps its key: if the first try did arrive, no copy is made. */
  function keyFor(task: TaskContent): string {
    const content = JSON.stringify([task.title, task.description]);
    if (submission.current?.content !== content) {
      submission.current = { content, key: crypto.randomUUID() };
    }
    return submission.current.key;
  }

  return (
    <section className="panel" aria-labelledby="create-title">
      <h2 id="create-title">Nueva tarea</h2>
      <TaskForm
        submitLabel="Crear tarea"
        pending={create.isPending}
        error={create.error}
        onSubmit={(content, form) =>
          create.mutate(content, {
            onSuccess: () => {
              form.reset();
              form.querySelector('input')?.focus();
            },
          })
        }
      >
        {create.isError && (
          <ErrorNotice>
            {hasStatus(create.error, 422)
              ? 'No pudimos confirmar este envío. Revisa la lista y, si la tarea no está, créala de nuevo.'
              : describeError(create.error)}
          </ErrorNotice>
        )}
      </TaskForm>
    </section>
  );
}
