import { CalendarDays, ChevronsDown, ChevronsUp, Equal } from 'lucide-react';
import type { Task, TaskPriority, TaskStatus } from '../api';
import { describeDueDate } from '../format';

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
  medium: { label: 'Media', Icon: Equal },
  low: { label: 'Baja', Icon: ChevronsDown },
};

export function PriorityMark({ priority }: { priority: TaskPriority }) {
  const { label, Icon } = PRIORITY_MARKS[priority];
  return (
    <span className={`mark priority-${priority}`}>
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
    <span className={`mark due-${state}`}>
      <CalendarDays aria-hidden="true" />
      <time dateTime={dueDate}>{text}</time>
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
