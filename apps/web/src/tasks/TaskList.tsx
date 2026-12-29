import { useDroppable } from '@dnd-kit/core';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef } from 'react';
import { listTasks, type TaskFilters, type TaskStatus } from '../api';
import { describeError } from '../format';
import { ErrorNotice } from '../ui';
import { type TaskActions, TaskCard } from './TaskCard';
import { listKey } from './useTaskCache';

interface TaskListProps {
  filters: TaskFilters;
  empty: string;
  actions: TaskActions;
  isRow?: boolean;
}

function useTaskList(filters: TaskFilters) {
  return useInfiniteQuery({
    queryKey: listKey(filters),
    queryFn: ({ pageParam, signal }) => listTasks(filters, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    // While searching, the previous results stay instead of flashing.
    placeholderData: keepPreviousData,
  });
}

export function TaskList({ filters, empty, actions, isRow = true }: TaskListProps) {
  const list = useTaskList(filters);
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

  return (
    <>
      {list.isPending && (
        <div className="skeletons" role="status">
          <span className="visually-hidden">Cargando tareas…</span>
          <i />
          <i />
        </div>
      )}
      {list.isError && !list.isFetchNextPageError && (
        <ErrorNotice onRetry={() => void list.refetch()}>
          {list.data ? 'No pudimos actualizar la lista. ' : 'No pudimos cargar tus tareas. '}
          {describeError(list.error)}
        </ErrorNotice>
      )}
      {list.isSuccess && tasks.length === 0 && (
        <p className="empty">
          {filters.search || filters.priority ? 'Ninguna tarea coincide con tu búsqueda.' : empty}
        </p>
      )}
      {tasks.length > 0 && (
        <ul className={isRow ? 'cards rows' : 'cards'}>
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} actions={actions} isRow={isRow} />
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
}

interface TaskColumnProps extends Omit<TaskListProps, 'isRow'> {
  status: TaskStatus;
  title: string;
  icon: ReactNode;
  /** How many tasks there are, including those not loaded yet. */
  total: number | undefined;
  children?: ReactNode;
}

export function TaskColumn({ status, title, icon, total, children, ...list }: TaskColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      className={`column column-${status}${isOver ? ' column-over' : ''}`}
      aria-labelledby={`column-${status}`}
    >
      <div className="column-heading">
        {icon}
        <h3 id={`column-${status}`}>{title}</h3>
        {total !== undefined && <span className="count">{total}</span>}
      </div>
      {children}
      <TaskList {...list} filters={{ ...list.filters, status }} isRow={false} />
    </section>
  );
}
