import type { Clock } from '../../shared/application/clock.js';
import type { SummaryQuery, TaskRepository, TaskSummary } from './ports.js';

export class SummarizeTasks {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly now: Clock,
  ) {}

  execute(query: SummaryQuery): Promise<TaskSummary> {
    return this.tasks.summarize(query, this.now());
  }
}
