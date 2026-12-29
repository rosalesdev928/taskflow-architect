import { queryOptions } from '@tanstack/react-query';
import { getSummary } from '../api';
import { TASKS_KEY } from '../tasks/useTaskCache';

export const summaryQuery = (projectId: string | null) =>
  queryOptions({
    queryKey: [TASKS_KEY, 'summary', projectId],
    queryFn: ({ signal }) => getSummary(projectId, signal),
  });
