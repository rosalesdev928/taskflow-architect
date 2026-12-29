import { useDroppable } from '@dnd-kit/core';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { listTasks, type Task, type TaskFilters, type TaskStatus } from '../api';
import { describeError } from '../format';
import { ErrorNotice } from '../ui';
import type { DropPlace } from './dropPlace';
import { type TaskActions, TaskCard } from './TaskCard';
import { listKey } from './useTaskCache';

interface TaskListProps {
  filters: TaskFilters;
  empty: string;
  actions: TaskActions;
  isRow?: boolean;
  dropPlace?: DropPlace | null;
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

export function TaskList({
  filters,
  empty,
  actions,
  isRow = true,
  dropPlace = null,
}: TaskListProps) {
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

  // Changing the order of the page takes the focus away from the card that moves.
  const stepped = useRef<string | null>(null);
  const order = tasks.map(({ id }) => id).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: it has to run when the order changes.
  useLayoutEffect(() => {
    if (stepped.current) document.getElementById(`task-${stepped.current}`)?.focus();
    stepped.current = null;
  }, [order]);

  function step(task: Task, index: number, direction: -1 | 1) {
    if (!tasks[index + direction]) return;
    stepped.current = task.id;
    actions.move(task, task.status, tasks[direction === 1 ? index + 1 : index - 2]?.id ?? null);
  }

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
        <ul
          className={`cards${isRow ? ' rows' : ''}${dropPlace?.afterId === null ? ' drop-first' : ''}`}
        >
          {tasks.map((task, index) => (
            <TaskCard
              key={task.id}
              task={task}
              actions={actions}
              isRow={isRow}
              showProject={!filters.projectId}
              isFirst={index === 0}
              isDropAbove={dropPlace?.afterId === task.id}
              onStep={isRow ? undefined : (direction) => step(task, index, direction)}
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
      data-column={status}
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
