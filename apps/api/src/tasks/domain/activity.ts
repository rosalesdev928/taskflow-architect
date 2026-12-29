import type { Task, TaskStatus } from './task.js';

export const TRACKED_FIELDS = [
  'title',
  'description',
  'priority',
  'dueDate',
  'labels',
  'checklist',
  'projectId',
] as const;
export type TrackedField = (typeof TRACKED_FIELDS)[number];

export type Activity = { at: Date } & (
  | { type: 'created' }
  | { type: 'edited'; fields: TrackedField[] }
  | { type: 'status_changed'; from: TaskStatus; to: TaskStatus }
);

/** What a user would want to read later, or null when nothing worth telling changed. */
export function activityBetween(before: Task, after: Task): Activity | null {
  const at = after.updatedAt;
  if (before.status !== after.status) {
    return { type: 'status_changed', at, from: before.status, to: after.status };
  }
  const fields = TRACKED_FIELDS.filter(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
  );
  return fields.length > 0 ? { type: 'edited', at, fields } : null;
}
