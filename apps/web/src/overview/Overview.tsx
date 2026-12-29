import { useQuery } from '@tanstack/react-query';
import type { TaskSummary } from '../api';
import { describeError, formatDay } from '../format';
import { t } from '../i18n';
import { ReportPanel } from '../reports/ReportPanel';
import { ErrorNotice } from '../ui';
import { summaryQuery } from './summary';

export function Overview({ projectId }: { projectId: string | null }) {
  const { data, error, isPending, isError, refetch } = useQuery(summaryQuery(projectId));
  return (
    <section className="overview" aria-labelledby="page-title">
      {isPending && <p role="status">{t.overview.loading}</p>}
      {isError && (
        <ErrorNotice onRetry={() => void refetch()}>
          {t.overview.loadFailed} {describeError(error)}
        </ErrorNotice>
      )}
      {data && <Totals summary={data} />}
      <div className="overview-columns">
        {data && <CompletedByDay days={data.completedByDay} />}
        <ReportPanel />
      </div>
    </section>
  );
}

function Totals({ summary: { byStatus, overdue } }: { summary: TaskSummary }) {
  return (
    <dl className="totals">
      <div>
        <dt>{t.tasks.columns.pending}</dt>
        <dd>{byStatus.pending}</dd>
      </div>
      <div>
        <dt>{t.tasks.columns.in_progress}</dt>
        <dd>{byStatus.in_progress}</dd>
      </div>
      <div>
        <dt>{t.tasks.columns.completed}</dt>
        <dd>{byStatus.completed}</dd>
      </div>
      <div className={overdue > 0 ? 'total-overdue' : undefined}>
        <dt>{t.overview.overdue}</dt>
        <dd>{overdue}</dd>
      </div>
    </dl>
  );
}

function CompletedByDay({ days }: { days: TaskSummary['completedByDay'] }) {
  const max = Math.max(0, ...days.map(({ count }) => count));
  const total = days.reduce((sum, { count }) => sum + count, 0);
  return (
    <section className="panel" aria-labelledby="days-title">
      <h3 id="days-title">{t.overview.byDay}</h3>
      {total === 0 ? (
        <p className="empty">{t.overview.byDayEmpty}</p>
      ) : (
        <>
          <div className="bars" aria-hidden="true">
            {days.map(({ date, count }) => (
              <div key={date} className={count === max ? 'bar bar-max' : 'bar'}>
                <span className="bar-value">{count}</span>
                <i style={{ height: `${(count / max) * 100}%` }} />
                <span className="bar-day">{formatDay(date)}</span>
              </div>
            ))}
          </div>
          <table className="visually-hidden">
            <caption>{t.overview.byDayTable}</caption>
            <tbody>
              {days.map(({ date, count }) => (
                <tr key={date}>
                  <th scope="row">{formatDay(date)}</th>
                  <td>{count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
