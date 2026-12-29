import { AppError } from '../../shared/domain/app-error.js';
import type { TaskRepository } from './ports.js';

export class DeleteTask {
  constructor(private readonly tasks: TaskRepository) {}

  async execute(userId: string, id: string): Promise<void> {
    if (!(await this.tasks.delete(userId, id))) throw new AppError('not_found', 'Task not found');
  }
}
