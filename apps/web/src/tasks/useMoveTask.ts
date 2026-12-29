import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { placeTask, type Task, type TaskStatus } from '../api';
import { describeError } from '../format';
import { hasStatus } from '../http';
import { useNotify } from '../notify';
import { STATUS_LABELS } from './labels';
import { useTaskCache } from './useTaskCache';

interface Move {
  task: Task;
  status: TaskStatus;
  /** The task that ends right above, or null to go first. */
  afterId: string | null;
}

/** Moves a task at once, and puts it back if the API refuses. */
export function useMoveTask() {
  const cache = useTaskCache();
  const notify = useNotify();
  // A second move before the first ends would be sent with an old version.
  const moving = useRef(new Set<string>());

  const { mutate } = useMutation({
    mutationFn: ({ task, status, afterId }: Move) => placeTask(task, status, afterId),
    onMutate: async ({ task, status, afterId }) => {
      await cache.pause();
      const previous = cache.above(task);
      const completedAt = status === 'completed' ? new Date().toISOString() : null;
      cache.replace({ ...task, status, completedAt }, afterId);
      return { previous };
    },
    onSuccess: (updated, { task }) => {
      cache.replace(updated);
      notify(
        updated.status === task.status
          ? `«${updated.title}» cambió de lugar.`
          : `«${updated.title}» pasó a ${STATUS_LABELS[updated.status].toLowerCase()}.`,
      );
    },
    onError: async (error, { task }, context) => {
      cache.replace(task, context?.previous);
      if (hasStatus(error, 404)) return notify(`«${task.title}» ya no existe.`, true);
      if (!hasStatus(error, 409)) {
        return notify(`No pudimos mover «${task.title}». ${describeError(error)}`, true);
      }
      notify('El tablero cambió desde otro lugar. Revisa cómo está ahora.', true);
    },
    onSettled: (_data, _error, { task }) => {
      moving.current.delete(task.id);
      return cache.refresh();
    },
  });

  return (task: Task, status: TaskStatus, afterId: string | null = null) => {
    if (moving.current.has(task.id)) return;
    moving.current.add(task.id);
    mutate({ task, status, afterId });
  };
}
