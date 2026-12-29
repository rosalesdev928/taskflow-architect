import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { editTask, type Task, type TaskContent } from '../api';
import { describeError } from '../format';
import { hasStatus } from '../http';
import { ErrorNotice } from '../ui';
import { TaskForm } from './TaskForm';
import { useTaskCache } from './useTaskCache';

interface EditTaskProps {
  task: Task;
  onSaved: () => void;
  onCancel: () => void;
  /** Returns the current task after a conflict, or null if it could not be loaded. */
  onFailure: (error: unknown) => Promise<Task | null>;
}

export function EditTask({ task, onSaved, onCancel, onFailure }: EditTaskProps) {
  const cache = useTaskCache();
  // The version the user started from. The list may refresh meanwhile, and saving
  // with that newer version would silently overwrite a change the user never saw.
  const [opened] = useState(task);
  const [current, setCurrent] = useState<Task | null>(null);

  const edit = useMutation({
    mutationFn: (content: TaskContent) => editTask(current ?? opened, content),
    onSuccess: (updated) => {
      cache.replace(updated);
      onSaved();
      void cache.refresh();
    },
    onError: async (error) => setCurrent(await onFailure(error)),
  });

  return (
    <TaskForm
      initial={opened}
      submitLabel="Guardar cambios"
      pending={edit.isPending}
      error={edit.error}
      onSubmit={(content) => edit.mutate(content)}
      onCancel={onCancel}
    >
      {current && hasStatus(edit.error, 409) ? (
        <ErrorNotice>
          <p>
            Esta tarea cambió desde otro lugar y no guardamos tu edición. Si guardas de nuevo,
            reemplazarás esta versión:
          </p>
          <blockquote>
            <strong>{current.title}</strong>
            {current.description && <p className="description">{current.description}</p>}
          </blockquote>
        </ErrorNotice>
      ) : (
        edit.isError && (
          <ErrorNotice>
            {hasStatus(edit.error, 409)
              ? 'Esta tarea cambió desde otro lugar y no pudimos cargar su versión actual. Guarda de nuevo para volver a consultarla.'
              : describeError(edit.error)}
          </ErrorNotice>
        )
      )}
    </TaskForm>
  );
}
