import { type Generated, Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { AppConfig } from '../../config.js';
import type { TaskStatus } from '../../tasks/domain/task.js';
import type { EventEnvelope } from '../application/events.js';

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
  'app.tasks': {
    id: string;
    user_id: string;
    title: string;
    description: string;
    status: TaskStatus;
    version: number;
    idempotency_key: string | null;
    idempotency_fingerprint: string | null;
    created_at: Date;
    updated_at: Date;
    completed_at: Date | null;
  };
  'app.report_requests': { id: string; user_id: string; requested_at: Date };
  'app.outbox': {
    id: Generated<string>;
    event_id: string;
    type: string;
    payload: EventEnvelope;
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

export type Db = Kysely<Database>;
export const DB = Symbol('Database');

export function createDb(config: AppConfig['db'], onIdleError: (error: Error) => void): Db {
  const pool = new pg.Pool({
    ...config,
    max: 10,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 5_000,
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on('error', onIdleError);
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
