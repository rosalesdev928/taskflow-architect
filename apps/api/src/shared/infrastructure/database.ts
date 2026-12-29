import { type ColumnType, type Generated, Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import type { AppConfig } from '../../config.js';
import type { ProjectColor } from '../../projects/domain/project.js';
import type { Activity } from '../../tasks/domain/activity.js';
import type { ChecklistItem, TaskPriority, TaskStatus } from '../../tasks/domain/task.js';
import type { EventEnvelope } from '../application/events.js';
import { AppError } from '../domain/app-error.js';

export interface Database {
  'app.users': { id: string; email: string; password_hash: string; created_at: Date };
  'app.refresh_sessions': {
    id: string;
    user_id: string;
    family_id: string;
    token_hash: string;
    expires_at: Date;
    used_at: Date | null;
    revoked_at: Date | null;
  };
  'app.projects': {
    id: string;
    user_id: string;
    name: string;
    color: ProjectColor;
    created_at: Date;
  };
  'app.tasks': {
    id: string;
    user_id: string;
    project_id: string | null;
    title: string;
    description: string;
    status: TaskStatus;
    priority: TaskPriority;
    /** A calendar day, YYYY-MM-DD. */
    due_date: string | null;
    labels: string[];
    /** Written as text, because the driver turns arrays into PostgreSQL arrays. */
    checklist: ColumnType<ChecklistItem[], string, string>;
    /** An exact decimal, so there is always room between two tasks. */
    position: string;
    version: number;
    idempotency_key: string | null;
    idempotency_fingerprint: string | null;
    created_at: Date;
    updated_at: Date;
    completed_at: Date | null;
  };
  'app.task_activity': {
    id: Generated<string>;
    task_id: string;
    occurred_at: Date;
    details: ColumnType<Omit<Activity, 'at'>, string, never>;
  };
  'app.report_requests': { id: string; user_id: string; requested_at: Date };
  'app.outbox': {
    id: Generated<string>;
    event_id: string;
    type: string;
    payload: EventEnvelope;
    /** W3C trace context of the request that caused the event. */
    traceparent: string | null;
    created_at: Generated<Date>;
    published_at: Date | null;
  };
  /** Written by the worker; the API role can only read it. */
  'analytics.reports': {
    report_id: string;
    user_id: string;
    status: 'completed' | 'failed';
    pending: number | null;
    completed: number | null;
    avg_resolution_seconds: number | null;
    generated_at: Date;
    error: string | null;
  };
}

// A calendar day has no time zone, so it must not become a JavaScript date.
pg.types.setTypeParser(pg.types.builtins.DATE, (day) => day);

export type Db = Kysely<Database>;
export const DB = Symbol('Database');

export function createDb(config: AppConfig['db'], onConnectionError: (error: Error) => void): Db {
  const pool = new pg.Pool({
    ...config,
    max: 10,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 5_000,
    // The server cannot enforce its own limit when it stops answering.
    query_timeout: 10_000,
    // Frees the rows held by a process that froze or vanished mid-transaction.
    // Longer than the relay can take to publish a batch.
    idle_in_transaction_session_timeout: 30_000,
    maxLifetimeSeconds: 300,
    keepAlive: true,
  });
  // The pool only watches idle connections. One lost in the middle of a
  // transaction would otherwise end the process.
  pool.on('connect', (client) => client.on('error', onConnectionError));
  pool.on('error', () => undefined); // Already reported by the client's own listener.
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

/** Makes the transactions of a user that take this lock run one after another. */
export async function lockForUser(tx: Db, userId: string): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`.execute(tx);
}

/** For what a user creates: their token outlives an account that was removed. */
export function rejectRemovedAccount(error: unknown): never {
  if (error instanceof pg.DatabaseError && error.constraint?.endsWith('_user_id_fkey')) {
    throw new AppError('unauthorized', 'The account no longer exists');
  }
  throw error;
}
