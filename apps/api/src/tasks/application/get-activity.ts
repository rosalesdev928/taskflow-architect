import type { Activity } from '../domain/activity.js';
import { GetTask } from './get-task.js';
import type { ActivityLog, TaskRepository } from './ports.js';

const LIMIT = 50;

export class GetActivity {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly activity: ActivityLog,
  ) {}

  /** Newest first. */
  async execute(userId: string, taskId: string): Promise<Activity[]> {
    await new GetTask(this.tasks).execute(userId, taskId);
    return this.activity.list(taskId, LIMIT);
  }
}
