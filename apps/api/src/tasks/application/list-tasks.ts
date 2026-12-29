import type { Task } from '../domain/task.js';
import type { TaskCursor, TaskQuery, TaskRepository } from './ports.js';

export interface TaskPage {
  items: Task[];
  next: TaskCursor | null;
}

export class ListTasks {
  constructor(private readonly tasks: TaskRepository) {}

  async execute(query: TaskQuery): Promise<TaskPage> {
    // One extra row tells whether another page exists without a count query.
    const rows = await this.tasks.list({ ...query, limit: query.limit + 1 });
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    const hasMore = rows.length > query.limit;
    return { items, next: hasMore && last ? { createdAt: last.createdAt, id: last.id } : null };
  }
}
