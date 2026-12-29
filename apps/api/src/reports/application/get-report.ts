import { AppError } from '../../shared/domain/app-error.js';
import type { Report, ReportRepository } from './ports.js';

export class GetReport {
  constructor(private readonly reports: ReportRepository) {}

  async execute(userId: string, id: string): Promise<Report> {
    const report = await this.reports.find(userId, id);
    if (!report) throw new AppError('not_found', 'Report not found');
    return report;
  }
}
