import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { getTask, type Task, type TaskFilters, type TaskPage } from '../api';

export const TASKS_KEY = 'tasks';
const LISTS = [TASKS_KEY, 'list'];
export const listKey = (filters: TaskFilters) => [...LISTS, filters];

export function useTaskCache() {
  const client = useQueryClient();

  /** Everything computed from the tasks, such as the summary, is out of date too. */
  const refresh = () => client.invalidateQueries({ queryKey: [TASKS_KEY] });

  /** Stops the requests under way, whose answers would undo a change shown in advance. */
  const pause = () => client.cancelQueries({ queryKey: LISTS });

  /** Shows a newer version of a task right away, in the lists where it belongs now. */
  const replace = (task: Task) => {
    const lists = client.getQueriesData<InfiniteData<TaskPage>>({ queryKey: LISTS });
    for (const [key, data] of lists) {
      if (!data) continue;
      const { status, priority, search } = key[2] as TaskFilters;
      const belongs =
        (!status || status === task.status) && (!priority || priority === task.priority);
      const known = data.pages.some(({ items }) => items.some(({ id }) => id === task.id));
      const pages = data.pages.map((page, index) => {
        if (!belongs) return { ...page, items: page.items.filter(({ id }) => id !== task.id) };
        if (known) {
          return { ...page, items: page.items.map((item) => (item.id === task.id ? task : item)) };
        }
        // Only the API knows whether it matches a search, unless it came from the same one.
        const mayNotMatch = search && !isInSearch(lists, search, task.id);
        return index === 0 && !mayNotMatch
          ? { ...page, items: newestFirst([...page.items, task]) }
          : page;
      });
      client.setQueryData(key, { ...data, pages });
    }
  };

  const reload = async (id: string): Promise<Task> => {
    const task = await getTask(id);
    replace(task);
    return task;
  };

  return { refresh, pause, replace, reload };
}

type Lists = [readonly unknown[], InfiniteData<TaskPage> | undefined][];

const isInSearch = (lists: Lists, search: string, id: string): boolean =>
  lists.some(
    ([key, data]) =>
      (key[2] as TaskFilters).search === search &&
      data?.pages.some(({ items }) => items.some((item) => item.id === id)),
  );

const newestFirst = (tasks: Task[]): Task[] =>
  tasks.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
