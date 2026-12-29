import { useMutation } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { changeTaskStatus, deleteTask, type Task, type TaskStatus } from '../api';
import { describeError, formatDateTime } from '../format';
import { hasStatus } from '../http';
import { ErrorNotice } from '../ui';
import { EditTask } from './EditTask';
import { useTaskCache } from './useTaskCache';

const STATUS_LABELS: Record<TaskStatus, string> = {
  pending: 'Pendiente',
  in_progress: 'En progreso',
  completed: 'Completada',
};

// Mirrors the transitions that the API allows.
const TRANSITIONS: Record<TaskStatus, { to: TaskStatus; label: string }[]> = {
  pending: [
    { to: 'in_progress', label: 'Empezar' },
    { to: 'completed', label: 'Completar' },
  ],
  in_progress: [
    { to: 'completed', label: 'Completar' },
    { to: 'pending', label: 'Volver a pendiente' },
  ],
  completed: [{ to: 'pending', label: 'Reabrir' }],
};

interface TaskItemProps {
  task: Task;
  /** The column already tells the status. */
  inColumn: boolean;
  announce: (message: string) => void;
  /** Receives the focus if the item disappears while it has it. */
  focusFallback: (taskId: string) => void;
}

export function TaskItem({ task, inColumn, announce, focusFallback }: TaskItemProps) {
  const cache = useTaskCache();
  const Title = inColumn ? 'h4' : 'h3';
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const item = useRef<HTMLLIElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);

  async function handleFailure(error: unknown): Promise<Task | null> {
    if (hasStatus(error, 409)) return cache.reload(task.id).catch(handleFailure);
    if (hasStatus(error, 404)) {
      announce(`«${task.title}» ya no existe.`);
      void cache.refresh();
    }
    return null;
  }

  const change = useMutation({
    mutationFn: (status: TaskStatus) => changeTaskStatus(task, status),
    onSuccess: (updated) => {
      cache.replace(updated);
      announce(`«${updated.title}» ahora está en estado: ${STATUS_LABELS[updated.status]}.`);
      title.current?.focus();
      void cache.refresh();
    },
    onError: handleFailure,
  });

  const remove = useMutation({
    mutationFn: () => deleteTask(task.id),
    onSuccess: () => {
      announce(`Eliminaste «${task.title}».`);
      return cache.refresh();
    },
    onError: handleFailure,
  });

  // The control that had the focus is gone after each change of mode.
  const shownMode = useRef(mode);
  useEffect(() => {
    if (shownMode.current === mode) return;
    shownMode.current = mode;
    if (mode === 'view') title.current?.focus();
    if (mode === 'edit') item.current?.querySelector('input')?.focus();
    if (mode === 'delete') cancelDelete.current?.focus();
  }, [mode]);

  // Without this, keyboard users would be sent back to the top of the page.
  const fallback = useRef(() => focusFallback(task.id));
  useLayoutEffect(() => {
    const element = item.current;
    return () => {
      // Later, because the task may be about to appear in another column.
      if (element?.contains(document.activeElement)) queueMicrotask(fallback.current);
    };
  }, []);

  function backToView() {
    setMode('view');
    change.reset();
    remove.reset();
  }

  if (mode === 'edit') {
    return (
      <li className="task" ref={item}>
        <EditTask
          task={task}
          onCancel={backToView}
          onFailure={handleFailure}
          onSaved={() => {
            announce('Guardamos los cambios.');
            backToView();
          }}
        />
      </li>
    );
  }

  return (
    <li className="task" ref={item}>
      <div className="task-heading">
        <Title ref={title} tabIndex={-1} id={`task-${task.id}`}>
          {task.title}
        </Title>
        {!inColumn && (
          <span className={`status status-${task.status}`}>{STATUS_LABELS[task.status]}</span>
        )}
      </div>
      {task.description && <p className="description">{task.description}</p>}
      <p className="meta">
        Creada: <time dateTime={task.createdAt}>{formatDateTime(task.createdAt)}</time>
        {task.completedAt && (
          <>
            {' · '}Completada:{' '}
            <time dateTime={task.completedAt}>{formatDateTime(task.completedAt)}</time>
          </>
        )}
      </p>
      {change.isError && (
        <ErrorNotice>
          {hasStatus(change.error, 409)
            ? 'Esta tarea cambió desde otro lugar. Revisa su versión actual antes de intentarlo de nuevo.'
            : describeError(change.error)}
        </ErrorNotice>
      )}
      {mode === 'delete' ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls.
        <div className="confirm" role="group" aria-labelledby={`delete-${task.id}`}>
          <p id={`delete-${task.id}`}>¿Eliminar esta tarea? No podrás recuperarla.</p>
          {remove.isError && <ErrorNotice>{describeError(remove.error)}</ErrorNotice>}
          <div className="actions">
            <button
              type="button"
              className="danger"
              aria-disabled={remove.isPending}
              onClick={() => remove.isPending || remove.mutate()}
            >
              {remove.isPending ? 'Eliminando…' : 'Sí, eliminar'}
            </button>
            <button type="button" ref={cancelDelete} onClick={backToView}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls.
        <div className="actions" role="group" aria-label={`Acciones para ${task.title}`}>
          {TRANSITIONS[task.status].map(({ to, label }) => (
            <button
              key={to}
              type="button"
              aria-disabled={change.isPending}
              onClick={() => change.isPending || change.mutate(to)}
            >
              {label}
            </button>
          ))}
          <button type="button" className="quiet" onClick={() => setMode('edit')}>
            Editar
          </button>
          <button type="button" className="quiet" onClick={() => setMode('delete')}>
            Eliminar
          </button>
        </div>
      )}
    </li>
  );
}
