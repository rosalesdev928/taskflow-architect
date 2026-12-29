import type { Clock } from '../../shared/application/clock.js';
import type { UnitOfWork } from '../../shared/application/unit-of-work.js';
import { AppError } from '../../shared/domain/app-error.js';
import {
  changeTaskStatus,
  editTask,
  type Task,
  type TaskChanges,
  type TaskStatus,
} from '../domain/task.js';
import { taskEvent } from '../domain/task-events.js';
import { GetTask } from './get-task.js';
import type { TaskRepository, TaskStores } from './ports.js';

interface TaskRef {
  userId: string;
  id: string;
  /** The version the client last saw. */
  version: number;
}

/** Loads, changes and stores a task, rejecting writes based on stale data. */
async function modify(
  tasks: TaskRepository,
  ref: TaskRef,
  change: (task: Task) => Task,
): Promise<Task> {
  const current = await new GetTask(tasks).execute(ref.userId, ref.id);
  if (current.version !== ref.version) throw staleVersion();
  const updated = change(current);
  if (!(await tasks.update(updated, ref.version))) throw staleVersion();
  return updated;
}

const staleVersion = () =>
  new AppError('conflict', 'The task was modified by another request; reload it');

export class EditTask {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly now: Clock,
  ) {}

  execute(ref: TaskRef, changes: TaskChanges): Promise<Task> {
    return modify(this.tasks, ref, (task) => editTask(task, changes, this.now()));
  }
}

export class ChangeTaskStatus {
  constructor(
    private readonly unitOfWork: UnitOfWork<TaskStores>,
    private readonly now: Clock,
  ) {}

  execute(ref: TaskRef, status: TaskStatus): Promise<Task> {
    return this.unitOfWork.run(async ({ tasks, events }) => {
      let wasCompleted = false;
      const updated = await modify(tasks, ref, (task) => {
        wasCompleted = task.status === 'completed';
        return changeTaskStatus(task, status, this.now());
      });
      if (status === 'completed') await events.append(taskEvent('task.completed', updated));
      else if (wasCompleted) await events.append(taskEvent('task.reopened', updated));
      return updated;
    });
  }
}
