import { useDraggable } from '@dnd-kit/core';
import { AlignLeft, ArrowUpToLine, Circle, CircleCheck, Play } from 'lucide-react';
import { type KeyboardEvent, useLayoutEffect, useRef } from 'react';
import type { Task, TaskStatus } from '../api';
import { t } from '../i18n';
import { DueMark, Label, PriorityMark, ProjectMark, StepsMark } from './labels';

export interface TaskActions {
  open: (task: Task) => void;
  /** After another task of that column, or first. False if that task is still moving. */
  move: (task: Task, status: TaskStatus, afterId?: string | null) => boolean;
  /** Finds where the focus goes when the card that had it leaves its place. */
  refocus: (taskId: string) => void;
}

interface TaskCardProps {
  task: Task;
  actions: TaskActions;
  /** In a row the status is not obvious, and there is nowhere to drag it. */
  isRow: boolean;
  /** Unless the filter already says it. */
  showProject: boolean;
  /** Moves the card one place in its column. Absent where the order cannot change. */
  onStep?: ((direction: -1 | 1) => void) | undefined;
  isFirst?: boolean;
  isDropAbove?: boolean;
}

export function TaskCard({ isDropAbove = false, ...card }: TaskCardProps) {
  const { task, actions, isRow } = card;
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
      className={`card${isRow ? ' card-row' : ''}${isDragging ? ' card-dragging' : ''}${isDropAbove ? ' drop-below' : ''}`}
      data-task={task.id}
      {...listeners}
    >
      <CardContent {...card} />
    </li>
  );
}

export function CardContent({
  task,
  actions,
  isRow,
  showProject,
  onStep,
  isFirst = true,
}: TaskCardProps) {
  const done = task.status === 'completed';
  const Title = isRow ? 'h3' : 'h4';

  function onKeyDown(event: KeyboardEvent) {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    onStep?.(event.key === 'ArrowUp' ? -1 : 1);
  }

  return (
    <>
      <button
        type="button"
        className={`icon check${done ? ' check-done' : ''}`}
        onClick={() => actions.move(task, done ? 'pending' : 'completed')}
      >
        {done ? <CircleCheck aria-hidden="true" /> : <Circle aria-hidden="true" />}
        <span className="visually-hidden">
          {done ? t.tasks.reopen(task.title) : t.tasks.complete(task.title)}
        </span>
      </button>
      <div className="card-body">
        <Title>
          <button
            type="button"
            className="card-title"
            id={`task-${task.id}`}
            onClick={() => actions.open(task)}
            onKeyDown={onKeyDown}
            aria-keyshortcuts={onStep && 'Alt+ArrowUp Alt+ArrowDown'}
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
            <span className={`status status-${task.status}`}>{t.fields.statuses[task.status]}</span>
          )}
          <PriorityMark priority={task.priority} />
          <DueMark task={task} />
          <StepsMark steps={task.checklist} />
          {task.description && (
            <span className="mark description-mark" title={t.fields.hasDescription}>
              <AlignLeft aria-hidden="true" />
              <span className="visually-hidden">{t.fields.hasDescription}</span>
            </span>
          )}
          {showProject && <ProjectMark id={task.projectId} />}
        </div>
      </div>
      <div className="card-actions">
        {!isRow && !isFirst && (
          <button
            type="button"
            className="icon"
            title={t.tasks.toTop}
            onClick={() => actions.move(task, task.status)}
          >
            <ArrowUpToLine aria-hidden="true" />
            <span className="visually-hidden">{t.tasks.taskToTop(task.title)}</span>
          </button>
        )}
        {task.status === 'pending' && (
          <button
            type="button"
            className="icon"
            title={t.tasks.start}
            onClick={() => actions.move(task, 'in_progress')}
          >
            <Play aria-hidden="true" />
            <span className="visually-hidden">{t.tasks.startTask(task.title)}</span>
          </button>
        )}
      </div>
    </>
  );
}
