import { request } from './session';

export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export type TaskPriority = 'low' | 'medium' | 'high';

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** A calendar day, YYYY-MM-DD. */
  dueDate: string | null;
  labels: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export type TaskContent = Pick<Task, 'title' | 'description' | 'priority' | 'dueDate' | 'labels'>;

export interface TaskFilters {
  status?: TaskStatus | null;
  priority: TaskPriority | null;
  search: string;
}

export interface TaskSummary {
  byStatus: Record<TaskStatus, number>;
  overdue: number;
  completedByDay: { date: string; count: number }[];
}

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
  { status, priority, search }: TaskFilters,
  cursor: string | null,
  signal: AbortSignal,
): Promise<TaskPage> {
  const query = new URLSearchParams({ limit: '20' });
  if (status) query.set('status', status);
  if (priority) query.set('priority', priority);
  if (search) query.set('search', search);
  if (cursor) query.set('cursor', cursor);
  return request(`/tasks?${query}`, { signal });
}

export const getTask = (id: string): Promise<Task> => request(`/tasks/${id}`);

export const createTask = (content: Partial<TaskContent>, idempotencyKey: string): Promise<Task> =>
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

export function getSummary(signal: AbortSignal): Promise<TaskSummary> {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return request(`/tasks/summary?${new URLSearchParams({ timeZone })}`, { signal });
}

export const getMe = (signal: AbortSignal): Promise<{ id: string; email: string }> =>
  request('/users/me', { signal });

export const requestReport = (): Promise<Report> => request('/reports', { method: 'POST' });

export const getReport = (id: string, signal: AbortSignal): Promise<Report> =>
  request(`/reports/${id}`, { signal });
