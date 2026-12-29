import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { type Activity, getActivity } from '../api';
import { describeError, formatDateTime } from '../format';
import { t } from '../i18n';
import { ErrorNotice } from '../ui';
import { TASKS_KEY } from './useTaskCache';

function describe(activity: Activity): string {
  switch (activity.type) {
    case 'created':
      return t.history.created;
    case 'status_changed':
      return t.history.moved(t.fields.statuses[activity.from], t.fields.statuses[activity.to]);
    case 'edited':
      return t.history.edited(
        new Intl.ListFormat(t.locale).format(
          activity.fields.map((field) => t.history.fields[field]),
        ),
      );
  }
}

/** Asked for only when the user opens it. */
export function History({ taskId }: { taskId: string }) {
  const [isOpen, setOpen] = useState(false);
  const { data, error, isPending, isError, refetch } = useQuery({
    queryKey: [TASKS_KEY, 'activity', taskId],
    queryFn: ({ signal }) => getActivity(taskId, signal),
    enabled: isOpen,
  });
  return (
    <details className="history" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.history.title}</summary>
      {isError ? (
        <ErrorNotice onRetry={() => void refetch()}>{describeError(error)}</ErrorNotice>
      ) : isPending ? (
        <p className="meta">{t.common.loading}</p>
      ) : data.items.length === 0 ? (
        <p className="meta">{t.history.empty}</p>
      ) : (
        <ol>
          {data.items.map((activity) => (
            <li key={activity.at + activity.type}>
              {describe(activity)}
              <time dateTime={activity.at}>{formatDateTime(activity.at)}</time>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
