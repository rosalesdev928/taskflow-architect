import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type client, signUp, startApp } from './helpers.js';

let app: NestFastifyApplication;
let request: ReturnType<typeof client>;
beforeAll(async () => {
  app = await startApp();
});
beforeEach(async () => {
  ({ request } = await signUp(app));
});
afterAll(() => app.close());

const create = async (title = 'Task') => (await request('POST', '/tasks', { title })).body;

describe('task lifecycle', () => {
  it('creates, edits, completes, reopens and deletes', async () => {
    const created = await request('POST', '/tasks', { title: ' Write docs ', description: 'soon' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ title: 'Write docs', status: 'pending', version: 1 });
    expect(created.body).not.toHaveProperty('userId');
    const path = `/tasks/${created.body.id}`;

    const edited = await request('PATCH', path, { version: 1, title: 'Write the docs' });
    expect(edited.body).toMatchObject({ title: 'Write the docs', description: 'soon', version: 2 });

    const completed = await request('PATCH', `${path}/status`, { version: 2, status: 'completed' });
    expect(completed.body).toMatchObject({ status: 'completed', completedAt: expect.any(String) });

    const reopened = await request('PATCH', `${path}/status`, { version: 3, status: 'pending' });
    expect(reopened.body).toMatchObject({ status: 'pending', completedAt: null, version: 4 });
    expect((await request('GET', path)).body).toEqual(reopened.body);

    expect((await request('DELETE', path)).status).toBe(204);
    expect((await request('GET', path)).status).toBe(404);
    expect((await request('DELETE', path)).status).toBe(404);
  });

  it('rejects a stale version and a repeated status', async () => {
    const { id } = await create();
    const change = (version: number, status: string) =>
      request('PATCH', `/tasks/${id}/status`, { version, status });
    expect((await change(1, 'completed')).status).toBe(200);
    expect((await change(1, 'pending')).status).toBe(409);
    expect((await change(2, 'completed')).status).toBe(409);
  });

  it('accepts one of several simultaneous edits', async () => {
    const { id } = await create();
    const results = await Promise.all(
      ['a', 'b', 'c', 'd'].map((title) => request('PATCH', `/tasks/${id}`, { version: 1, title })),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409, 409, 409]);
  });
});

it("never exposes or changes another user's task", async () => {
  const { id } = await create('private');
  const path = `/tasks/${id}`;
  const { request: stranger } = await signUp(app);
  const attempts = await Promise.all([
    stranger('GET', path),
    stranger('PATCH', path, { version: 1, title: 'mine' }),
    stranger('PATCH', `${path}/status`, { version: 1, status: 'completed' }),
    stranger('DELETE', path),
  ]);
  expect(attempts.map((attempt) => attempt.status)).toEqual([404, 404, 404, 404]);
  expect((await stranger('GET', '/tasks')).body.items).toEqual([]);
  expect((await request('GET', path)).body).toMatchObject({ title: 'private', version: 1 });
});

describe('planning', () => {
  it('stores priority, due date and labels, and clears the date', async () => {
    const planned = { title: 'Plan', priority: 'high', dueDate: '2028-02-29', labels: ['Web'] };
    const { body } = await request('POST', '/tasks', planned);
    expect(body).toMatchObject(planned);
    const edit = await request('PATCH', `/tasks/${body.id}`, { version: 1, dueDate: null });
    expect(edit.body).toMatchObject({ ...planned, dueDate: null });
    expect(await create()).toMatchObject({ priority: 'medium', dueDate: null, labels: [] });
  });

  it.each([
    { priority: 'urgent' },
    { priority: null },
    { dueDate: '2027-02-29' },
    { dueDate: '0000-01-01' },
    { dueDate: '2027-01-01T10:00:00Z' },
    { labels: 'web' },
    { labels: [''] },
    { labels: ['a\0'] },
    { labels: ['x'.repeat(31)] },
    { labels: ['a', 'b', 'c', 'd', 'e', 'f'] },
  ])('rejects %j', async (fields) => {
    expect((await request('POST', '/tasks', { title: 'x', ...fields })).status).toBe(400);
  });

  it('searches text literally in titles, descriptions and labels', async () => {
    await request('POST', '/tasks', { title: 'Reach 100% coverage' });
    await request('POST', '/tasks', { title: 'Other', description: 'the COVERAGE report' });
    await request('POST', '/tasks', { title: 'Third', labels: ['Coverage'], priority: 'high' });
    await request('POST', '/tasks', { title: '1000 users' });
    const titles = async (query: object) => {
      const { body } = await request('GET', `/tasks?${new URLSearchParams({ ...query })}`);
      return body.items.map((task: { title: string }) => task.title);
    };
    expect(await titles({ search: ' coverage ' })).toEqual([
      'Third',
      'Other',
      'Reach 100% coverage',
    ]);
    expect(await titles({ search: '100%' })).toEqual(['Reach 100% coverage']);
    expect(await titles({ search: 'coverage', priority: 'high' })).toEqual(['Third']);
    expect(await titles({ search: '\\' })).toEqual([]);
  });
});

describe('summary', () => {
  it('counts by status, overdue tasks and completions of the last 14 days', async () => {
    const empty = (await request('GET', '/tasks/summary')).body;
    expect(empty).toMatchObject({ byStatus: { pending: 0, in_progress: 0, completed: 0 } });
    expect(empty.completedByDay).toHaveLength(14);

    await request('POST', '/tasks', { title: 'late', dueDate: '2020-01-01' });
    await request('POST', '/tasks', { title: 'in time', dueDate: '2999-01-01' });
    const done = (await request('POST', '/tasks', { title: 'done', dueDate: '2020-01-01' })).body;
    await request('PATCH', `/tasks/${done.id}/status`, { version: 1, status: 'completed' });

    const { body } = await request('GET', '/tasks/summary?timeZone=America/Lima');
    expect(body).toMatchObject({
      byStatus: { pending: 2, in_progress: 0, completed: 1 },
      overdue: 1,
    });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format();
    expect(body.completedByDay.at(-1)).toEqual({ date: today, count: 1 });
    const { request: stranger } = await signUp(app);
    expect((await stranger('GET', '/tasks/summary')).body.byStatus.pending).toBe(0);
  });

  it.each(['Mars/Base', '+05:00', ''])('rejects the time zone "%s"', async (timeZone) => {
    const query = new URLSearchParams({ timeZone });
    expect((await request('GET', `/tasks/summary?${query}`)).status).toBe(400);
  });
});

it('returns the signed-in user', async () => {
  const { request: me, credentials } = await signUp(app);
  const { status, body } = await me('GET', '/users/me');
  expect(status).toBe(200);
  expect(body).toEqual({ id: expect.any(String), email: credentials.email });
});

describe('idempotency key', () => {
  it('creates a single task for repeated and simultaneous requests', async () => {
    const headers = { 'idempotency-key': randomUUID() };
    const send = () => request('POST', '/tasks', { title: 'once' }, headers);
    const results = [...(await Promise.all([send(), send(), send()])), await send()];
    expect(results.map((result) => result.status).sort()).toEqual([200, 200, 200, 201]);
    expect(new Set(results.map((result) => result.body.id)).size).toBe(1);
    expect((await request('GET', '/tasks')).body.items).toHaveLength(1);
  });

  it('rejects a key reused with different content', async () => {
    const headers = { 'idempotency-key': randomUUID() };
    const send = (body: object) => request('POST', '/tasks', body, headers);
    const first = await send({ title: 'first' });
    expect((await send({ title: 'second' })).status).toBe(422);
    expect((await send({ title: 'first', description: 'more' })).status).toBe(422);

    // The comparison is with the original request, not with the edited task.
    await request('PATCH', `/tasks/${first.body.id}`, { version: 1, title: 'edited' });
    expect(await send({ title: 'first' })).toMatchObject({
      status: 200,
      body: { title: 'edited' },
    });
  });

  it('survives the task being deleted during a retry', async () => {
    const results: number[] = [];
    for (let round = 0; round < 40; round++) {
      const headers = { 'idempotency-key': randomUUID() };
      const send = () => request('POST', '/tasks', { title: 'once' }, headers);
      const { body } = await send();
      const [, ...retries] = await Promise.all([
        request('DELETE', `/tasks/${body.id}`),
        ...Array.from({ length: 6 }, send),
      ]);
      results.push(...retries.map((retry) => retry.status));
    }
    expect(results.filter((status) => status !== 200 && status !== 201)).toEqual([]);
  });

  it('is private to each user', async () => {
    const headers = { 'idempotency-key': 'shared-key' };
    const { request: other } = await signUp(app);
    const mine = await request('POST', '/tasks', { title: 'mine' }, headers);
    const theirs = await other('POST', '/tasks', { title: 'theirs' }, headers);
    expect([mine.status, theirs.status]).toEqual([201, 201]);
    expect(theirs.body.title).toBe('theirs');
  });
});

describe('listing', () => {
  it('walks every page once, newest first', async () => {
    // Created in parallel, so several share the same millisecond.
    const created = await Promise.all(Array.from({ length: 7 }, (_, i) => create(`task ${i}`)));
    const seen: { id: string; createdAt: string }[] = [];
    let cursor: string | null = null;
    do {
      const page = await request('GET', `/tasks?limit=3${cursor ? `&cursor=${cursor}` : ''}`);
      expect(page.status).toBe(200);
      seen.push(...page.body.items);
      cursor = page.body.nextCursor;
    } while (cursor);
    expect(seen.map((task) => task.id).sort()).toEqual(created.map((task) => task.id).sort());
    const dates = seen.map((task) => task.createdAt);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('has no next page when the last one is exactly full', async () => {
    await Promise.all([create(), create()]);
    expect((await request('GET', '/tasks?limit=2')).body.nextCursor).toBeNull();
  });

  it('filters by status', async () => {
    const [first] = await Promise.all([create('done'), create('open')]);
    await request('PATCH', `/tasks/${first.id}/status`, { version: 1, status: 'completed' });
    const { body } = await request('GET', '/tasks?status=completed');
    expect(body.items).toMatchObject([{ title: 'done' }]);
  });
});

describe('invalid requests', () => {
  // A valid JavaScript date that PostgreSQL cannot store.
  const ancientCursor = Buffer.from(`-004800-01-01T00:00:00.000Z|${randomUUID()}`).toString(
    'base64url',
  );

  it.each([
    ['POST', '/tasks', {}],
    ['POST', '/tasks', { title: '   ' }],
    ['POST', '/tasks', { title: 'x'.repeat(201) }],
    ['POST', '/tasks', { title: 'ok', description: null }],
    ['POST', '/tasks', { title: 'ok', status: 'completed' }],
    ['POST', '/tasks', { title: 'a\u0000b' }],
    ['POST', '/tasks', { title: 'ok', description: 'a\u0000b' }],
    ['POST', '/tasks', { title: 'half an emoji \ud83d' }],
    ['POST', '/tasks', { title: 'ok', checklist: [{ text: '\ud83d', done: false }] }],
    ['POST', '/tasks', { title: 'ok', checklist: [[]] }],
    ['PATCH', `/tasks/${randomUUID()}`, { version: 1, checklist: [[]] }],
    ['PATCH', `/tasks/${randomUUID()}`, { version: 1, title: 'a\u0000b' }],
    ['GET', '/tasks?limit=0', undefined],
    ['GET', '/tasks?limit=101', undefined],
    ['GET', '/tasks?limit=abc', undefined],
    ['GET', '/tasks?status=archived', undefined],
    ['GET', '/tasks?cursor=broken', undefined],
    ['GET', `/tasks?cursor=${ancientCursor}`, undefined],
    ['GET', '/tasks/%zz', undefined],
    ['GET', '/tasks/not-a-uuid', undefined],
    ['PATCH', `/tasks/${randomUUID()}`, { title: 'no version' }],
    ['PATCH', `/tasks/${randomUUID()}/status`, { version: 1, status: 'archived' }],
  ] as const)('%s %s is a 400', async (method, path, body) => {
    const response = await request(method, path, body);
    expect(response.status).toBe(400);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body).toMatchObject({ status: 400, requestId: expect.any(String) });
  });
});
