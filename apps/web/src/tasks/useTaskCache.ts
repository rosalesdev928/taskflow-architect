import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { getTask, type Task, type TaskFilters, type TaskPage } from '../api';

export const TASKS_KEY = 'tasks';
const LISTS = [TASKS_KEY, 'list'];
export const listKey = (filters: TaskFilters) => [...LISTS, filters];

export function useTaskCache() {
  const client = useQueryClient();
  const getLists = () => client.getQueriesData<InfiniteData<TaskPage>>({ queryKey: LISTS });

  /** Everything computed from the tasks, such as the summary, is out of date too. */
  const refresh = () => client.invalidateQueries({ queryKey: [TASKS_KEY] });

  /** Stops the requests under way, whose answers would undo a change shown in advance. */
  const pause = () => client.cancelQueries({ queryKey: LISTS });

  /**
   * Shows a newer version of a task right away, in the lists where it belongs now. It keeps its
   * place, unless `afterId` gives another one. The refresh that follows has the last word.
   */
  const replace = (task: Task, afterId?: string | null) => {
    const lists = getLists();
    for (const [key, data] of lists) {
      if (!data) continue;
      const filters = key[2] as TaskFilters;
      const isKnown = data.pages.some(({ items }) => items.some(({ id }) => id === task.id));
      // Only the API knows whether it matches a search, unless it came from the same one.
      const mayNotMatch = filters.search && !isInSearch(lists, filters.search, task.id);
      const place = filters.status ? afterId : undefined;

      let pages = data.pages;
      if (!belongs(task, filters)) {
        pages = mapItems(pages, (item) => (item.id === task.id ? [] : [item]));
      } else if (isKnown && place === undefined) {
        pages = mapItems(pages, (item) => [item.id === task.id ? task : item]);
      } else if (isKnown || !mayNotMatch) {
        pages = mapItems(pages, (item) =>
          item.id === task.id ? [] : item.id === place ? [item, task] : [item],
        );
        if (!pages.some(({ items }) => items.includes(task))) {
          pages = pages.map((page, i) =>
            i === 0 ? { ...page, items: [task, ...page.items] } : page,
          );
        }
      }
      client.setQueryData(key, { ...data, pages });
    }
  };

  /** The task right above in its column, or null if it is the first one. */
  const above = (task: Task): string | null => {
    for (const [key, data] of getLists()) {
      if ((key[2] as TaskFilters).status !== task.status) continue;
      const items = data?.pages.flatMap((page) => page.items) ?? [];
      const index = items.findIndex(({ id }) => id === task.id);
      if (index !== -1) return items[index - 1]?.id ?? null;
    }
    return null;
  };

  const reload = async (id: string): Promise<Task> => {
    const task = await getTask(id);
    replace(task);
    return task;
  };

  return { refresh, pause, replace, above, reload };
}

type Lists = [readonly unknown[], InfiniteData<TaskPage> | undefined][];

const belongs = (task: Task, { status, projectId, priority }: TaskFilters): boolean =>
  (!status || status === task.status) &&
  (!projectId || projectId === task.projectId) &&
  (!priority || priority === task.priority);

const mapItems = (pages: TaskPage[], map: (item: Task) => Task[]): TaskPage[] =>
  pages.map((page) => ({ ...page, items: page.items.flatMap(map) }));

const isInSearch = (lists: Lists, search: string, id: string): boolean =>
  lists.some(
    ([key, data]) =>
      (key[2] as TaskFilters).search === search &&
      data?.pages.some(({ items }) => items.some((item) => item.id === id)),
  );
