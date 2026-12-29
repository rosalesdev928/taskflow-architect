import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { formatDuration } from '../src/format';
import { fakeApi, json, networkFailure, openApp, problem, rememberUser, report } from './helpers';

const done = (avgResolutionSeconds: number | null) =>
  report({
    status: 'completed',
    generatedAt: '2026-12-01T15:00:03.000Z',
    metrics: { pending: 3, completed: 7, avgResolutionSeconds },
  });

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

let api: ReturnType<typeof fakeApi>;
const polls = () => api.to('GET /reports/report-1').length;

/** Opens the app and requests a report, with the clock under control. */
async function generate() {
  await openApp('#resumen');
  await screen.findByRole('button', { name: 'Generar reporte' });
  vi.useFakeTimers();
  click('Generar reporte');
  await advance(100);
}

beforeEach(() => {
  rememberUser('ana');
  api = fakeApi();
  api.on('POST /reports', () => json(report(), 202));
  api.on('GET /reports/report-1', () => json(report()));
});

test('polls until the report is completed and shows its metrics', async () => {
  await generate();
  screen.getByText(/Estamos preparando tu reporte/);

  api.on('GET /reports/report-1', () => json(done(93_600)));
  await advance(2_100);

  screen.getByText('3');
  screen.getByText('7');
  screen.getByText('1 día y 2 horas');
  screen.getByText(/Generado:/);
  const finished = polls();
  await advance(10_000);
  expect(polls()).toBe(finished);
});

test('shows the last report again after a reload', async () => {
  api.on('GET /reports/report-1', () => json(done(45)));
  localStorage.setItem('taskflow.report.ana', 'report-1');
  await openApp('#resumen');

  await screen.findByText('70 % completado');
  expect(api.to('POST /reports')).toHaveLength(0);
});

test('forgets a remembered report that no longer exists', async () => {
  api.on('GET /reports/report-1', () => problem(404));
  localStorage.setItem('taskflow.report.ana', 'report-1');
  await openApp('#resumen');
  await waitFor(() => expect(polls()).toBe(1));

  screen.getByRole('button', { name: 'Generar reporte' });
  expect(screen.queryByRole('alert')).toBeNull();
});

test('explains the average when no task has been completed', async () => {
  api.on('GET /reports/report-1', () => json(done(null)));
  await generate();

  screen.getByText('Aún no completas ninguna tarea');
});

test('a failed report can be requested again', async () => {
  api.on('GET /reports/report-1', () =>
    json(report({ status: 'failed', generatedAt: '2026-12-01T15:00:03.000Z' })),
  );
  await generate();
  expect(screen.getByRole('alert').textContent).toMatch(/No pudimos generar tu reporte/);

  click('Generar otro reporte');
  await advance(100);

  expect(api.to('POST /reports')).toHaveLength(2);
});

test('stops polling a report that takes too long and lets the user check again', async () => {
  await generate();
  await advance(65_000);
  screen.getByText(/está tardando más de lo normal/);
  const stopped = polls();
  await advance(60_000);
  expect(polls()).toBe(stopped);

  api.on('GET /reports/report-1', () => json(done(45)));
  click('Consultar de nuevo');
  await advance(100);

  screen.getByText('45 segundos');
  expect(api.to('POST /reports')).toHaveLength(1);
});

test('a report that expires while it is pending can be requested again', async () => {
  await generate();
  await advance(65_000);
  api.on('GET /reports/report-1', () => problem(404));
  click('Consultar de nuevo');
  await advance(100);

  expect(screen.queryByText(/Estamos preparando/)).toBeNull();
  click('Generar reporte');
  await advance(100);
  expect(api.to('POST /reports')).toHaveLength(2);
});

test('a failure while polling stops it and can be retried', async () => {
  await generate();
  api.on('GET /reports/report-1', networkFailure);
  await advance(10_000);
  screen.getByText(/No pudimos consultar tu reporte/);
  const stopped = polls();
  await advance(20_000);
  expect(polls()).toBe(stopped);

  api.on('GET /reports/report-1', () => json(done(45)));
  click('Consultar de nuevo');
  await advance(100);

  screen.getByText('45 segundos');
});

test('explains a rate limit when requesting', async () => {
  api.on('POST /reports', () => problem(429, {}, { 'retry-after': '30' }));
  await generate();

  expect(screen.getByRole('alert').textContent).toMatch(/Espera 30 segundos/);
});

test.each([
  [0.4, 'menos de 1 segundo'],
  [1, '1 segundo'],
  [61, '1 minuto y 1 segundo'],
  [3_600, '1 hora'],
  [59.9, '1 minuto'],
  [2 * 86_400 + 3 * 3_600 + 59, '2 días y 3 horas'],
])('formats %s seconds as "%s"', (seconds, expected) => {
  expect(formatDuration(seconds)).toBe(expected);
});
