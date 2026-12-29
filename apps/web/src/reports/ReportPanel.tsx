import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getReport, type Report, requestReport } from '../api';
import { describeError, formatDateTime, formatDuration } from '../format';
import { ErrorNotice } from '../ui';

const POLL_MS = 2_000;
const POLL_LIMIT_MS = 60_000;

export function ReportPanel() {
  const client = useQueryClient();
  const [reportId, setReportId] = useState<string | null>(null);
  const [pollUntil, setPollUntil] = useState(0);
  const pollAgain = () => setPollUntil(Date.now() + POLL_LIMIT_MS);

  const generate = useMutation({
    mutationFn: requestReport,
    onSuccess: (report) => {
      client.setQueryData(['report', report.id], report);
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
  const pollFailed = poll.isError && !poll.isFetching;
  const stalled = report?.status === 'pending' && poll.dataUpdatedAt >= pollUntil;
  const waiting = generate.isPending || (report?.status === 'pending' && !stalled && !pollFailed);

  function checkAgain() {
    pollAgain();
    void poll.refetch();
  }

  return (
    <section className="panel report" aria-labelledby="report-title" aria-busy={waiting}>
      <h2 id="report-title">Reporte de avance</h2>
      <p className="meta">Resume tus tareas y cuánto tardas en completarlas.</p>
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
  return (
    <>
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
