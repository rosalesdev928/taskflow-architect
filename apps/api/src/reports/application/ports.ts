import type { EventOutbox } from '../../shared/application/events.js';

export interface ReportRequest {
  id: string;
  userId: string;
  requestedAt: Date;
}

export interface ReportMetrics {
  pending: number;
  completed: number;
  /** Null when no task has been completed. */
  avgResolutionSeconds: number | null;
}

export type Report = ReportRequest &
  (
    | { status: 'pending' }
    | { status: 'failed'; generatedAt: Date }
    | { status: 'completed'; generatedAt: Date; metrics: ReportMetrics }
  );

export interface ReportRepository {
  insert(request: ReportRequest): Promise<void>;
  find(userId: string, id: string): Promise<Report | null>;
}

export interface ReportStores {
  reports: ReportRepository;
  events: EventOutbox;
}
