import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { deleteProject, type Project, type ProjectColor, saveProject } from '../api';
import { describeError, rejectedField } from '../format';
import { hasStatus } from '../http';
import { t } from '../i18n';
import { useNotify } from '../notify';
import { TASKS_KEY } from '../tasks/useTaskCache';
import { DeleteButton, Dialog, ErrorNotice, Field } from '../ui';
import { useIsMounted } from '../useIsMounted';
import { PROJECT_COLORS, PROJECTS_KEY } from './useProjects';

interface ProjectDialogProps {
  /** Null to create one. */
  project: Project | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
  onDeleted: () => void;
}

const describe = (error: unknown): string =>
  hasStatus(error, 409)
    ? t.projects.tooMany
    : hasStatus(error, 404)
      ? t.projects.missing
      : describeError(error);

export function ProjectDialog({ project, onClose, onSaved, onDeleted }: ProjectDialogProps) {
  const client = useQueryClient();
  const notify = useNotify();
  const isMounted = useIsMounted();
  const [unnamed, setUnnamed] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: PROJECTS_KEY });

  const save = useMutation({
    mutationFn: saveProject,
    onSuccess: async (saved) => {
      await refresh();
      notify(project ? t.common.saved : t.projects.created(saved.name));
      if (isMounted()) onSaved(saved);
    },
    onError: (error, { name }) => {
      if (!isMounted()) notify(`${t.common.notSaved(name)} ${describe(error)}`, true);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name')).trim();
    setUnnamed(name === '');
    if (name === '') return event.currentTarget.querySelector('input')?.focus();
    save.mutate({
      ...(project && { id: project.id }),
      name,
      color: data.get('color') as ProjectColor,
    });
  }

  return (
    <Dialog title={project ? t.projects.edit : t.projects.create} onClose={onClose} isSmall>
      <form id="project-form" className="stack" onSubmit={submit} noValidate>
        <Field
          id="project-name"
          name="name"
          label={t.projects.name}
          maxLength={60}
          required
          autoComplete="off"
          defaultValue={project?.name}
          error={unnamed || rejectedField(save.error, 'name') ? t.projects.nameError : undefined}
        />
        <fieldset className="colors">
          <legend>{t.projects.color}</legend>
          {PROJECT_COLORS.map((id) => (
            <label key={id} title={t.projects.colors[id]}>
              <input
                className="color-choice"
                type="radio"
                name="color"
                value={id}
                defaultChecked={id === (project?.color ?? 'blue')}
              />
              <i className={`dot dot-${id}`} />
              <span className="visually-hidden">{t.projects.colors[id]}</span>
            </label>
          ))}
        </fieldset>
      </form>
      {save.isError && <ErrorNotice>{describe(save.error)}</ErrorNotice>}
      <footer className="dialog-actions">
        <button
          type="submit"
          form="project-form"
          className="primary"
          aria-disabled={save.isPending}
        >
          {save.isPending ? t.common.saving : project ? t.common.save : t.projects.submit}
        </button>
        {project && (
          <DeleteButton
            name={project.name}
            question={t.projects.removeQuestion}
            removed={t.projects.removed(project.name)}
            missing={t.projects.missing}
            onConfirm={() => deleteProject(project.id)}
            refresh={() =>
              Promise.all([refresh(), client.invalidateQueries({ queryKey: [TASKS_KEY] })])
            }
            onDeleted={onDeleted}
          />
        )}
      </footer>
    </Dialog>
  );
}
