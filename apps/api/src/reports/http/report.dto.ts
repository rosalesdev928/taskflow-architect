import { ApiProperty } from '@nestjs/swagger';
import type { Report } from '../application/ports.js';

export class ReportMetricsResponse {
  @ApiProperty({ type: 'integer', description: 'Tasks that are not completed' })
  pending!: number;

  @ApiProperty({ type: 'integer' })
  completed!: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Null without completed tasks' })
  avgResolutionSeconds!: number | null;
}

export class ReportResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['pending', 'completed', 'failed'] })
  status!: Report['status'];

  @ApiProperty({ format: 'date-time' })
  requestedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  generatedAt!: string | null;

  @ApiProperty({ type: ReportMetricsResponse, nullable: true })
  metrics!: ReportMetricsResponse | null;

  static from(report: Report): ReportResponse {
    return {
      id: report.id,
      status: report.status,
      requestedAt: report.requestedAt.toISOString(),
      generatedAt: report.status === 'pending' ? null : report.generatedAt.toISOString(),
      metrics: report.status === 'completed' ? report.metrics : null,
    };
  }
}
