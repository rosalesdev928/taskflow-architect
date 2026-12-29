import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { listTasks, type TaskStatus } from '../api';
import { describeError } from '../format';
import { ErrorNotice } from '../ui';
import { CreateTask } from './CreateTask';
import { TaskItem } from './TaskItem';
import { TASKS_KEY } from './useTaskCache';

const FILTERS: { status: TaskStatus | null; label: string }[] = [
  { status: null, label: 'Todas' },
  { status: 'pending', label: 'Pendientes' },
  { status: 'in_progress', label: 'En progreso' },
  { status: 'completed', label: 'Completadas' },
];

export function TasksPanel() {
  const [filter, setFilter] = useState<TaskStatus | null>(null);
  const [message, setMessage] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  const list = useInfiniteQuery({
    queryKey: [TASKS_KEY, filter],
    queryFn: ({ pageParam, signal }) => listTasks(filter, pageParam, signal),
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

  return (
    <div className="tasks">
      <CreateTask
        onCreated={(title) =>
          setMessage(
            filter === null || filter === 'pending'
              ? `Creaste «${title}».`
              : `Creaste «${title}». La encontrarás en Pendientes.`,
          )
        }
      />
      <section aria-labelledby="tasks-title" aria-busy={list.isFetching}>
        <h2 id="tasks-title" ref={heading} tabIndex={-1}>
          Tus tareas
        </h2>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls. */}
        <div className="filters" role="group" aria-label="Filtrar por estado">
          {FILTERS.map(({ status, label }) => (
            <button
              key={label}
              type="button"
              aria-pressed={filter === status}
              onClick={() => {
                setFilter(status);
                setMessage('');
                loadedFrom.current = null;
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="message" role="status">
          {list.isPending ? 'Cargando tareas…' : message}
        </p>

        {list.isError && !list.isFetchNextPageError && (
          <ErrorNotice onRetry={() => void list.refetch()}>
            {list.data ? 'No pudimos actualizar la lista. ' : 'No pudimos cargar tus tareas. '}
            {describeError(list.error)}
          </ErrorNotice>
        )}
        {list.isSuccess && tasks.length === 0 && (
          <p className="empty">
            {filter ? 'No tienes tareas en este estado.' : 'Aún no tienes tareas. Crea la primera.'}
          </p>
        )}
        {tasks.length > 0 && (
          <ul className="task-list">
            {tasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                announce={setMessage}
                focusFallback={() => heading.current?.focus()}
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
      </section>
    </div>
  );
}
