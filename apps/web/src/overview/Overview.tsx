import { useQuery } from '@tanstack/react-query';
import type { TaskSummary } from '../api';
import { describeError, formatDay } from '../format';
import { ReportPanel } from '../reports/ReportPanel';
import { ErrorNotice } from '../ui';
import { summaryQuery } from './summary';

export function Overview({ projectId }: { projectId: string | null }) {
  const { data, error, isPending, isError, refetch } = useQuery(summaryQuery(projectId));
  return (
    <section className="overview" aria-labelledby="page-title">
      {isPending && <p role="status">Calculando tu resumen…</p>}
      {isError && (
        <ErrorNotice onRetry={() => void refetch()}>
          No pudimos cargar tu resumen. {describeError(error)}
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
        <dt>Pendientes</dt>
        <dd>{byStatus.pending}</dd>
      </div>
      <div>
        <dt>En progreso</dt>
        <dd>{byStatus.in_progress}</dd>
      </div>
      <div>
        <dt>Completadas</dt>
        <dd>{byStatus.completed}</dd>
      </div>
      <div className={overdue > 0 ? 'total-overdue' : undefined}>
        <dt>Vencidas</dt>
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
      <h3 id="days-title">Completadas en los últimos 14 días</h3>
      {total === 0 ? (
        <p className="empty">Cuando completes una tarea, verás aquí tu ritmo de cada día.</p>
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
            <caption>Tareas completadas por día</caption>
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
