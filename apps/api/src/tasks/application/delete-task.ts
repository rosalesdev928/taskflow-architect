import type { Clock } from '../../shared/application/clock.js';
import type { UnitOfWork } from '../../shared/application/unit-of-work.js';
import { AppError } from '../../shared/domain/app-error.js';
import { taskDeletedEvent } from '../domain/task-events.js';
import type { TaskStores } from './ports.js';

export class DeleteTask {
  constructor(
    private readonly unitOfWork: UnitOfWork<TaskStores>,
    private readonly now: Clock,
  ) {}

  execute(userId: string, id: string): Promise<void> {
    return this.unitOfWork.run(async ({ tasks, events }) => {
      const deleted = await tasks.delete(userId, id);
      if (!deleted) throw new AppError('not_found', 'Task not found');
      await events.append(taskDeletedEvent(deleted, this.now()));
    });
  }
}
