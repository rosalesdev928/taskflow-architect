import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/application/clock.js';
import type { UnitOfWork } from '../../shared/application/unit-of-work.js';
import type { Report, ReportStores } from './ports.js';

export class RequestReport {
  constructor(
    private readonly unitOfWork: UnitOfWork<ReportStores>,
    private readonly now: Clock,
  ) {}

  execute(userId: string): Promise<Report> {
    const request = { id: randomUUID(), userId, requestedAt: this.now() };
    return this.unitOfWork.run(async ({ reports, events }) => {
      await reports.insert(request);
      await events.append({
        type: 'report.requested',
        occurredAt: request.requestedAt,
        data: { reportId: request.id, userId },
      });
      return { ...request, status: 'pending' };
    });
  }
}
