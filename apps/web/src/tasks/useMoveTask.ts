import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { changeTaskStatus, type Task, type TaskStatus } from '../api';
import { describeError } from '../format';
import { hasStatus } from '../http';
import { useNotify } from '../notify';
import { STATUS_LABELS } from './labels';
import { useTaskCache } from './useTaskCache';

/** Moves a task at once, and puts it back if the API refuses. */
export function useMoveTask() {
  const cache = useTaskCache();
  const notify = useNotify();
  // A second move before the first ends would be sent with an old version.
  const moving = useRef(new Set<string>());

  const { mutate } = useMutation({
    mutationFn: ({ task, status }: { task: Task; status: TaskStatus }) =>
      changeTaskStatus(task, status),
    onMutate: async ({ task, status }) => {
      await cache.pause();
      const completedAt = status === 'completed' ? new Date().toISOString() : null;
      cache.replace({ ...task, status, completedAt });
    },
    onSuccess: (updated) => {
      cache.replace(updated);
      notify(`«${updated.title}» pasó a ${STATUS_LABELS[updated.status].toLowerCase()}.`);
    },
    onError: async (error, { task }) => {
      cache.replace(task);
      if (hasStatus(error, 404)) return notify(`«${task.title}» ya no existe.`, true);
      if (!hasStatus(error, 409)) {
        return notify(`No pudimos mover «${task.title}». ${describeError(error)}`, true);
      }
      notify(`«${task.title}» cambió desde otro lugar. Revisa su versión actual.`, true);
    },
    onSettled: (_data, _error, { task }) => {
      moving.current.delete(task.id);
      return cache.refresh();
    },
  });

  return (task: Task, status: TaskStatus) => {
    if (moving.current.has(task.id)) return;
    moving.current.add(task.id);
    mutate({ task, status });
  };
}
