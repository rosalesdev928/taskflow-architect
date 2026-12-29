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
