import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/application/clock.js';
import { createTask, type Task } from '../domain/task.js';
import type { TaskRepository } from './ports.js';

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

  execute({
    idempotencyKey,
    ...input
  }: CreateTaskInput): Promise<{ task: Task; created: boolean }> {
    return this.tasks.insert(
      createTask({ id: randomUUID(), ...input }, this.now()),
      idempotencyKey,
    );
  }
}
