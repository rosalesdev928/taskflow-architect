import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getReport, type Report, requestReport } from '../api';
import { describeError, formatDateTime, formatDuration } from '../format';
import { hasStatus } from '../http';
import { useSession } from '../session';
import { ErrorNotice } from '../ui';

const POLL_MS = 2_000;
const POLL_LIMIT_MS = 60_000;

export function ReportPanel() {
  const client = useQueryClient();
  const session = useSession();
  // Keeps the last report on screen after a reload.
  const storageKey = `taskflow.report.${session.status === 'signedIn' ? session.userId : ''}`;
  const [reportId, setReportId] = useState(() => localStorage.getItem(storageKey));
  const [pollUntil, setPollUntil] = useState(() => Date.now() + POLL_LIMIT_MS);
  const pollAgain = () => setPollUntil(Date.now() + POLL_LIMIT_MS);

  const generate = useMutation({
    mutationFn: requestReport,
    onSuccess: (report) => {
      client.setQueryData(['report', report.id], report);
      localStorage.setItem(storageKey, report.id);
      setReportId(report.id);
      pollAgain();
    },
  });

  const poll = useQuery({
    queryKey: ['report', reportId],
    queryFn: ({ signal }) => getReport(reportId as string, signal),
    enabled: reportId !== null,
    staleTime: ({ state }) => (state.data?.status === 'pending' ? 0 : Number.POSITIVE_INFINITY),
    refetchInterval: ({ state }) =>
      state.data?.status === 'pending' && state.status !== 'error' && Date.now() < pollUntil
        ? POLL_MS
        : false,
  });
  const report = poll.data;
  // While it asks again, the previous failure is no longer news.
  // A remembered report that expired is not a failure: there is just nothing to show.
  const pollFailed = poll.isError && !poll.isFetching && !hasStatus(poll.error, 404);
  const stalled = report?.status === 'pending' && poll.dataUpdatedAt >= pollUntil;
  const waiting = generate.isPending || (report?.status === 'pending' && !stalled && !pollFailed);

  function checkAgain() {
    pollAgain();
    void poll.refetch();
  }

  return (
    <section className="panel report" aria-labelledby="report-title" aria-busy={waiting}>
      <h3 id="report-title">Reporte de avance</h3>
      <p className="meta">
        Todas tus tareas, de cualquier proyecto, y cuánto tardas en completarlas.
      </p>
      <button
        type="button"
        className="primary"
        aria-disabled={waiting}
        onClick={() => waiting || generate.mutate()}
      >
        {waiting ? 'Generando…' : report ? 'Generar otro reporte' : 'Generar reporte'}
      </button>

      <div role="status">
        {waiting && <p>Estamos preparando tu reporte. Puedes seguir usando la página.</p>}
        {!waiting && report?.status === 'completed' && <Metrics report={report} />}
        {stalled && !pollFailed && (
          <div className="notice">
            <p>Tu reporte está tardando más de lo normal. Sigue en proceso.</p>
            <button type="button" onClick={checkAgain}>
              Consultar de nuevo
            </button>
          </div>
        )}
      </div>

      {generate.isError && (
        <ErrorNotice>No pudimos pedir el reporte. {describeError(generate.error)}</ErrorNotice>
      )}
      {!generate.isPending && report?.status === 'failed' && (
        <ErrorNotice>
          No pudimos generar tu reporte. Genera otro para intentarlo de nuevo.
        </ErrorNotice>
      )}
      {pollFailed && !generate.isPending && (
        <ErrorNotice onRetry={checkAgain} retryLabel="Consultar de nuevo">
          No pudimos consultar tu reporte. {describeError(poll.error)}
        </ErrorNotice>
      )}
    </section>
  );
}

function Metrics({ report: { metrics, generatedAt } }: { report: Report }) {
  if (!metrics || !generatedAt) return null;
  const { pending, completed, avgResolutionSeconds } = metrics;
  const total = pending + completed;
  return (
    <>
      {total > 0 && (
        <div className="progress">
          <label htmlFor="report-progress">
            {Math.floor((completed / total) * 100)} % completado
          </label>
          <progress id="report-progress" value={completed} max={total} />
        </div>
      )}
      <dl className="metrics">
        <div>
          <dt>Sin completar</dt>
          <dd>{pending}</dd>
        </div>
        <div>
          <dt>Completadas</dt>
          <dd>{completed}</dd>
        </div>
        <div className="wide">
          <dt>Tiempo promedio para completar</dt>
          <dd>
            {avgResolutionSeconds === null
              ? 'Aún no completas ninguna tarea'
              : formatDuration(avgResolutionSeconds)}
          </dd>
        </div>
      </dl>
      <div className="meta">
        <p>
          Generado: <time dateTime={generatedAt}>{formatDateTime(generatedAt)}</time>
        </p>
        <p>Puede no incluir cambios de los últimos segundos.</p>
      </div>
    </>
  );
}
