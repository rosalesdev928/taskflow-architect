import { AppError } from '../../shared/domain/app-error.js';
import type { Task } from '../domain/task.js';
import type { TaskRepository } from './ports.js';

export class GetTask {
  constructor(private readonly tasks: TaskRepository) {}

  async execute(userId: string, id: string): Promise<Task> {
    const task = await this.tasks.find(userId, id);
    // Same answer for "missing" and "someone else's", so ids cannot be probed.
    if (!task) throw new AppError('not_found', 'Task not found');
    return task;
  }
}
