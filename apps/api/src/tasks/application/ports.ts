import type { EventOutbox } from '../../shared/application/events.js';
import type { Activity } from '../domain/activity.js';
import type { Task, TaskPriority, TaskStatus } from '../domain/task.js';

export interface TaskCursor {
  position: string;
  id: string;
}

export interface TaskQuery {
  userId: string;
  status?: TaskStatus | undefined;
  priority?: TaskPriority | undefined;
  projectId?: string | undefined;
  /** Text to find in the title, the description or a label. */
  search?: string | undefined;
  after?: TaskCursor | undefined;
  limit: number;
}

export interface SummaryQuery {
  userId: string;
  projectId?: string | undefined;
  /** Decides when a day starts for the user. */
  timeZone: string;
}

export interface TaskSummary {
  byStatus: Record<TaskStatus, number>;
  /** Not completed and due before today. */
  overdue: number;
  /** The last 14 days, oldest first, including those without tasks. */
  completedByDay: { date: string; count: number }[];
}

export interface Idempotency {
  key: string;
  /** Identifies the content of the request that used the key. */
  fingerprint: string;
}

export type InsertResult = { task: Task; created: boolean };

export interface TaskRepository {
  /**
   * Returns the original task when the user repeats a request, or 'key_reused'
   * when the same key arrives with different content.
   */
  insert(task: Task, idempotency?: Idempotency): Promise<InsertResult | 'key_reused'>;
  find(userId: string, id: string): Promise<Task | null>;
  /** Nobody else can change the task until the unit of work ends. */
  findForUpdate(userId: string, id: string): Promise<Task | null>;
  /** In the order chosen by the user; new tasks go first. */
  list(query: TaskQuery): Promise<Task[]>;
  summarize(query: SummaryQuery, now: Date): Promise<TaskSummary>;
  /**
   * The position for `task` right after another one of a column, or first if it is null.
   * Returns null when that other task is not in the column.
   */
  positionAfter(task: Task, status: TaskStatus, afterId: string | null): Promise<string | null>;
  /** False when the stored version is no longer `expectedVersion`. */
  update(task: Task, expectedVersion: number): Promise<boolean>;
  /** Returns the deleted task, or null when there was none. */
  delete(userId: string, id: string): Promise<Task | null>;
}

export interface ActivityLog {
  append(taskId: string, activity: Activity): Promise<void>;
  /** Newest first. */
  list(taskId: string, limit: number): Promise<Activity[]>;
}

/** What a task change writes in one transaction. */
export interface TaskStores {
  tasks: TaskRepository;
  activity: ActivityLog;
  events: EventOutbox;
}
