import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { type Activity, getActivity, type TaskContent } from '../api';
import { describeError, formatDateTime } from '../format';
import { ErrorNotice } from '../ui';
import { STATUS_LABELS } from './labels';
import { TASKS_KEY } from './useTaskCache';

const FIELDS: Record<keyof TaskContent, string> = {
  title: 'el título',
  description: 'la descripción',
  priority: 'la prioridad',
  dueDate: 'la fecha límite',
  labels: 'las etiquetas',
  checklist: 'los pasos',
  projectId: 'el proyecto',
};
const list = new Intl.ListFormat('es');

function describe(activity: Activity): string {
  switch (activity.type) {
    case 'created':
      return 'Creaste la tarea';
    case 'status_changed':
      return `La pasaste de ${STATUS_LABELS[activity.from].toLowerCase()} a ${STATUS_LABELS[activity.to].toLowerCase()}`;
    case 'edited':
      return `Cambiaste ${list.format(activity.fields.map((field) => FIELDS[field]))}`;
  }
}

/** Asked for only when the user opens it. */
export function History({ taskId }: { taskId: string }) {
  const [isOpen, setOpen] = useState(false);
  const { data, error, isPending, isError, refetch } = useQuery({
    queryKey: [TASKS_KEY, 'activity', taskId],
    queryFn: ({ signal }) => getActivity(taskId, signal),
    enabled: isOpen,
  });
  return (
    <details className="history" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Historial</summary>
      {isError ? (
        <ErrorNotice onRetry={() => void refetch()}>{describeError(error)}</ErrorNotice>
      ) : isPending ? (
        <p className="meta">Cargando…</p>
      ) : data.items.length === 0 ? (
        <p className="meta">Aún no hay cambios registrados.</p>
      ) : (
        <ol>
          {data.items.map((activity) => (
            <li key={activity.at + activity.type}>
              {describe(activity)}
              <time dateTime={activity.at}>{formatDateTime(activity.at)}</time>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
