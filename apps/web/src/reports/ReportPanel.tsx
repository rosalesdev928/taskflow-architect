import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getReport, type Report, requestReport } from '../api';
import { describeError, formatDateTime, formatDuration } from '../format';
import { hasStatus } from '../http';
import { t } from '../i18n';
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
  // A remembered report that expired is not a failure: there is just nothing to show.
  const expired = hasStatus(poll.error, 404);
  const report = expired ? undefined : poll.data;
  // While it asks again, the previous failure is no longer news.
  const pollFailed = poll.isError && !poll.isFetching && !expired;
  const stalled = report?.status === 'pending' && poll.dataUpdatedAt >= pollUntil;
  const waiting = generate.isPending || (report?.status === 'pending' && !stalled && !pollFailed);

  function checkAgain() {
    pollAgain();
    void poll.refetch();
  }

  return (
    <section className="panel report" aria-labelledby="report-title" aria-busy={waiting}>
      <h3 id="report-title">{t.report.title}</h3>
      <p className="meta">{t.report.about}</p>
      <button
        type="button"
        className="primary"
        aria-disabled={waiting}
        onClick={() => waiting || generate.mutate()}
      >
        {waiting ? t.report.generating : report ? t.report.generateAgain : t.report.generate}
      </button>

      <div role="status">
        {waiting && <p>{t.report.waiting}</p>}
        {!waiting && report?.status === 'completed' && <Metrics report={report} />}
        {stalled && !pollFailed && (
          <div className="notice">
            <p>{t.report.stalled}</p>
            <button type="button" onClick={checkAgain}>
              {t.report.checkAgain}
            </button>
          </div>
        )}
      </div>

      {generate.isError && (
        <ErrorNotice>
          {t.report.requestFailed} {describeError(generate.error)}
        </ErrorNotice>
      )}
      {!generate.isPending && report?.status === 'failed' && (
        <ErrorNotice>{t.report.failed}</ErrorNotice>
      )}
      {pollFailed && !generate.isPending && (
        <ErrorNotice onRetry={checkAgain} retryLabel={t.report.checkAgain}>
          {t.report.checkFailed} {describeError(poll.error)}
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
            {t.report.progress(Math.floor((completed / total) * 100))}
          </label>
          <progress id="report-progress" value={completed} max={total} />
        </div>
      )}
      <dl className="metrics">
        <div>
          <dt>{t.report.open}</dt>
          <dd>{pending}</dd>
        </div>
        <div>
          <dt>{t.report.completed}</dt>
          <dd>{completed}</dd>
        </div>
        <div className="wide">
          <dt>{t.report.average}</dt>
          <dd>
            {avgResolutionSeconds === null
              ? t.report.noAverage
              : formatDuration(avgResolutionSeconds)}
          </dd>
        </div>
      </dl>
      <div className="meta">
        <p>
          {t.report.generatedAt} <time dateTime={generatedAt}>{formatDateTime(generatedAt)}</time>
        </p>
        <p>{t.report.delay}</p>
      </div>
    </>
  );
}
