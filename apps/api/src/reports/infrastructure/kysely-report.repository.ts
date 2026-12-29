import { type Db, rejectRemovedAccount } from '../../shared/infrastructure/database.js';
import type { Report, ReportRepository, ReportRequest } from '../application/ports.js';

// The worker applies the same limit to the results.
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export class KyselyReportRepository implements ReportRepository {
  constructor(private readonly db: Db) {}

  async insert(request: ReportRequest): Promise<void> {
    await this.db
      .deleteFrom('app.report_requests')
      .where('user_id', '=', request.userId)
      .where('requested_at', '<', new Date(request.requestedAt.getTime() - RETENTION_MS))
      .execute();
    await this.db
      .insertInto('app.report_requests')
      .values({ id: request.id, user_id: request.userId, requested_at: request.requestedAt })
      .execute()
      .catch(rejectRemovedAccount);
  }

  async find(userId: string, id: string): Promise<Report | null> {
    const row = await this.db
      .selectFrom('app.report_requests as request')
      .leftJoin('analytics.reports as result', 'result.report_id', 'request.id')
      .select([
        'request.id',
        'request.user_id',
        'request.requested_at',
        'result.status',
        'result.pending',
        'result.completed',
        'result.avg_resolution_seconds',
        'result.generated_at',
      ])
      .where('request.id', '=', id)
      .where('request.user_id', '=', userId)
      .executeTakeFirst();
    if (!row) return null;

    const request = { id: row.id, userId: row.user_id, requestedAt: row.requested_at };
    // The worker adds the result row when it finishes.
    if (!row.status || !row.generated_at) return { ...request, status: 'pending' };
    if (row.status === 'failed') {
      return { ...request, status: 'failed', generatedAt: row.generated_at };
    }
    return {
      ...request,
      status: 'completed',
      generatedAt: row.generated_at,
      metrics: {
        pending: row.pending ?? 0,
        completed: row.completed ?? 0,
        avgResolutionSeconds: row.avg_resolution_seconds,
      },
    };
  }
}
