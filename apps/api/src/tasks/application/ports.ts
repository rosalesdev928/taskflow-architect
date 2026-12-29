import type { Task, TaskStatus } from '../domain/task.js';

export interface TaskCursor {
  createdAt: Date;
  id: string;
}

export interface TaskQuery {
  userId: string;
  status?: TaskStatus | undefined;
  after?: TaskCursor | undefined;
  limit: number;
}

export interface TaskRepository {
  /** Returns the original task when the user already used this idempotency key. */
  insert(task: Task, idempotencyKey?: string): Promise<{ task: Task; created: boolean }>;
  find(userId: string, id: string): Promise<Task | null>;
  /** Newest first. */
  list(query: TaskQuery): Promise<Task[]>;
  /** False when the stored version is no longer `expectedVersion`. */
  update(task: Task, expectedVersion: number): Promise<boolean>;
  delete(userId: string, id: string): Promise<boolean>;
}

export const TASK_REPOSITORY = Symbol('TaskRepository');
