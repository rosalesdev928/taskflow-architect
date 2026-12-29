import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { EventEnvelope } from '../../src/shared/application/events.js';
import { createDb, type Db } from '../../src/shared/infrastructure/database.js';
import { KyselyUnitOfWork } from '../../src/shared/infrastructure/kysely-unit-of-work.js';
import { CreateTask } from '../../src/tasks/application/create-task.js';
import { KyselyActivityLog } from '../../src/tasks/infrastructure/kysely-activity-log.js';
import { KyselyTaskRepository } from '../../src/tasks/infrastructure/kysely-task.repository.js';
import { type client, signUp, startApp } from './helpers.js';

const ajv = new Ajv2020({ strictTypes: false });
addFormats.default(ajv);
const isValid = ajv.compile(
  createRequire(import.meta.url)('@taskflow/contracts/events.v1.schema.json'),
);

let app: NestFastifyApplication;
let db: Db;
let request: ReturnType<typeof client>;
beforeAll(async () => {
  db = createDb(inject('db'), console.error);
  app = await startApp();
});
beforeEach(async () => {
  ({ request } = await signUp(app));
});
afterAll(() => Promise.all([app.close(), db.destroy()]));

async function eventsAbout(id: string): Promise<EventEnvelope[]> {
  const rows = await db
    .selectFrom('app.outbox')
    .select('payload')
    .where(sql<boolean>`${id} IN (payload->'data'->>'taskId', payload->'data'->>'reportId')`)
    .orderBy('id')
    .execute();
  return rows.map((row) => row.payload);
}

describe('task events', () => {
  it('follow the contract and carry the request id', async () => {
    const send = (step: string, method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: object) =>
      request(method, path, body, { 'x-request-id': step });
    const { id } = (await send('create', 'POST', '/tasks', { title: 'Task' })).body;
    await send('start', 'PATCH', `/tasks/${id}/status`, { version: 1, status: 'in_progress' });
    await send('edit', 'PATCH', `/tasks/${id}`, { version: 2, title: 'Edited' });
    await send('complete', 'PATCH', `/tasks/${id}/status`, { version: 3, status: 'completed' });
    await send('reopen', 'PATCH', `/tasks/${id}/status`, { version: 4, status: 'pending' });
    await send('delete', 'DELETE', `/tasks/${id}`);

    const events = await eventsAbout(id);
    expect(
      events.map(({ type, correlationId, data }) => [
        type,
        correlationId,
        'version' in data && data.version,
      ]),
    ).toEqual([
      ['task.created', 'create', 1],
      ['task.completed', 'complete', 4],
      ['task.reopened', 'reopen', 5],
      ['task.deleted', 'delete', 6],
    ]);
    for (const event of events) expect(isValid(event), JSON.stringify(isValid.errors)).toBe(true);
  });

  it('are written once for repeated and rejected requests', async () => {
    const headers = { 'idempotency-key': randomUUID() };
    const create = () => request('POST', '/tasks', { title: 'once' }, headers);
    const [{ body }] = await Promise.all([create(), create(), create()]);
    const complete = () =>
      request('PATCH', `/tasks/${body.id}/status`, { version: 1, status: 'completed' });
    await Promise.all([complete(), complete(), complete()]);
    expect((await eventsAbout(body.id)).map((event) => event.type)).toEqual([
      'task.created',
      'task.completed',
    ]);
  });

  it('and the task are stored together or not at all', async () => {
    const { body } = await request('POST', '/tasks', { title: 'owner' });
    const { user_id: userId } = await db
      .selectFrom('app.tasks')
      .select('user_id')
      .where('id', '=', body.id)
      .executeTakeFirstOrThrow();
    const failingOutbox = { append: () => Promise.reject(new Error('disk full')) };
    const unitOfWork = new KyselyUnitOfWork(db, (tx) => ({
      tasks: new KyselyTaskRepository(tx),
      activity: new KyselyActivityLog(tx),
      events: failingOutbox,
    }));
    const create = new CreateTask(unitOfWork, () => new Date());
    await expect(create.execute({ userId, title: 'lost' })).rejects.toThrow('disk full');
    expect((await request('GET', '/tasks')).body.items).toMatchObject([{ title: 'owner' }]);
  });
});

describe('reports', () => {
  const analytics = () => createDb({ ...inject('db'), user: 'taskflow_worker' }, console.error);
  const requestReport = async () => (await request('POST', '/reports')).body;

  it('are accepted as pending with a valid event', async () => {
    const response = await request('POST', '/reports');
    expect(response.status).toBe(202);
    expect(response.headers.location).toBe(`/api/v1/reports/${response.body.id}`);
    const report = await request('GET', `/reports/${response.body.id}`);
    expect(report.body).toMatchObject({ status: 'pending', generatedAt: null, metrics: null });
    const events = await eventsAbout(response.body.id);
    expect(events).toMatchObject([{ type: 'report.requested' }]);
    expect(isValid(events[0]), JSON.stringify(isValid.errors)).toBe(true);
  });

  it('show what the worker stored, only to their owner', async () => {
    const [done, failed] = [await requestReport(), await requestReport()];
    const worker = analytics();
    const row = { user_id: randomUUID(), generated_at: new Date() };
    await worker
      .insertInto('analytics.reports')
      .values([
        {
          ...row,
          report_id: done.id,
          status: 'completed',
          pending: 2,
          completed: 1,
          avg_resolution_seconds: 90.5,
          error: null,
        },
        {
          ...row,
          report_id: failed.id,
          status: 'failed',
          pending: null,
          completed: null,
          avg_resolution_seconds: null,
          error: 'internal detail',
        },
      ])
      .execute();
    await worker.destroy();

    expect((await request('GET', `/reports/${done.id}`)).body).toMatchObject({
      status: 'completed',
      metrics: { pending: 2, completed: 1, avgResolutionSeconds: 90.5 },
    });
    const failure = await request('GET', `/reports/${failed.id}`);
    expect(failure.body).toMatchObject({ status: 'failed', metrics: null });
    expect(JSON.stringify(failure.body)).not.toContain('internal detail');

    const { request: stranger } = await signUp(app);
    expect((await stranger('GET', `/reports/${done.id}`)).status).toBe(404);
  });

  it('have their own limit per user', async () => {
    const rateLimit = {
      windowSeconds: 60,
      auth: 10_000,
      default: 10_000,
      report: 2,
      account: 10_000,
      accountWindowSeconds: 60,
    };
    const limited = await startApp({ rateLimit });
    const [{ request: one }, { request: other }] = [await signUp(limited), await signUp(limited)];
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await one('POST', '/reports')).status);
    expect(statuses).toEqual([202, 202, 429]);
    expect((await one('GET', '/tasks')).status).toBe(200);
    expect((await other('POST', '/reports')).status).toBe(202);
    await limited.close();
  });

  it('are forgotten after 30 days', async () => {
    const [old, recent] = [await requestReport(), await requestReport()];
    const age = (id: string, days: number) =>
      db
        .updateTable('app.report_requests')
        .set({ requested_at: new Date(Date.now() - days * 86_400_000) })
        .where('id', '=', id)
        .execute();
    await Promise.all([age(old.id, 31), age(recent.id, 29)]);
    await requestReport();
    expect((await request('GET', `/reports/${old.id}`)).status).toBe(404);
    expect((await request('GET', `/reports/${recent.id}`)).status).toBe(200);
  });

  it('cannot be written by the API role', async () => {
    await expect(sql`DELETE FROM analytics.reports`.execute(db)).rejects.toThrow('permission');
  });
});
