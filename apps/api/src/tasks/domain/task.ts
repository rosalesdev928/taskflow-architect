import { AppError } from '../../shared/domain/app-error.js';

export const TASK_STATUSES = ['pending', 'in_progress', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const MAX_LABELS = 5;
export const MAX_CHECKLIST_ITEMS = 30;

export interface ChecklistItem {
  readonly text: string;
  readonly done: boolean;
}

export interface Task {
  readonly id: string;
  readonly userId: string;
  readonly title: string;
  readonly description: string;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  /** A calendar day, YYYY-MM-DD: the same one in every time zone. */
  readonly dueDate: string | null;
  readonly labels: readonly string[];
  readonly checklist: readonly ChecklistItem[];
  readonly projectId: string | null;
  /** A decimal number. The tasks of a column go from the highest to the lowest. */
  readonly position: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly completedAt: Date | null;
}

export interface TaskChanges {
  title?: string | undefined;
  description?: string | undefined;
  priority?: TaskPriority | undefined;
  dueDate?: string | null | undefined;
  labels?: readonly string[] | undefined;
  checklist?: readonly ChecklistItem[] | undefined;
  projectId?: string | null | undefined;
}

export interface NewTask extends TaskChanges {
  id: string;
  userId: string;
  title: string;
}

export function createTask(input: NewTask, now: Date): Task {
  return {
    id: input.id,
    userId: input.userId,
    title: normalizeTitle(input.title),
    description: input.description ?? '',
    status: 'pending',
    priority: input.priority ?? 'medium',
    dueDate: input.dueDate ?? null,
    labels: normalizeLabels(input.labels ?? []),
    checklist: normalizeChecklist(input.checklist ?? []),
    projectId: input.projectId ?? null,
    // New tasks go first.
    position: String(now.getTime()),
    version: 1,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

export function editTask(task: Task, changes: TaskChanges, now: Date): Task {
  return {
    ...task,
    title: changes.title === undefined ? task.title : normalizeTitle(changes.title),
    description: changes.description ?? task.description,
    priority: changes.priority ?? task.priority,
    dueDate: changes.dueDate === undefined ? task.dueDate : changes.dueDate,
    labels: changes.labels ? normalizeLabels(changes.labels) : task.labels,
    checklist: changes.checklist ? normalizeChecklist(changes.checklist) : task.checklist,
    projectId: changes.projectId === undefined ? task.projectId : changes.projectId,
    version: task.version + 1,
    updatedAt: now,
  };
}

export function changeTaskStatus(task: Task, status: TaskStatus, now: Date): Task {
  if (task.status === status) {
    throw new AppError('conflict', `The task is already ${status}`);
  }
  return {
    ...task,
    status,
    version: task.version + 1,
    updatedAt: now,
    completedAt: status === 'completed' ? now : null,
  };
}

function normalizeTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === '') throw new AppError('invalid', 'The title cannot be empty');
  return trimmed;
}

/** Puts a task somewhere in a column, which can be the one where it already is. */
export function placeTask(task: Task, status: TaskStatus, position: string, now: Date): Task {
  const moved =
    task.status === status
      ? { ...task, version: task.version + 1, updatedAt: now }
      : changeTaskStatus(task, status, now);
  return { ...moved, position };
}

const normalizeChecklist = (items: readonly ChecklistItem[]): ChecklistItem[] =>
  items.map(({ text, done }) => ({ text: text.trim(), done })).filter(({ text }) => text !== '');

/** Drops blanks and repeated labels; "Web" and "web" are the same one. */
function normalizeLabels(labels: readonly string[]): string[] {
  const unique = new Map<string, string>();
  for (const label of labels.map((value) => value.trim())) {
    const key = label.toLowerCase();
    if (label !== '' && !unique.has(key)) unique.set(key, label);
  }
  if (unique.size > MAX_LABELS) {
    throw new AppError('invalid', `A task can have up to ${MAX_LABELS} labels`);
  }
  return [...unique.values()];
}
