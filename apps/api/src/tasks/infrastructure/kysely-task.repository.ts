import { type Selectable, sql } from 'kysely';
import { AppError } from '../../shared/domain/app-error.js';
import type { Database, Db } from '../../shared/infrastructure/database.js';
import type {
  Idempotency,
  InsertResult,
  TaskQuery,
  TaskRepository,
  TaskSummary,
} from '../application/ports.js';
import type { Task } from '../domain/task.js';

const MAX_INSERT_ATTEMPTS = 3;

export class KyselyTaskRepository implements TaskRepository {
  constructor(private readonly db: Db) {}

  async insert(task: Task, idempotency?: Idempotency): Promise<InsertResult | 'key_reused'> {
    // Another pass is needed only if the original task is deleted between both statements.
    for (let attempt = 0; attempt < MAX_INSERT_ATTEMPTS; attempt++) {
      const inserted = await this.db
        .insertInto('app.tasks')
        .values({
          ...toRow(task),
          idempotency_key: idempotency?.key ?? null,
          idempotency_fingerprint: idempotency?.fingerprint ?? null,
        })
        .onConflict((conflict) => conflict.columns(['user_id', 'idempotency_key']).doNothing())
        .returning('id')
        .executeTakeFirst();
      if (inserted || !idempotency) return { task, created: true };

      const original = await this.db
        .selectFrom('app.tasks')
        .selectAll()
        .where('user_id', '=', task.userId)
        .where('idempotency_key', '=', idempotency.key)
        .executeTakeFirst();
      if (original) {
        if (original.idempotency_fingerprint !== idempotency.fingerprint) return 'key_reused';
        return { task: toTask(original), created: false };
      }
    }
    throw new AppError('conflict', 'The task is being deleted; try again');
  }

  async find(userId: string, id: string): Promise<Task | null> {
    const row = await this.db
      .selectFrom('app.tasks')
      .selectAll()
      .where('id', '=', id)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? toTask(row) : null;
  }

  async list({ userId, status, priority, search, after, limit }: TaskQuery): Promise<Task[]> {
    let query = this.db.selectFrom('app.tasks').selectAll().where('user_id', '=', userId);
    if (status) query = query.where('status', '=', status);
    if (priority) query = query.where('priority', '=', priority);
    if (search) {
      const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      query = query.where((is) =>
        is.or([
          is('title', 'ilike', pattern),
          is('description', 'ilike', pattern),
          sql<boolean>`EXISTS (SELECT FROM unnest(labels) label WHERE label ILIKE ${pattern})`,
        ]),
      );
    }
    if (after) {
      query = query.where(sql<boolean>`(created_at, id) < (${after.createdAt}, ${after.id}::uuid)`);
    }
    const rows = await query
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map(toTask);
  }

  async summarize(userId: string, timeZone: string, now: Date): Promise<TaskSummary> {
    const today = sql`(${now}::timestamptz AT TIME ZONE ${timeZone})::date`;
    const { rows } = await sql<{
      pending: number;
      in_progress: number;
      completed: number;
      overdue: number;
      by_day: TaskSummary['completedByDay'];
    }>`
      WITH mine AS MATERIALIZED (
        SELECT status, due_date, (completed_at AT TIME ZONE ${timeZone})::date AS completed_on
        FROM app.tasks WHERE user_id = ${userId}
      ), per_day AS (
        SELECT completed_on, count(*)::int AS count FROM mine
        WHERE completed_on > ${today} - 14 GROUP BY completed_on
      )
      SELECT
        count(*) FILTER (WHERE status = 'pending')::int AS pending,
        count(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
        count(*) FILTER (WHERE status = 'completed')::int AS completed,
        count(*) FILTER (WHERE status <> 'completed' AND due_date < ${today})::int AS overdue,
        (SELECT json_agg(json_build_object('date', day, 'count', coalesce(count, 0)) ORDER BY day)
           FROM (SELECT ${today} - ago AS day FROM generate_series(0, 13) ago) days
           LEFT JOIN per_day ON completed_on = day) AS by_day
      FROM mine
    `.execute(this.db);
    // An aggregate without GROUP BY always returns one row.
    const { by_day, overdue, ...byStatus } = rows[0] as (typeof rows)[number];
    return { byStatus, overdue, completedByDay: by_day };
  }

  async update(task: Task, expectedVersion: number): Promise<boolean> {
    const { id, user_id, created_at, ...changes } = toRow(task);
    const result = await this.db
      .updateTable('app.tasks')
      .set(changes)
      .where('id', '=', id)
      .where('user_id', '=', user_id)
      .where('version', '=', expectedVersion)
      .executeTakeFirst();
    return result.numUpdatedRows === 1n;
  }

  async delete(userId: string, id: string): Promise<Task | null> {
    const row = await this.db
      .deleteFrom('app.tasks')
      .where('id', '=', id)
      .where('user_id', '=', userId)
      .returningAll()
      .executeTakeFirst();
    return row ? toTask(row) : null;
  }
}

function toRow(task: Task) {
  return {
    id: task.id,
    user_id: task.userId,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    due_date: task.dueDate,
    labels: [...task.labels],
    version: task.version,
    created_at: task.createdAt,
    updated_at: task.updatedAt,
    completed_at: task.completedAt,
  };
}

function toTask(row: Selectable<Database['app.tasks']>): Task {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueDate: row.due_date,
    labels: row.labels,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}
