import { queryOptions } from '@tanstack/react-query';
import { getSummary } from '../api';
import { TASKS_KEY } from '../tasks/useTaskCache';

export const summaryQuery = queryOptions({
  queryKey: [TASKS_KEY, 'summary'],
  queryFn: ({ signal }) => getSummary(signal),
});
