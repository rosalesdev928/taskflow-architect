import type { Db } from '../../shared/infrastructure/database.js';
import type { ActivityLog } from '../application/ports.js';
import type { Activity } from '../domain/activity.js';

export class KyselyActivityLog implements ActivityLog {
  constructor(private readonly db: Db) {}

  async append(taskId: string, { at, ...details }: Activity): Promise<void> {
    await this.db
      .insertInto('app.task_activity')
      .values({ task_id: taskId, occurred_at: at, details: JSON.stringify(details) })
      .execute();
  }

  async list(taskId: string, limit: number): Promise<Activity[]> {
    const rows = await this.db
      .selectFrom('app.task_activity')
      .select(['occurred_at', 'details'])
      .where('task_id', '=', taskId)
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map((row) => ({ at: row.occurred_at, ...row.details }) as Activity);
  }
}
