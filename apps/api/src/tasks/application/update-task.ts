import type { Clock } from '../../shared/application/clock.js';
import type { UnitOfWork } from '../../shared/application/unit-of-work.js';
import { AppError } from '../../shared/domain/app-error.js';
import { activityBetween } from '../domain/activity.js';
import {
  changeTaskStatus,
  editTask,
  placeTask,
  type Task,
  type TaskChanges,
  type TaskStatus,
} from '../domain/task.js';
import type { TaskStores } from './ports.js';
import { taskEvent } from './task-events.js';

interface TaskRef {
  userId: string;
  id: string;
  /** The version the client last saw. */
  version: number;
}

/**
 * Loads, changes and stores a task, rejecting writes based on stale data. In the same
 * transaction it records what happened, for the user and for the other services.
 */
async function modify(
  { tasks, activity, events }: TaskStores,
  ref: TaskRef,
  change: (task: Task) => Task | Promise<Task>,
): Promise<Task> {
  const current = await tasks.findForUpdate(ref.userId, ref.id);
  if (!current) throw new AppError('not_found', 'Task not found');
  if (current.version !== ref.version) throw stale();
  const updated = await change(current);
  if (!(await tasks.update(updated, ref.version))) throw stale();

  const entry = activityBetween(current, updated);
  if (entry) await activity.append(updated.id, entry);
  if (current.status !== updated.status) {
    if (updated.status === 'completed') await events.append(taskEvent('task.completed', updated));
    else if (current.status === 'completed') {
      await events.append(taskEvent('task.reopened', updated));
    }
  }
  return updated;
}

const stale = () => new AppError('conflict', 'The task was modified by another request; reload it');

export class EditTask {
  constructor(
    private readonly unitOfWork: UnitOfWork<TaskStores>,
    private readonly now: Clock,
  ) {}

  execute(ref: TaskRef, changes: TaskChanges): Promise<Task> {
    return this.unitOfWork.run((stores) =>
      modify(stores, ref, (task) => editTask(task, changes, this.now())),
    );
  }
}

export class ChangeTaskStatus {
  constructor(
    private readonly unitOfWork: UnitOfWork<TaskStores>,
    private readonly now: Clock,
  ) {}

  execute(ref: TaskRef, status: TaskStatus): Promise<Task> {
    return this.unitOfWork.run((stores) =>
      modify(stores, ref, (task) => changeTaskStatus(task, status, this.now())),
    );
  }
}

export interface Place {
  status: TaskStatus;
  /** The task that ends right above, or null to go first. */
  afterId: string | null;
}

export class PlaceTask {
  constructor(
    private readonly unitOfWork: UnitOfWork<TaskStores>,
    private readonly now: Clock,
  ) {}

  execute(ref: TaskRef, { status, afterId }: Place): Promise<Task> {
    if (afterId === ref.id) throw new AppError('invalid', 'A task cannot go after itself');
    return this.unitOfWork.run((stores) =>
      modify(stores, ref, async (task) => {
        const position = await stores.tasks.positionAfter(task, status, afterId);
        if (position === null) {
          throw new AppError('conflict', 'The task above is no longer there; reload the board');
        }
        return placeTask(task, status, position, this.now());
      }),
    );
  }
}
