import type { IntegrationEvent, TaskEventType } from '../../shared/application/events.js';
import type { Task } from '../domain/task.js';

export function taskEvent(
  type: Exclude<TaskEventType, 'task.deleted'>,
  task: Task,
): IntegrationEvent {
  return { type, occurredAt: task.updatedAt, data: snapshot(task) };
}

/** Deleting counts as one more version, so it wins over every earlier event. */
export function taskDeletedEvent(task: Task, now: Date): IntegrationEvent {
  return {
    type: 'task.deleted',
    occurredAt: now,
    data: { ...snapshot(task), version: task.version + 1, deletedAt: now.toISOString() },
  };
}

function snapshot(task: Task) {
  return {
    taskId: task.id,
    userId: task.userId,
    version: task.version,
    createdAt: task.createdAt.toISOString(),
    completedAt: task.completedAt?.toISOString() ?? null,
    deletedAt: null,
  };
}
