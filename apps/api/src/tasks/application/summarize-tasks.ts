import type { Clock } from '../../shared/application/clock.js';
import type { TaskRepository, TaskSummary } from './ports.js';

export class SummarizeTasks {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly now: Clock,
  ) {}

  /** The time zone decides when a day starts for the user. */
  execute(userId: string, timeZone: string): Promise<TaskSummary> {
    return this.tasks.summarize(userId, timeZone, this.now());
  }
}
