import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { placeTask, type Task, type TaskStatus } from '../api';
import { describeError } from '../format';
import { hasStatus } from '../http';
import { t } from '../i18n';
import { useNotify } from '../notify';
import { useTaskCache } from './useTaskCache';

const MOVE_KEY = ['move-task'];

interface Move {
  task: Task;
  status: TaskStatus;
  /** The task that ends right above, or null to go first. */
  afterId: string | null;
}

/** Moves a task at once, and puts it back if the API refuses. */
export function useMoveTask() {
  const client = useQueryClient();
  const cache = useTaskCache();
  const notify = useNotify();
  // A second move before the first ends would be sent with an old version.
  const moving = useRef(new Set<string>());

  const { mutate } = useMutation({
    mutationKey: MOVE_KEY,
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
          ? t.tasks.reordered(updated.title)
          : t.tasks.moved(updated.title, t.fields.statuses[updated.status]),
      );
    },
    onError: async (error, { task }, context) => {
      cache.replace(task, context?.previous);
      if (hasStatus(error, 404)) return notify(t.tasks.gone(task.title), true);
      if (!hasStatus(error, 409)) {
        return notify(`${t.tasks.moveFailed(task.title)} ${describeError(error)}`, true);
      }
      notify(t.tasks.boardChanged, true);
    },
    onSettled: (_data, _error, { task }) => {
      moving.current.delete(task.id);
      // The last move under way refreshes: before that, the API would undo the others on screen.
      if (client.isMutating({ mutationKey: MOVE_KEY }) === 1) return cache.refresh();
    },
  });

  /** False if that task is still moving. */
  return (task: Task, status: TaskStatus, afterId: string | null = null): boolean => {
    if (moving.current.has(task.id)) return false;
    moving.current.add(task.id);
    mutate({ task, status, afterId });
    return true;
  };
}
