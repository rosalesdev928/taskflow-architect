import { sql } from 'kysely';
import { type Migration, Migrator } from 'kysely/migration';
import type { Db } from './database.js';

const migrations: Record<string, Migration> = {
  '001_users_sessions_tasks': {
    async up(db) {
      await sql`
        REVOKE ALL ON app.kysely_migration, app.kysely_migration_lock FROM taskflow_api
      `.execute(db);
      await sql`
        CREATE TABLE app.users (
          id uuid PRIMARY KEY,
          email text NOT NULL,
          password_hash text NOT NULL,
          created_at timestamptz(3) NOT NULL
        )
      `.execute(db);
      await sql`CREATE UNIQUE INDEX users_email_key ON app.users (lower(email))`.execute(db);
      await sql`
        CREATE TABLE app.refresh_sessions (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
          family_id uuid NOT NULL,
          token_hash text NOT NULL UNIQUE,
          expires_at timestamptz(3) NOT NULL,
          used_at timestamptz(3),
          revoked_at timestamptz(3)
        )
      `.execute(db);
      await sql`CREATE INDEX refresh_sessions_family_idx ON app.refresh_sessions (family_id)`.execute(
        db,
      );
      await sql`CREATE INDEX refresh_sessions_user_idx ON app.refresh_sessions (user_id)`.execute(
        db,
      );
      // Millisecond precision matches JavaScript dates, so cursors compare exactly.
      await sql`
        CREATE TABLE app.tasks (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
          title text NOT NULL CHECK (title <> ''),
          description text NOT NULL,
          status text NOT NULL CHECK (status IN ('pending', 'in_progress', 'completed')),
          version integer NOT NULL CHECK (version > 0),
          idempotency_key text,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          completed_at timestamptz(3),
          CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
          UNIQUE (user_id, idempotency_key)
        )
      `.execute(db);
      await sql`
        CREATE INDEX tasks_user_created_idx ON app.tasks (user_id, created_at DESC, id DESC)
      `.execute(db);
      await sql`
        CREATE INDEX tasks_user_status_created_idx
          ON app.tasks (user_id, status, created_at DESC, id DESC)
      `.execute(db);
    },
  },
  '002_idempotency_fingerprint': {
    async up(db) {
      await sql`ALTER TABLE app.tasks ADD COLUMN idempotency_fingerprint text`.execute(db);
    },
  },
  '003_outbox_and_reports': {
    async up(db) {
      await sql`
        CREATE TABLE app.outbox (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          event_id uuid NOT NULL UNIQUE,
          type text NOT NULL,
          payload jsonb NOT NULL,
          created_at timestamptz(3) NOT NULL DEFAULT now(),
          published_at timestamptz(3)
        )
      `.execute(db);
      await sql`
        CREATE INDEX outbox_pending_idx ON app.outbox (id) WHERE published_at IS NULL
      `.execute(db);
      await sql`
        CREATE INDEX outbox_published_idx ON app.outbox (published_at)
          WHERE published_at IS NOT NULL
      `.execute(db);
      await sql`
        CREATE TABLE app.report_requests (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
          requested_at timestamptz(3) NOT NULL
        )
      `.execute(db);
      await sql`CREATE INDEX report_requests_user_idx ON app.report_requests (user_id)`.execute(db);
      await sql`
        CREATE TABLE analytics.reports (
          report_id uuid PRIMARY KEY,
          user_id uuid NOT NULL,
          status text NOT NULL CHECK (status IN ('completed', 'failed')),
          pending integer,
          completed integer,
          avg_resolution_seconds double precision,
          generated_at timestamptz(3) NOT NULL,
          error text,
          CHECK (status = 'failed' OR (pending IS NOT NULL AND completed IS NOT NULL))
        )
      `.execute(db);
      await sql`GRANT SELECT ON analytics.reports TO taskflow_api`.execute(db);
    },
  },
  '004_task_facts': {
    async up(db) {
      await sql`
        CREATE TABLE analytics.task_facts (
          task_id uuid PRIMARY KEY,
          user_id uuid NOT NULL,
          version integer NOT NULL,
          created_at timestamptz(3) NOT NULL,
          completed_at timestamptz(3),
          deleted_at timestamptz(3)
        )
      `.execute(db);
      await sql`
        CREATE INDEX task_facts_user_idx ON analytics.task_facts (user_id)
          INCLUDE (created_at, completed_at) WHERE deleted_at IS NULL
      `.execute(db);
    },
  },
  '005_outbox_traceparent': {
    async up(db) {
      await sql`ALTER TABLE app.outbox ADD COLUMN traceparent text`.execute(db);
    },
  },
  '006_reports_user_index': {
    async up(db) {
      await sql`CREATE INDEX reports_user_idx ON analytics.reports (user_id)`.execute(db);
    },
  },
  '007_task_planning': {
    async up(db) {
      await sql`
        ALTER TABLE app.tasks
          ADD COLUMN priority text NOT NULL DEFAULT 'medium'
            CHECK (priority IN ('low', 'medium', 'high')),
          ADD COLUMN due_date date,
          ADD COLUMN labels text[] NOT NULL DEFAULT '{}' CHECK (cardinality(labels) <= 5)
      `.execute(db);
    },
  },
  '008_projects': {
    async up(db) {
      await sql`
        CREATE TABLE app.projects (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
          name text NOT NULL CHECK (name <> ''),
          color text NOT NULL,
          created_at timestamptz(3) NOT NULL,
          UNIQUE (user_id, id)
        )
      `.execute(db);
      // The user is part of the key, so a task can never point to someone else's project.
      await sql`
        ALTER TABLE app.tasks
          ADD COLUMN project_id uuid,
          ADD CONSTRAINT tasks_project_fkey FOREIGN KEY (user_id, project_id)
            REFERENCES app.projects (user_id, id) ON DELETE SET NULL (project_id),
          ADD COLUMN checklist jsonb NOT NULL DEFAULT '[]'
      `.execute(db);
    },
  },
  '009_task_order': {
    async up(db) {
      // Starts as the creation time, so the order that users already see does not change.
      await sql`
        ALTER TABLE app.tasks ADD COLUMN position numeric NOT NULL
          DEFAULT floor(extract(epoch FROM clock_timestamp()) * 1000)
      `.execute(db);
      await sql`
        UPDATE app.tasks SET position = floor(extract(epoch FROM created_at) * 1000)
      `.execute(db);
      await sql`DROP INDEX app.tasks_user_created_idx, app.tasks_user_status_created_idx`.execute(
        db,
      );
      await sql`
        CREATE INDEX tasks_user_position_idx ON app.tasks (user_id, position DESC, id DESC)
      `.execute(db);
      await sql`
        CREATE INDEX tasks_user_status_position_idx
          ON app.tasks (user_id, status, position DESC, id DESC)
      `.execute(db);
      await sql`
        CREATE INDEX tasks_project_position_idx
          ON app.tasks (user_id, project_id, status, position DESC, id DESC)
          WHERE project_id IS NOT NULL
      `.execute(db);
    },
  },
  '010_task_activity': {
    async up(db) {
      await sql`
        CREATE TABLE app.task_activity (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          task_id uuid NOT NULL REFERENCES app.tasks ON DELETE CASCADE,
          occurred_at timestamptz(3) NOT NULL,
          details jsonb NOT NULL
        )
      `.execute(db);
      await sql`CREATE INDEX task_activity_task_idx ON app.task_activity (task_id, id DESC)`.execute(
        db,
      );
    },
  },
};

/** Applies pending migrations and returns their names. */
export async function migrate(db: Db): Promise<string[]> {
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
    migrationTableSchema: 'app',
  });
  const { error, results } = await migrator.migrateToLatest();
  if (error) throw error;
  return (results ?? []).map((result) => result.migrationName);
}
