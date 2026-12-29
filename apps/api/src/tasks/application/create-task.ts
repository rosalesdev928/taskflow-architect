import { createHash, randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/application/clock.js';
import { AppError } from '../../shared/domain/app-error.js';
import { createTask, type Task } from '../domain/task.js';
import type { InsertResult, TaskRepository } from './ports.js';

export interface CreateTaskInput {
  userId: string;
  title: string;
  description?: string | undefined;
  idempotencyKey?: string | undefined;
}

export class CreateTask {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly now: Clock,
  ) {}

  async execute({ idempotencyKey, ...input }: CreateTaskInput): Promise<InsertResult> {
    const task = createTask({ id: randomUUID(), ...input }, this.now());
    const result = await this.tasks.insert(
      task,
      idempotencyKey ? { key: idempotencyKey, fingerprint: fingerprint(task) } : undefined,
    );
    if (result === 'key_reused') {
      throw new AppError('unprocessable', 'The Idempotency-Key was used for a different task');
    }
    return result;
  }
}

const fingerprint = ({ title, description }: Task): string =>
  createHash('sha256')
    .update(JSON.stringify([title, description]))
    .digest('hex');
