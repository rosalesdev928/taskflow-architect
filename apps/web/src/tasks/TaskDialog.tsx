import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import {
  deleteTask,
  editTask,
  placeTask,
  type Task,
  type TaskContent,
  type TaskPriority,
  type TaskStatus,
} from '../api';
import { describeError, formatDateTime, rejectedField } from '../format';
import { hasStatus } from '../http';
import { t } from '../i18n';
import { useNotify } from '../notify';
import { useProjects } from '../projects/useProjects';
import { DeleteButton, Dialog, ErrorNotice, Field } from '../ui';
import { useIsMounted } from '../useIsMounted';
import { addStep, ChecklistField } from './ChecklistField';
import { History } from './History';
import { addLabel, LabelsField } from './LabelsField';
import { PRIORITIES, STATUSES } from './labels';
import { describeCreateError, useCreateTask } from './useCreateTask';
import { useTaskCache } from './useTaskCache';

interface TaskDialogProps {
  /** Null to create one. */
  task: Task | null;
  /** Where a new task goes unless the user chooses another one. */
  projectId?: string | null;
  onClose: () => void;
}

/** Outside the lists, so the draft survives if the task changes column or leaves the filter. */
export function TaskDialog({ task, projectId = null, onClose }: TaskDialogProps) {
  const cache = useTaskCache();
  const projects = useProjects().data ?? [];
  // In state, so the choice stays even while its project is missing from the list.
  const [project, setProject] = useState((task ? task.projectId : projectId) ?? '');
  const [labels, setLabels] = useState(() => [...(task?.labels ?? [])]);
  const [steps, setSteps] = useState(() => [...(task?.checklist ?? [])]);
  const [untitled, setUntitled] = useState(false);
  const [badDate, setBadDate] = useState(false);
  const create = useCreateTask(onClose);
  const save = useSaveTask(task, onClose);
  const { mutation } = save;
  const active = task ? mutation : create;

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
      checklist: addStep(steps, String(data.get('step'))),
      projectId: project || null,
    };
    // The browser gives an incomplete or impossible date as an empty one.
    const dueDate = form.elements.namedItem('dueDate') as HTMLInputElement;
    const isBadDate = dueDate.validity.badInput;
    setUntitled(content.title === '');
    setBadDate(isBadDate);
    if (content.title === '') form.querySelector('input')?.focus();
    else if (isBadDate) dueDate.focus();
    else if (task) mutation.mutate({ content, status: data.get('status') as TaskStatus });
    else create.mutate(content);
  }

  return (
    <Dialog title={task ? t.tasks.edit : t.tasks.create} onClose={onClose}>
      <form id="task-form" className="task-form" onSubmit={submit} noValidate>
        <div className="task-main">
          <Field
            id="task-title"
            name="title"
            label={t.fields.title}
            maxLength={200}
            required
            autoComplete="off"
            readOnly={active.isPending}
            defaultValue={task?.title}
            error={
              untitled || rejectedField(active.error, 'title') ? t.fields.titleError : undefined
            }
          />
          <Field
            multiline
            id="task-description"
            name="description"
            label={t.fields.description}
            maxLength={2000}
            rows={4}
            readOnly={active.isPending}
            defaultValue={task?.description}
            error={
              rejectedField(active.error, 'description') ? t.fields.descriptionError : undefined
            }
          />
          <ChecklistField steps={steps} onChange={setSteps} />
          {task && <History taskId={task.id} />}
        </div>
        <div className="task-properties">
          {task && (
            <div className="field">
              <label htmlFor="task-status">{t.fields.status}</label>
              <select id="task-status" name="status" defaultValue={task.status}>
                {STATUSES.map((id) => (
                  <option key={id} value={id}>
                    {t.fields.statuses[id]}
                  </option>
                ))}
              </select>
            </div>
          )}
          {projects.length > 0 && (
            <div className="field">
              <label htmlFor="task-project">{t.fields.project}</label>
              <select
                id="task-project"
                value={project}
                onChange={(event) => setProject(event.target.value)}
              >
                <option value="">{t.fields.noProject}</option>
                {projects.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="task-priority">{t.fields.priority}</label>
            <select id="task-priority" name="priority" defaultValue={task?.priority ?? 'medium'}>
              {PRIORITIES.map((id) => (
                <option key={id} value={id}>
                  {t.fields.priorities[id]}
                </option>
              ))}
            </select>
          </div>
          <Field
            id="task-due"
            name="dueDate"
            label={t.fields.dueDate}
            type="date"
            max="9999-12-31"
            defaultValue={task?.dueDate ?? ''}
            error={
              badDate || rejectedField(active.error, 'dueDate') ? t.fields.dueDateError : undefined
            }
          />
          <LabelsField labels={labels} onChange={setLabels} />
          {task && (
            <p className="field-hint">
              {t.tasks.createdOn(formatDateTime(task.createdAt))}
              {task.completedAt && (
                <>
                  <br />
                  {t.tasks.completedOn(formatDateTime(task.completedAt))}
                </>
              )}
            </p>
          )}
        </div>
      </form>
      {save.current && (
        <ErrorNotice>
          <p>{t.tasks.saveConflict}</p>
          <blockquote>
            <strong>{save.current.title}</strong> ({t.fields.statuses[save.current.status]})
            {save.current.description && <p className="description">{save.current.description}</p>}
          </blockquote>
          {save.overlap.length > 0 && (
            <p>
              {t.tasks.saveOverlap(save.overlap.map((field) => t.history.fields[field]).join(', '))}
            </p>
          )}
        </ErrorNotice>
      )}
      {!save.current && mutation.isError && (
        <ErrorNotice>{describeSaveError(mutation.error)}</ErrorNotice>
      )}
      {create.isError && <ErrorNotice>{describeCreateError(create.error)}</ErrorNotice>}
      <footer className="dialog-actions">
        <button type="submit" form="task-form" className="primary" aria-disabled={active.isPending}>
          {active.isPending ? t.common.saving : task ? t.common.save : t.tasks.submit}
        </button>
        {task && (
          <DeleteButton
            name={task.title}
            question={t.tasks.removeQuestion}
            removed={t.tasks.removed(task.title)}
            missing={t.tasks.missing}
            onConfirm={() => deleteTask(task.id)}
            refresh={cache.refresh}
            onDeleted={onClose}
          />
        )}
      </footer>
    </Dialog>
  );
}

const describeSaveError = (error: unknown): string =>
  hasStatus(error, 409)
    ? t.tasks.saveConflictUnknown
    : hasStatus(error, 404)
      ? t.tasks.saveMissing
      : describeError(error);

function useSaveTask(task: Task | null, onSaved: () => void) {
  const cache = useTaskCache();
  const notify = useNotify();
  const isMounted = useIsMounted();
  // What the form showed at first. Only what differs from it is sent, so a change made from
  // another place to another field is never undone.
  const opened = useRef(task);
  // The version to save on. The list may refresh meanwhile, and saving with that newer
  // version would silently overwrite a change the user never saw.
  const base = useRef(task);
  const [current, setCurrent] = useState<Task | null>(null);
  const [overlap, setOverlap] = useState<FieldName[]>([]);

  const mutation = useMutation({
    mutationFn: async ({ content, status }: { content: TaskContent; status: TaskStatus }) => {
      const start = opened.current as Task;
      let saved = base.current as Task;
      const fields = changedFields(start, content).filter((field) =>
        differs(saved, content, field),
      );
      if (fields.length > 0) {
        const changes = Object.fromEntries(fields.map((field) => [field, content[field]]));
        saved = base.current = await editTask(saved, changes);
        opened.current = { ...start, ...content };
      }
      // Unless the user chose another status, the one set from another place stays.
      if (status !== start.status && status !== saved.status) {
        saved = base.current = await placeTask(saved, status, null);
      }
      return saved;
    },
    onSuccess: (saved) => {
      cache.replace(saved);
      notify(t.common.saved);
      if (isMounted()) onSaved();
    },
    onError: async (error, { content }) => {
      setCurrent(null);
      if (!isMounted()) {
        const reason = hasStatus(error, 409)
          ? t.tasks.boardChanged
          : hasStatus(error, 404)
            ? t.tasks.missing
            : describeError(error);
        return notify(`${t.common.notSaved(content.title)} ${reason}`, true);
      }
      if (!hasStatus(error, 409) || !task) return;
      const latest = await cache.reload(task.id).catch(() => null);
      if (latest) {
        base.current = latest;
        const start = opened.current as Task;
        setOverlap(
          changedFields(start, latest).filter(
            (field) => differs(start, content, field) && differs(latest, content, field),
          ),
        );
      }
      setCurrent(latest);
    },
    onSettled: () => void cache.refresh(),
  });
  return { mutation, current, overlap };
}

type FieldName = keyof TaskContent;

const differs = (one: TaskContent, other: TaskContent, field: FieldName): boolean =>
  JSON.stringify(one[field]) !== JSON.stringify(other[field]);

const FIELDS = Object.keys(t.history.fields) as FieldName[];

const changedFields = (from: TaskContent, to: TaskContent): FieldName[] =>
  FIELDS.filter((field) => differs(from, to, field));
