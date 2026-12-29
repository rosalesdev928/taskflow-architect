import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleDashed, CirclePlay } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Task, TaskFilters, TaskStatus } from '../api';
import { summaryQuery } from '../overview/summary';
import { QuickAdd } from './QuickAdd';
import { CardContent, type TaskActions } from './TaskCard';
import { TaskDialog } from './TaskDialog';
import { TaskColumn, TaskList } from './TaskList';
import { useMoveTask } from './useMoveTask';

const COLUMNS = [
  {
    status: 'pending',
    title: 'Pendientes',
    icon: <CircleDashed aria-hidden="true" />,
    empty: 'Nada pendiente. Escribe arriba lo próximo que tengas que hacer.',
  },
  {
    status: 'in_progress',
    title: 'En progreso',
    icon: <CirclePlay aria-hidden="true" />,
    empty: 'Arrastra aquí la tarea que vas a empezar.',
  },
  {
    status: 'completed',
    title: 'Completadas',
    icon: <CircleCheck aria-hidden="true" />,
    empty: 'Aquí verás lo que termines.',
  },
] as const;
const FILTERS = [{ status: null, title: 'Todas' }, ...COLUMNS];

// The result of a move is announced once it is saved, and dragging is never the only way.
const SILENT = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};

interface TasksViewProps {
  view: 'board' | 'list' | 'none';
  filters: Omit<TaskFilters, 'status'>;
  creating: boolean;
  onCreatingEnd: () => void;
}

export function TasksView({ view, filters, creating, onCreatingEnd }: TasksViewProps) {
  const [status, setStatus] = useState<TaskStatus | null>(null);
  const [opened, setOpened] = useState<Task | null>(null);
  const [dragged, setDragged] = useState<Task | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const move = useMoveTask();
  const summary = useQuery({ ...summaryQuery, enabled: view === 'board' });
  const isFiltered = Boolean(filters.search || filters.priority);
  const sensors = useSensors(
    // A click still opens the card, and a swipe still scrolls the page.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  const actions: TaskActions = {
    open: setOpened,
    move,
    refocus: (taskId) => (document.getElementById(`task-${taskId}`) ?? heading.current)?.focus(),
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    setDragged(null);
    const task = active.data.current?.task as Task;
    if (over && over.id !== task.status) move(task, over.id as TaskStatus);
  }

  return (
    <>
      {view !== 'none' && (
        <section className="tasks" aria-labelledby="tasks-title">
          <div className="tasks-heading">
            <h2 id="tasks-title" ref={heading} tabIndex={-1}>
              Tus tareas
            </h2>
            {view === 'list' && (
              // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls.
              <div className="segmented" role="group" aria-label="Filtrar por estado">
                {FILTERS.map((filter) => (
                  <button
                    key={filter.title}
                    type="button"
                    aria-pressed={status === filter.status}
                    onClick={() => setStatus(filter.status)}
                  >
                    {filter.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          {view === 'list' ? (
            <TaskList
              key={status}
              filters={{ ...filters, status }}
              empty={
                status
                  ? 'No tienes tareas en este estado.'
                  : 'Aún no tienes tareas. Crea la primera con «Nueva tarea».'
              }
              actions={actions}
            />
          ) : (
            <DndContext
              sensors={sensors}
              accessibility={{ announcements: SILENT }}
              onDragStart={({ active }) => setDragged(active.data.current?.task as Task)}
              onDragCancel={() => setDragged(null)}
              onDragEnd={onDragEnd}
            >
              <div className="board">
                {COLUMNS.map((column) => (
                  <TaskColumn
                    key={column.status}
                    {...column}
                    filters={filters}
                    actions={actions}
                    total={isFiltered ? undefined : summary.data?.byStatus[column.status]}
                  >
                    {column.status === 'pending' && <QuickAdd />}
                  </TaskColumn>
                ))}
              </div>
              <DragOverlay dropAnimation={null}>
                {dragged && (
                  <div className="card card-lifted" aria-hidden="true" inert>
                    <CardContent
                      task={{ ...dragged, id: 'dragged' }}
                      actions={actions}
                      isRow={false}
                    />
                  </div>
                )}
              </DragOverlay>
            </DndContext>
          )}
        </section>
      )}
      {creating && <TaskDialog task={null} onClose={onCreatingEnd} />}
      {opened && (
        <TaskDialog
          key={opened.id}
          task={opened}
          onClose={() => {
            setOpened(null);
            // After the dialog is gone, because the page behind it cannot take the focus.
            setTimeout(() => actions.refocus(opened.id));
          }}
        />
      )}
    </>
  );
}
