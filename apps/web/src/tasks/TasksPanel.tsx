import { useRef, useState } from 'react';
import type { Task, TaskStatus } from '../api';
import { CreateTask } from './CreateTask';
import { EditDialog } from './EditDialog';
import { TaskList } from './TaskList';

const COLUMNS: { status: TaskStatus; label: string; empty: string }[] = [
  {
    status: 'pending',
    label: 'Pendientes',
    empty: 'No hay nada pendiente. Crea una tarea para empezar.',
  },
  {
    status: 'in_progress',
    label: 'En progreso',
    empty: 'Pulsa «Empezar» en una tarea para traerla aquí.',
  },
  { status: 'completed', label: 'Completadas', empty: 'Aquí verás las tareas que termines.' },
];
const FILTERS = [{ status: null, label: 'Todas' }, ...COLUMNS];

const VIEW_KEY = 'taskflow.view';
const VIEWS = [
  { id: 'board', label: 'Tablero' },
  { id: 'list', label: 'Lista' },
];

export function TasksPanel() {
  const [view, setView] = useState(() => localStorage.getItem(VIEW_KEY) ?? 'board');
  const [filter, setFilter] = useState<TaskStatus | null>(null);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<Task | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const isList = view === 'list';

  const shared = {
    announce: setMessage,
    onEdit: setEditing,
    // The task may still be on screen, in another column.
    focusFallback: (taskId: string) =>
      (document.getElementById(`task-${taskId}`) ?? heading.current)?.focus(),
  };

  return (
    <>
      <CreateTask
        onCreated={(title) =>
          setMessage(
            !isList || filter === null || filter === 'pending'
              ? `Creaste «${title}».`
              : `Creaste «${title}». La encontrarás en Pendientes.`,
          )
        }
      />
      <section className="tasks" aria-labelledby="tasks-title">
        <div className="tasks-heading">
          <h2 id="tasks-title" ref={heading} tabIndex={-1}>
            Tus tareas
          </h2>
          <p className="message" role="status">
            {message}
          </p>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls. */}
          <div className="segmented" role="group" aria-label="Vista">
            {VIEWS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                onClick={() => {
                  localStorage.setItem(VIEW_KEY, id);
                  setView(id);
                  setMessage('');
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {isList ? (
          <>
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls. */}
            <div className="segmented" role="group" aria-label="Filtrar por estado">
              {FILTERS.map(({ status, label }) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={filter === status}
                  onClick={() => {
                    setFilter(status);
                    setMessage('');
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <TaskList
              key={filter}
              status={filter}
              empty={
                filter
                  ? 'No tienes tareas en este estado.'
                  : 'Aún no tienes tareas. Crea la primera.'
              }
              {...shared}
            />
          </>
        ) : (
          <div className="board">
            {COLUMNS.map(({ status, label, empty }) => (
              <TaskList key={status} status={status} column={label} empty={empty} {...shared} />
            ))}
          </div>
        )}
      </section>
      {editing && (
        <EditDialog
          task={editing}
          announce={setMessage}
          onClose={() => setEditing(null)}
          focusTask={shared.focusFallback}
        />
      )}
    </>
  );
}
