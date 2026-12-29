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

  it('rejects a stale version and a forbidden transition', async () => {
    const { id } = await create();
    const change = (version: number, status: string) =>
      request('PATCH', `/tasks/${id}/status`, { version, status });
    expect((await change(1, 'completed')).status).toBe(200);
    expect((await change(1, 'pending')).status).toBe(409);
    expect((await change(2, 'in_progress')).status).toBe(409);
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
