import { CalendarDays, ChevronsDown, ChevronsUp, ListChecks } from 'lucide-react';
import type { Task, TaskPriority, TaskStatus } from '../api';
import { describeDueDate } from '../format';
import { t } from '../i18n';
import { useProjects } from '../projects/useProjects';

export const STATUSES: TaskStatus[] = ['pending', 'in_progress', 'completed'];
export const PRIORITIES: TaskPriority[] = ['high', 'medium', 'low'];
const PRIORITY_ICONS = { high: ChevronsUp, low: ChevronsDown };

export function PriorityMark({ priority }: { priority: TaskPriority }) {
  // The usual one says nothing, so it would only be noise.
  if (priority === 'medium') return null;
  const Icon = PRIORITY_ICONS[priority];
  return (
    <span className={`mark priority priority-${priority}`}>
      <Icon aria-hidden="true" />
      <span className="visually-hidden">{t.fields.priority} </span>
      {t.fields.priorityMarks[priority]}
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
      title={t.fields.stepsDone}
    >
      <ListChecks aria-hidden="true" />
      <span className="visually-hidden">{t.fields.stepsDone}: </span>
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
      <span className="visually-hidden">{t.fields.project} </span>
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
