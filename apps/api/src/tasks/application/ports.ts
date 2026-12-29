import type { EventOutbox } from '../../shared/application/events.js';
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
  /** Newest first. */
  list(query: TaskQuery): Promise<Task[]>;
  /** False when the stored version is no longer `expectedVersion`. */
  update(task: Task, expectedVersion: number): Promise<boolean>;
  /** Returns the deleted task, or null when there was none. */
  delete(userId: string, id: string): Promise<Task | null>;
}

/** What a task change writes in one transaction. */
export interface TaskStores {
  tasks: TaskRepository;
  events: EventOutbox;
}
