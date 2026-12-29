import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { deleteProject, type Project, type ProjectColor, saveProject } from '../api';
import { describeError, rejectedField } from '../format';
import { hasStatus } from '../http';
import { useNotify } from '../notify';
import { TASKS_KEY } from '../tasks/useTaskCache';
import { DeleteButton, Dialog, ErrorNotice, Field } from '../ui';
import { PROJECT_COLORS, PROJECTS_KEY } from './useProjects';

interface ProjectDialogProps {
  /** Null to create one. */
  project: Project | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
  onDeleted: () => void;
}

export function ProjectDialog({ project, onClose, onSaved, onDeleted }: ProjectDialogProps) {
  const client = useQueryClient();
  const notify = useNotify();
  const [unnamed, setUnnamed] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: PROJECTS_KEY });

  const save = useMutation({
    mutationFn: saveProject,
    onSuccess: async (saved) => {
      await refresh();
      notify(project ? 'Guardamos los cambios.' : `Creaste el proyecto «${saved.name}».`);
      onSaved(saved);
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
    <Dialog title={project ? 'Editar proyecto' : 'Nuevo proyecto'} onClose={onClose} isSmall>
      <form id="project-form" className="stack" onSubmit={submit} noValidate>
        <Field
          id="project-name"
          name="name"
          label="Nombre"
          maxLength={60}
          required
          autoComplete="off"
          defaultValue={project?.name}
          error={
            unnamed || rejectedField(save.error, 'name')
              ? 'Escribe un nombre de hasta 60 caracteres.'
              : undefined
          }
        />
        <fieldset className="colors">
          <legend>Color</legend>
          {PROJECT_COLORS.map(({ id, label }) => (
            <label key={id} title={label}>
              <input
                className="color-choice"
                type="radio"
                name="color"
                value={id}
                defaultChecked={id === (project?.color ?? 'blue')}
              />
              <i className={`dot dot-${id}`} />
              <span className="visually-hidden">{label}</span>
            </label>
          ))}
        </fieldset>
      </form>
      {save.isError && (
        <ErrorNotice>
          {hasStatus(save.error, 409)
            ? 'Llegaste al máximo de proyectos. Elimina uno para crear otro.'
            : hasStatus(save.error, 404)
              ? 'Este proyecto ya no existe.'
              : describeError(save.error)}
        </ErrorNotice>
      )}
      <footer className="dialog-actions">
        <button
          type="submit"
          form="project-form"
          className="primary"
          aria-disabled={save.isPending}
        >
          {save.isPending ? 'Guardando…' : project ? 'Guardar cambios' : 'Crear proyecto'}
        </button>
        {project && (
          <DeleteButton
            question="¿Eliminar este proyecto? Sus tareas se conservan, sin proyecto."
            missing="Este proyecto ya no existe."
            onConfirm={() => deleteProject(project.id)}
            onDeleted={async () => {
              await Promise.all([refresh(), client.invalidateQueries({ queryKey: [TASKS_KEY] })]);
              notify(`Eliminaste el proyecto «${project.name}».`);
              onDeleted();
            }}
          />
        )}
      </footer>
    </Dialog>
  );
}
