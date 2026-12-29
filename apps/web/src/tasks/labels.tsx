import { CalendarDays, ChevronsDown, ChevronsUp, ListChecks } from 'lucide-react';
import type { Task, TaskPriority, TaskStatus } from '../api';
import { describeDueDate } from '../format';
import { useProjects } from '../projects/useProjects';

export const STATUS_LABELS: Record<TaskStatus, string> = {
  pending: 'Pendiente',
  in_progress: 'En progreso',
  completed: 'Completada',
};

export const PRIORITIES: { id: TaskPriority; label: string }[] = [
  { id: 'high', label: 'Prioridad alta' },
  { id: 'medium', label: 'Prioridad media' },
  { id: 'low', label: 'Prioridad baja' },
];

const PRIORITY_MARKS = {
  high: { label: 'Alta', Icon: ChevronsUp },
  low: { label: 'Baja', Icon: ChevronsDown },
};

export function PriorityMark({ priority }: { priority: TaskPriority }) {
  // The usual one says nothing, so it would only be noise.
  if (priority === 'medium') return null;
  const { label, Icon } = PRIORITY_MARKS[priority];
  return (
    <span className={`mark priority priority-${priority}`}>
      <Icon aria-hidden="true" />
      <span className="visually-hidden">Prioridad </span>
      {label}
    </span>
  );
}

export function DueMark({ task: { dueDate, status } }: { task: Task }) {
  if (!dueDate) return null;
  const { text, state } = describeDueDate(dueDate, status === 'completed');
  return (
    <span className={`mark due due-${state}`}>
      <CalendarDays aria-hidden="true" />
      <time dateTime={dueDate}>{text}</time>
    </span>
  );
}

export function StepsMark({ steps }: { steps: Task['checklist'] }) {
  if (steps.length === 0) return null;
  const done = steps.filter((step) => step.done).length;
  return (
    <span
      className={`mark steps-mark${done === steps.length ? ' steps-done' : ''}`}
      title="Pasos completados"
    >
      <ListChecks aria-hidden="true" />
      <span className="visually-hidden">Pasos completados: </span>
      {done}/{steps.length}
    </span>
  );
}

export function ProjectMark({ id }: { id: string | null }) {
  const project = useProjects().data?.find((candidate) => candidate.id === id);
  if (!project) return null;
  return (
    <span className="mark project-mark">
      <i className={`dot dot-${project.color}`} />
      <span className="visually-hidden">Proyecto </span>
      {project.name}
    </span>
  );
}

const LABEL_COLORS = 6;

/** The same label always gets the same color. */
export function Label({ name }: { name: string }) {
  let hash = 0;
  for (const character of name.toLowerCase()) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return <span className={`label label-${hash % LABEL_COLORS}`}>{name}</span>;
}
