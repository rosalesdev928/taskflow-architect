import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { createTask, type TaskContent } from '../api';
import { describeError } from '../format';
import { hasStatus } from '../http';
import { t } from '../i18n';
import { useNotify } from '../notify';
import { useIsMounted } from '../useIsMounted';
import { useTaskCache } from './useTaskCache';

export const describeCreateError = (error: unknown): string =>
  hasStatus(error, 422) ? t.tasks.createUnconfirmed : describeError(error);

export function useCreateTask(onCreated: () => void) {
  const cache = useTaskCache();
  const notify = useNotify();
  const isMounted = useIsMounted();
  const submission = useRef<{ content: string; key: string } | null>(null);

  /** Sending the same content again keeps its key: if the first try did arrive, no copy is made. */
  function keyFor(task: Partial<TaskContent>): string {
    const content = JSON.stringify(task);
    if (submission.current?.content !== content) {
      submission.current = { content, key: crypto.randomUUID() };
    }
    return submission.current.key;
  }

  return useMutation({
    mutationFn: (content: Pick<TaskContent, 'title'> & Partial<TaskContent>) =>
      createTask(content, keyFor(content)),
    onSuccess: (task) => {
      submission.current = null;
      cache.replace(task);
      notify(t.tasks.created(task.title));
      if (isMounted()) onCreated();
      void cache.refresh();
    },
    onError: (error, { title }) => {
      if (!isMounted()) notify(`${t.common.notSaved(title)} ${describeCreateError(error)}`, true);
      // The API holds this key for other content, so it can never succeed.
      if (hasStatus(error, 422)) submission.current = null;
    },
  });
}
