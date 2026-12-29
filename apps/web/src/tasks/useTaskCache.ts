import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { getTask, type Task, type TaskPage } from '../api';

export const TASKS_KEY = 'tasks';

export function useTaskCache() {
  const client = useQueryClient();

  const refresh = () => client.invalidateQueries({ queryKey: [TASKS_KEY] });

  /** Shows a newer version of a task right away, in every list that contains it. */
  const replace = (task: Task) =>
    client.setQueriesData<InfiniteData<TaskPage>>(
      { queryKey: [TASKS_KEY] },
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((item) => (item.id === task.id ? task : item)),
          })),
        },
    );

  const reload = async (id: string): Promise<Task> => {
    const task = await getTask(id);
    replace(task);
    return task;
  };

  return { refresh, replace, reload };
}
