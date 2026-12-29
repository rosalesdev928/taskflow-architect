import { AppError } from '../../shared/domain/app-error.js';

export const TASK_STATUSES = ['pending', 'in_progress', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Task {
  readonly id: string;
  readonly userId: string;
  readonly title: string;
  readonly description: string;
  readonly status: TaskStatus;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly completedAt: Date | null;
}

const ALLOWED_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  pending: ['in_progress', 'completed'],
  in_progress: ['pending', 'completed'],
  completed: ['pending'],
};

export interface NewTask {
  id: string;
  userId: string;
  title: string;
  description?: string | undefined;
}

export function createTask(input: NewTask, now: Date): Task {
  return {
    id: input.id,
    userId: input.userId,
    title: normalizeTitle(input.title),
    description: input.description ?? '',
    status: 'pending',
    version: 1,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

export interface TaskChanges {
  title?: string | undefined;
  description?: string | undefined;
}

export function editTask(task: Task, changes: TaskChanges, now: Date): Task {
  return {
    ...task,
    title: changes.title === undefined ? task.title : normalizeTitle(changes.title),
    description: changes.description ?? task.description,
    version: task.version + 1,
    updatedAt: now,
  };
}

export function changeTaskStatus(task: Task, status: TaskStatus, now: Date): Task {
  if (!ALLOWED_TRANSITIONS[task.status].includes(status)) {
    throw new AppError('conflict', `A ${task.status} task cannot change to ${status}`);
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
