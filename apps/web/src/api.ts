import { request } from './session';

export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export type TaskPriority = 'low' | 'medium' | 'high';

export interface ChecklistItem {
  text: string;
  done: boolean;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** A calendar day, YYYY-MM-DD. */
  dueDate: string | null;
  labels: string[];
  checklist: ChecklistItem[];
  projectId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export type TaskContent = Pick<
  Task,
  'title' | 'description' | 'priority' | 'dueDate' | 'labels' | 'checklist' | 'projectId'
>;

export type Activity = { at: string } & (
  | { type: 'created' }
  | { type: 'edited'; fields: (keyof TaskContent)[] }
  | { type: 'status_changed'; from: TaskStatus; to: TaskStatus }
);

export type ProjectColor = 'slate' | 'blue' | 'teal' | 'green' | 'amber' | 'red' | 'violet';

export interface Project {
  id: string;
  name: string;
  color: ProjectColor;
}

export interface TaskFilters {
  status?: TaskStatus | null;
  /** Null for the tasks of every project. */
  projectId: string | null;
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
  { status, projectId, priority, search }: TaskFilters,
  cursor: string | null,
  signal: AbortSignal,
): Promise<TaskPage> {
  const query = new URLSearchParams({ limit: '20' });
  if (status) query.set('status', status);
  if (projectId) query.set('projectId', projectId);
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

export const editTask = ({ id, version }: Task, content: Partial<TaskContent>): Promise<Task> =>
  request(`/tasks/${id}`, { method: 'PATCH', body: { version, ...content } });

/** Puts a task in a column, right after another one, or first. */
export const placeTask = (
  { id, version }: Task,
  status: TaskStatus,
  afterId: string | null,
): Promise<Task> =>
  request(`/tasks/${id}/place`, { method: 'PATCH', body: { version, status, afterId } });

export const getActivity = (id: string, signal: AbortSignal): Promise<{ items: Activity[] }> =>
  request(`/tasks/${id}/activity`, { signal });

export const deleteTask = (id: string): Promise<void> =>
  request(`/tasks/${id}`, { method: 'DELETE' });

export function getSummary(projectId: string | null, signal: AbortSignal): Promise<TaskSummary> {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const query = new URLSearchParams({ timeZone });
  if (projectId) query.set('projectId', projectId);
  return request(`/tasks/summary?${query}`, { signal });
}

export const listProjects = (signal: AbortSignal): Promise<{ items: Project[] }> =>
  request('/projects', { signal });

export const saveProject = ({ id, ...content }: Omit<Project, 'id'> & { id?: string }) =>
  request<Project>(id ? `/projects/${id}` : '/projects', {
    method: id ? 'PATCH' : 'POST',
    body: content,
  });

export const deleteProject = (id: string): Promise<void> =>
  request(`/projects/${id}`, { method: 'DELETE' });

export const getMe = (signal: AbortSignal): Promise<{ id: string; email: string }> =>
  request('/users/me', { signal });

export const requestReport = (): Promise<Report> => request('/reports', { method: 'POST' });

export const getReport = (id: string, signal: AbortSignal): Promise<Report> =>
  request(`/reports/${id}`, { signal });
