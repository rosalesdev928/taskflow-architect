import { createHash, randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/application/clock.js';
import type { UnitOfWork } from '../../shared/application/unit-of-work.js';
import { AppError } from '../../shared/domain/app-error.js';
import { TRACKED_FIELDS } from '../domain/activity.js';
import { createTask, type NewTask, type Task } from '../domain/task.js';
import { taskEvent } from '../domain/task-events.js';
import type { InsertResult, TaskStores } from './ports.js';

export interface CreateTaskInput extends Omit<NewTask, 'id'> {
  idempotencyKey?: string | undefined;
}

export class CreateTask {
  constructor(
    private readonly unitOfWork: UnitOfWork<TaskStores>,
    private readonly now: Clock,
  ) {}

  async execute({ idempotencyKey, ...input }: CreateTaskInput): Promise<InsertResult> {
    const task = createTask({ id: randomUUID(), ...input }, this.now());
    const idempotency = idempotencyKey
      ? { key: idempotencyKey, fingerprint: fingerprint(task) }
      : undefined;
    return this.unitOfWork.run(async ({ tasks, activity, events }) => {
      const result = await tasks.insert(task, idempotency);
      if (result === 'key_reused') {
        throw new AppError('unprocessable', 'The Idempotency-Key was used for a different task');
      }
      if (result.created) {
        await activity.append(task.id, { type: 'created', at: task.createdAt });
        await events.append(taskEvent('task.created', task));
      }
      return result;
    });
  }
}

const fingerprint = (task: Task): string =>
  createHash('sha256')
    .update(JSON.stringify(TRACKED_FIELDS.map((field) => task[field])))
    .digest('hex');
