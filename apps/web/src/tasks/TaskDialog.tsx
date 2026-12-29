import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  changeTaskStatus,
  deleteTask,
  editTask,
  type Task,
  type TaskContent,
  type TaskPriority,
  type TaskStatus,
} from '../api';
import { describeError, formatDateTime, rejectedField } from '../format';
import { hasStatus } from '../http';
import { useNotify } from '../notify';
import { ErrorNotice, Field } from '../ui';
import { addLabel, LabelsField } from './LabelsField';
import { PRIORITIES, STATUS_LABELS } from './labels';
import { useCreateTask } from './useCreateTask';
import { useTaskCache } from './useTaskCache';

export const describeCreateError = (error: unknown): string =>
  hasStatus(error, 422)
    ? 'No pudimos confirmar este envío. Revisa la lista y, si la tarea no está, créala de nuevo.'
    : describeError(error);

interface TaskDialogProps {
  /** Null to create one. */
  task: Task | null;
  onClose: () => void;
}

/** Outside the lists, so the draft survives if the task changes column or leaves the filter. */
export function TaskDialog({ task, onClose }: TaskDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [labels, setLabels] = useState(() => [...(task?.labels ?? [])]);
  const [untitled, setUntitled] = useState(false);
  const create = useCreateTask(onClose);
  const save = useSaveTask(task, onClose);
  const { mutation } = save;
  const active = task ? mutation : create;

  useLayoutEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector('input')?.focus();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.isPending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const content: TaskContent = {
      title: String(data.get('title')).trim(),
      description: String(data.get('description')).trim(),
      priority: data.get('priority') as TaskPriority,
      dueDate: String(data.get('dueDate')) || null,
      labels: addLabel(labels, String(data.get('label'))),
    };
    setUntitled(content.title === '');
    if (content.title === '') form.querySelector('input')?.focus();
    else if (task) mutation.mutate({ content, status: data.get('status') as TaskStatus });
    else create.mutate(content);
  }

  return (
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={onClose}>
      <header className="dialog-heading">
        <h2 id="dialog-title">{task ? 'Editar tarea' : 'Nueva tarea'}</h2>
        <button type="button" className="icon" onClick={onClose}>
          <X aria-hidden="true" />
          <span className="visually-hidden">Cerrar</span>
        </button>
      </header>
      <form id="task-form" className="task-form" onSubmit={submit} noValidate>
        <div className="task-main">
          <Field
            id="task-title"
            name="title"
            label="Título"
            maxLength={200}
            required
            autoComplete="off"
            readOnly={active.isPending}
            defaultValue={task?.title}
            error={
              untitled || rejectedField(active.error, 'title')
                ? 'Escribe un título de hasta 200 caracteres.'
                : undefined
            }
          />
          <Field
            multiline
            id="task-description"
            name="description"
            label="Descripción (opcional)"
            maxLength={2000}
            rows={8}
            readOnly={active.isPending}
            defaultValue={task?.description}
            error={
              rejectedField(active.error, 'description')
                ? 'Escribe una descripción de hasta 2000 caracteres.'
                : undefined
            }
          />
        </div>
        <div className="task-properties">
          {task && (
            <div className="field">
              <label htmlFor="task-status">Estado</label>
              <select id="task-status" name="status" defaultValue={task.status}>
                {Object.entries(STATUS_LABELS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="task-priority">Prioridad</label>
            <select id="task-priority" name="priority" defaultValue={task?.priority ?? 'medium'}>
              {PRIORITIES.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <Field
            id="task-due"
            name="dueDate"
            label="Fecha límite"
            type="date"
            max="9999-12-31"
            defaultValue={task?.dueDate ?? ''}
            error={
              rejectedField(active.error, 'dueDate') ? 'Elige una fecha que exista.' : undefined
            }
          />
          <LabelsField labels={labels} onChange={setLabels} />
          {task && (
            <p className="field-hint">
              Creada el {formatDateTime(task.createdAt)}
              {task.completedAt && (
                <>
                  <br />
                  Completada el {formatDateTime(task.completedAt)}
                </>
              )}
            </p>
          )}
        </div>
      </form>
      {save.current && (
        <ErrorNotice>
          <p>
            Esta tarea cambió desde otro lugar y no guardamos tu edición. Si guardas de nuevo,
            reemplazarás esta versión:
          </p>
          <blockquote>
            <strong>{save.current.title}</strong> ({STATUS_LABELS[save.current.status]})
            {save.current.description && <p className="description">{save.current.description}</p>}
          </blockquote>
        </ErrorNotice>
      )}
      {!save.current && mutation.isError && (
        <ErrorNotice>
          {hasStatus(mutation.error, 409)
            ? 'Esta tarea cambió desde otro lugar y no pudimos cargar su versión actual. Guarda de nuevo para volver a consultarla.'
            : hasStatus(mutation.error, 404)
              ? 'Esta tarea ya no existe. Copia lo que necesites antes de cerrar.'
              : describeError(mutation.error)}
        </ErrorNotice>
      )}
      {create.isError && <ErrorNotice>{describeCreateError(create.error)}</ErrorNotice>}
      <footer className="dialog-actions">
        <button type="submit" form="task-form" className="primary" aria-disabled={active.isPending}>
          {active.isPending ? 'Guardando…' : task ? 'Guardar cambios' : 'Crear tarea'}
        </button>
        {task && <DeleteTask task={task} onDeleted={onClose} />}
      </footer>
    </dialog>
  );
}

function useSaveTask(task: Task | null, onSaved: () => void) {
  const cache = useTaskCache();
  const notify = useNotify();
  // The version the user started from. The list may refresh meanwhile, and saving
  // with that newer version would silently overwrite a change the user never saw.
  const base = useRef(task);
  const [current, setCurrent] = useState<Task | null>(null);

  const mutation = useMutation({
    mutationFn: async ({ content, status }: { content: TaskContent; status: TaskStatus }) => {
      let saved = base.current as Task;
      if (hasChanges(saved, content)) saved = base.current = await editTask(saved, content);
      // Unless the user chose another status, the one set from another place stays.
      if (status !== task?.status && status !== saved.status) {
        saved = base.current = await changeTaskStatus(saved, status);
      }
      return saved;
    },
    onSuccess: (saved) => {
      cache.replace(saved);
      notify('Guardamos los cambios.');
      onSaved();
    },
    onError: async (error) => {
      setCurrent(null);
      if (!hasStatus(error, 409) || !task) return;
      const latest = await cache.reload(task.id).catch(() => null);
      if (latest) base.current = latest;
      setCurrent(latest);
    },
    onSettled: () => void cache.refresh(),
  });
  return { mutation, current };
}

const hasChanges = (task: Task, content: TaskContent): boolean =>
  (Object.keys(content) as (keyof TaskContent)[]).some(
    (field) => JSON.stringify(task[field]) !== JSON.stringify(content[field]),
  );

function DeleteTask({ task, onDeleted }: { task: Task; onDeleted: () => void }) {
  const cache = useTaskCache();
  const notify = useNotify();
  const [confirming, setConfirming] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const remove = useMutation({
    mutationFn: () => deleteTask(task.id),
    onSuccess: async () => {
      // First, so the focus does not go to a card that is about to disappear.
      await cache.refresh();
      notify(`Eliminaste «${task.title}».`);
      onDeleted();
    },
  });

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  if (!confirming) {
    return (
      <button type="button" className="quiet delete" onClick={() => setConfirming(true)}>
        Eliminar
      </button>
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls.
    <div className="confirm" role="group" aria-labelledby="delete-question">
      <p id="delete-question">¿Eliminar esta tarea? No podrás recuperarla.</p>
      <button
        type="button"
        className="danger"
        aria-disabled={remove.isPending}
        onClick={() => remove.isPending || remove.mutate()}
      >
        {remove.isPending ? 'Eliminando…' : 'Sí, eliminar'}
      </button>
      <button type="button" ref={cancel} onClick={() => setConfirming(false)}>
        Cancelar
      </button>
      {remove.isError && (
        <ErrorNotice>
          {hasStatus(remove.error, 404) ? 'Esta tarea ya no existe.' : describeError(remove.error)}
        </ErrorNotice>
      )}
    </div>
  );
}
