/** Mirrors contracts/events.v1.schema.json. */
export interface TaskSnapshot {
  taskId: string;
  userId: string;
  version: number;
  createdAt: string;
  completedAt: string | null;
  deletedAt: string | null;
}

export type TaskEventType = 'task.created' | 'task.completed' | 'task.reopened' | 'task.deleted';

export type IntegrationEvent = { occurredAt: Date } & (
  | { type: TaskEventType; data: TaskSnapshot }
  | { type: 'report.requested'; data: { reportId: string; userId: string } }
);

export interface EventEnvelope {
  eventId: string;
  type: IntegrationEvent['type'];
  schemaVersion: 1;
  occurredAt: string;
  correlationId: string;
  data: IntegrationEvent['data'];
}

export interface EventOutbox {
  append(event: IntegrationEvent): Promise<void>;
}
