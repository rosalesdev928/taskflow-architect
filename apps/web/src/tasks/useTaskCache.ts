import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { getTask, type Task, type TaskPage, type TaskStatus } from '../api';

export const TASKS_KEY = 'tasks';

export function useTaskCache() {
  const client = useQueryClient();

  const refresh = () => client.invalidateQueries({ queryKey: [TASKS_KEY] });

  /** Shows a newer version of a task right away, in the lists where it belongs now. */
  const replace = (task: Task) => {
    const lists = client.getQueriesData<InfiniteData<TaskPage>>({ queryKey: [TASKS_KEY] });
    for (const [key, data] of lists) {
      if (!data) continue;
      const status = key[1] as TaskStatus | null;
      const belongs = status === null || status === task.status;
      const known = data.pages.some(({ items }) => items.some(({ id }) => id === task.id));
      const pages = data.pages.map((page, index) => {
        if (!belongs) return { ...page, items: page.items.filter(({ id }) => id !== task.id) };
        if (known) {
          return { ...page, items: page.items.map((item) => (item.id === task.id ? task : item)) };
        }
        return index === 0 ? { ...page, items: newestFirst([...page.items, task]) } : page;
      });
      client.setQueryData(key, { ...data, pages });
    }
  };

  const reload = async (id: string): Promise<Task> => {
    const task = await getTask(id);
    replace(task);
    return task;
  };

  return { refresh, replace, reload };
}

const newestFirst = (tasks: Task[]): Task[] =>
  tasks.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
