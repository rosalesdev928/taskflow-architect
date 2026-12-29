import { request } from './session';

export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export type TaskContent = Pick<Task, 'title' | 'description'>;

export interface TaskPage {
  items: Task[];
  nextCursor: string | null;
}

export interface Report {
  id: string;
  status: 'pending' | 'completed' | 'failed';
  requestedAt: string;
  generatedAt: string | null;
  metrics: { pending: number; completed: number; avgResolutionSeconds: number | null } | null;
}

export function listTasks(
  status: TaskStatus | null,
  cursor: string | null,
  signal: AbortSignal,
): Promise<TaskPage> {
  const query = new URLSearchParams({ limit: '20' });
  if (status) query.set('status', status);
  if (cursor) query.set('cursor', cursor);
  return request(`/tasks?${query}`, { signal });
}

export const getTask = (id: string): Promise<Task> => request(`/tasks/${id}`);

export const createTask = (content: TaskContent, idempotencyKey: string): Promise<Task> =>
  request('/tasks', {
    method: 'POST',
    body: content,
    headers: { 'idempotency-key': idempotencyKey },
  });

export const editTask = ({ id, version }: Task, content: TaskContent): Promise<Task> =>
  request(`/tasks/${id}`, { method: 'PATCH', body: { version, ...content } });

export const changeTaskStatus = ({ id, version }: Task, status: TaskStatus): Promise<Task> =>
  request(`/tasks/${id}/status`, { method: 'PATCH', body: { version, status } });

export const deleteTask = (id: string): Promise<void> =>
  request(`/tasks/${id}`, { method: 'DELETE' });

export const requestReport = (): Promise<Report> => request('/reports', { method: 'POST' });

export const getReport = (id: string, signal: AbortSignal): Promise<Report> =>
  request(`/reports/${id}`, { signal });
