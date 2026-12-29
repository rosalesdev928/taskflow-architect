import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { listTasks, type TaskStatus } from '../api';
import { describeError } from '../format';
import { ErrorNotice } from '../ui';
import { TaskItem } from './TaskItem';
import { TASKS_KEY } from './useTaskCache';

interface TaskListProps {
  status: TaskStatus | null;
  empty: string;
  /** Gives the list a title and a count, as a column of the board. */
  column?: string;
  announce: (message: string) => void;
  focusFallback: (taskId: string) => void;
}

export function TaskList({ status, empty, column, announce, focusFallback }: TaskListProps) {
  const list = useInfiniteQuery({
    queryKey: [TASKS_KEY, status],
    queryFn: ({ pageParam, signal }) => listTasks(status, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const tasks = list.data?.pages.flatMap((page) => page.items) ?? [];

  // After loading more, continue reading from the first new task.
  const loadedFrom = useRef<number | null>(null);
  const firstNew = loadedFrom.current === null ? undefined : tasks[loadedFrom.current]?.id;
  useEffect(() => {
    if (!firstNew) return;
    loadedFrom.current = null;
    document.getElementById(`task-${firstNew}`)?.focus();
  }, [firstNew]);

  function loadMore() {
    if (list.isFetchingNextPage) return;
    loadedFrom.current = tasks.length;
    void list.fetchNextPage();
  }

  const content = (
    <>
      {list.isPending && (
        <p className="meta" role="status">
          Cargando tareas…
        </p>
      )}
      {list.isError && !list.isFetchNextPageError && (
        <ErrorNotice onRetry={() => void list.refetch()}>
          {list.data ? 'No pudimos actualizar la lista. ' : 'No pudimos cargar tus tareas. '}
          {describeError(list.error)}
        </ErrorNotice>
      )}
      {list.isSuccess && tasks.length === 0 && <p className="empty">{empty}</p>}
      {tasks.length > 0 && (
        <ul className="task-list">
          {tasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              inColumn={column !== undefined}
              announce={announce}
              focusFallback={focusFallback}
            />
          ))}
        </ul>
      )}
      {list.isFetchNextPageError ? (
        <ErrorNotice onRetry={loadMore}>
          No pudimos cargar más tareas. {describeError(list.error)}
        </ErrorNotice>
      ) : (
        list.hasNextPage && (
          <button
            type="button"
            className="load-more"
            aria-disabled={list.isFetchingNextPage}
            onClick={loadMore}
          >
            {list.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
          </button>
        )
      )}
    </>
  );

  if (column === undefined) return content;
  return (
    <section
      className={`column column-${status}`}
      aria-labelledby={`column-${status}`}
      aria-busy={list.isFetching}
    >
      <div className="column-heading">
        <h3 id={`column-${status}`}>{column}</h3>
        {list.data && (
          <span className="count">
            {tasks.length}
            {list.hasNextPage && '+'}
          </span>
        )}
      </div>
      {content}
    </section>
  );
}
