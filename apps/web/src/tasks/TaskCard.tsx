import { useDraggable } from '@dnd-kit/core';
import { AlignLeft, Circle, CircleCheck, Play } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { Task, TaskStatus } from '../api';
import { DueMark, Label, PriorityMark, STATUS_LABELS } from './labels';

export interface TaskActions {
  open: (task: Task) => void;
  move: (task: Task, status: TaskStatus) => void;
  /** Finds where the focus goes when the card that had it leaves its place. */
  refocus: (taskId: string) => void;
}

interface TaskCardProps {
  task: Task;
  actions: TaskActions;
  /** In a row the status is not obvious, and there is nowhere to drag it. */
  isRow: boolean;
}

export function TaskCard({ task, actions, isRow }: TaskCardProps) {
  const item = useRef<HTMLLIElement>(null);
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: task.id,
    data: { task },
    disabled: isRow,
  });

  // Without this, keyboard users would be sent back to the top of the page.
  const refocus = useRef(() => actions.refocus(task.id));
  useLayoutEffect(() => {
    const element = item.current;
    return () => {
      // Later, because the task may be about to appear in another column.
      if (element?.contains(document.activeElement)) queueMicrotask(refocus.current);
    };
  }, []);

  return (
    <li
      ref={(element) => {
        item.current = element;
        setNodeRef(element);
      }}
      className={`card${isRow ? ' card-row' : ''}${isDragging ? ' card-dragging' : ''}`}
      {...listeners}
    >
      <CardContent task={task} actions={actions} isRow={isRow} />
    </li>
  );
}

export function CardContent({ task, actions, isRow }: TaskCardProps) {
  const done = task.status === 'completed';
  const Title = isRow ? 'h3' : 'h4';
  return (
    <>
      <button
        type="button"
        className={`icon check${done ? ' check-done' : ''}`}
        onClick={() => actions.move(task, done ? 'pending' : 'completed')}
      >
        {done ? <CircleCheck aria-hidden="true" /> : <Circle aria-hidden="true" />}
        <span className="visually-hidden">
          {done ? 'Reabrir' : 'Completar'} «{task.title}»
        </span>
      </button>
      <div className="card-body">
        <Title>
          <button
            type="button"
            className="card-title"
            id={`task-${task.id}`}
            onClick={() => actions.open(task)}
          >
            {task.title}
          </button>
        </Title>
        {task.labels.length > 0 && (
          <p className="labels">
            {task.labels.map((name) => (
              <Label key={name} name={name} />
            ))}
          </p>
        )}
        <div className="marks">
          {isRow && (
            <span className={`status status-${task.status}`}>{STATUS_LABELS[task.status]}</span>
          )}
          <PriorityMark priority={task.priority} />
          <DueMark task={task} />
          {task.description && (
            <span className="mark" title="Tiene descripción">
              <AlignLeft aria-hidden="true" />
              <span className="visually-hidden">Tiene descripción</span>
            </span>
          )}
        </div>
      </div>
      {task.status === 'pending' && (
        <button
          type="button"
          className="icon start"
          title="Empezar"
          onClick={() => actions.move(task, 'in_progress')}
        >
          <Play aria-hidden="true" />
          <span className="visually-hidden">Empezar «{task.title}»</span>
        </button>
      )}
    </>
  );
}
