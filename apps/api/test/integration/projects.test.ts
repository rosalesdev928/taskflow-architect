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

const createProject = async (name = 'Web') => (await request('POST', '/projects', { name })).body;
const createTask = async (title: string, fields: object = {}) =>
  (await request('POST', '/tasks', { title, ...fields })).body;
const titles = async (query = '') =>
  (await request('GET', `/tasks?${query}`)).body.items.map((task: { title: string }) => task.title);

describe('projects', () => {
  it('are created, edited, listed by name and deleted', async () => {
    const web = await request('POST', '/projects', { name: ' web ', color: 'teal' });
    expect(web.status).toBe(201);
    expect(web.body).toMatchObject({ name: 'web', color: 'teal' });
    expect(web.body).not.toHaveProperty('userId');
    await createProject('Api');
    const path = `/projects/${web.body.id}`;
    expect((await request('PATCH', path, { color: 'red' })).body).toMatchObject({
      name: 'web',
      color: 'red',
    });
    const { items } = (await request('GET', '/projects')).body;
    expect(items.map((project: { name: string }) => project.name)).toEqual(['Api', 'web']);
    expect((await request('DELETE', path)).status).toBe(204);
    expect((await request('GET', path)).status).toBe(404);
  });

  it('group tasks, which stay when the project is deleted', async () => {
    const { id: projectId } = await createProject();
    const inside = await createTask('Inside', { projectId });
    await createTask('Outside');
    expect(inside.projectId).toBe(projectId);
    expect(await titles(`projectId=${projectId}`)).toEqual(['Inside']);
    const summary = await request('GET', `/tasks/summary?projectId=${projectId}`);
    expect(summary.body.byStatus.pending).toBe(1);

    await request('DELETE', `/projects/${projectId}`);
    expect((await request('GET', `/tasks/${inside.id}`)).body.projectId).toBeNull();
    expect(await titles()).toEqual(['Outside', 'Inside']);
  });

  it('of someone else cannot hold a task', async () => {
    const { request: stranger } = await signUp(app);
    const foreign = (await stranger('POST', '/projects', { name: 'Private' })).body;
    const attempt = { title: 'x', projectId: foreign.id };
    expect((await request('POST', '/tasks', attempt)).status).toBe(400);
    const { id } = await createTask('Mine');
    const edit = await request('PATCH', `/tasks/${id}`, { version: 1, projectId: foreign.id });
    expect(edit.status).toBe(400);
    expect((await request('GET', `/tasks/${id}`)).body.version).toBe(1);
  });

  it('can be deleted while their tasks change', async () => {
    for (let i = 0; i < 20; i++) {
      const { id: projectId } = await createProject();
      const { id } = await createTask('busy', { projectId });
      const [change] = await Promise.all([
        request('PATCH', `/tasks/${id}/status`, { version: 1, status: 'completed' }),
        request('DELETE', `/projects/${projectId}`),
      ]);
      expect(change.status).toBe(200);
      expect((await request('GET', `/tasks/${id}`)).body.projectId).toBeNull();
    }
  });

  it.each([{ name: ' ' }, { name: 'x'.repeat(61) }, { name: 'a', color: 'pink' }, {}])(
    'reject %j',
    async (body) => {
      expect((await request('POST', '/projects', body)).status).toBe(400);
    },
  );

  it('are limited to 50', async () => {
    for (let i = 0; i < 49; i++) await createProject(`p${i}`);
    const attempts = await Promise.all(
      Array.from({ length: 8 }, () => request('POST', '/projects', { name: 'the last one' })),
    );
    expect(attempts.map(({ status }) => status).sort()).toEqual([201, ...Array(7).fill(409)]);
  });
});

describe('order', () => {
  const place = (
    task: { id: string; version: number },
    afterId: string | null,
    status = 'pending',
  ) => request('PATCH', `/tasks/${task.id}/place`, { version: task.version, status, afterId });

  it('puts a task first, last or between others, and pages follow it', async () => {
    const a = await createTask('a');
    const b = await createTask('b');
    await createTask('c');
    const d = await createTask('d');
    expect(await titles()).toEqual(['d', 'c', 'b', 'a']);
    const first = await place(a, null);
    expect(first.body).toMatchObject({ status: 'pending', version: 2 });
    expect(await titles()).toEqual(['a', 'd', 'c', 'b']);
    await place(d, b.id);
    expect(await titles()).toEqual(['a', 'c', 'b', 'd']);
    await place(b, a.id);
    expect(await titles()).toEqual(['a', 'b', 'c', 'd']);

    const page = (await request('GET', '/tasks?limit=3')).body;
    expect(await titles(`cursor=${page.nextCursor}`)).toEqual(['d']);
  });

  it('always finds room between the same two tasks', async () => {
    const top = await createTask('top');
    let [x, y] = [await createTask('x'), await createTask('y')];
    await place(top, null);
    for (let i = 0; i < 70; i++) {
      x = (await place(x, top.id)).body;
      expect(await titles()).toEqual(['top', 'x', 'y']);
      y = (await place(y, top.id)).body;
      expect(await titles()).toEqual(['top', 'y', 'x']);
    }
    const cursor = (await request('GET', '/tasks?limit=2')).body.nextCursor;
    expect(await titles(`cursor=${cursor}`)).toEqual(['x']);
  });

  it('keeps the place in the whole list when the new column is empty', async () => {
    await createTask('a');
    const b = await createTask('b');
    await createTask('c');
    await place(b, null, 'in_progress');
    expect(await titles()).toEqual(['c', 'b', 'a']);
  });

  it('gives simultaneous moves different positions', async () => {
    const tasks = [await createTask('a'), await createTask('b'), await createTask('c')];
    const last = await createTask('last');
    await place(last, null, 'completed');
    await Promise.all(tasks.map((task) => place(task, null, 'completed')));

    // Between two equal positions there would be no room.
    const [first, second, third] = await titles('status=completed');
    const middle = tasks.find(({ title }) => title === second);
    const moved = tasks.find(({ title }) => title === third);
    await place({ ...moved, version: 2 }, middle.id, 'completed');
    expect(await titles('status=completed')).toEqual([first, second, third, 'last']);
    await place(
      { ...last, version: 2 },
      tasks.find(({ title }) => title === first).id,
      'completed',
    );
    expect(await titles('status=completed')).toEqual([first, 'last', second, third]);
  });

  it('changes the column too, and refuses a neighbor that is not there', async () => {
    const [below, moved, above] = [
      await createTask('below'),
      await createTask('moved'),
      await createTask('above'),
    ];
    const missing = await place(moved, above.id, 'completed');
    expect(missing.status).toBe(409);
    for (const task of [below, above]) await place(task, null, 'completed');
    const done = await place(moved, above.id, 'completed');
    expect(done.body).toMatchObject({ status: 'completed', completedAt: expect.any(String) });
    expect(await titles('status=completed')).toEqual(['above', 'moved', 'below']);
    expect((await place(moved, null)).status).toBe(409);
    expect((await place(done.body, moved.id)).status).toBe(400);
  });
});

describe('checklist and activity', () => {
  it('stores the steps and tells what happened, newest first', async () => {
    const checklist = [
      { text: 'Draft', done: true },
      { text: 'Review', done: false },
    ];
    const task = await createTask('Plan', { checklist });
    expect(task.checklist).toEqual(checklist);
    const path = `/tasks/${task.id}`;
    await request('PATCH', path, { version: 1, checklist, title: 'Plan' });
    await request('PATCH', path, { version: 2, checklist: [], title: 'Plan' });
    await request('PATCH', `${path}/place`, { version: 3, status: 'pending', afterId: null });
    await request('PATCH', `${path}/status`, { version: 4, status: 'completed' });

    const { items } = (await request('GET', `${path}/activity`)).body;
    expect(items).toEqual([
      { type: 'status_changed', at: expect.any(String), from: 'pending', to: 'completed' },
      { type: 'edited', at: expect.any(String), fields: ['checklist'] },
      { type: 'created', at: expect.any(String) },
    ]);
    const { request: stranger } = await signUp(app);
    expect((await stranger('GET', `${path}/activity`)).status).toBe(404);
  });

  it.each([
    [[{ text: '', done: false }]],
    [[{ text: 'a' }]],
    [[{ text: 'a', done: 'yes' }]],
    [['a']],
    [Array.from({ length: 31 }, () => ({ text: 'a', done: false }))],
  ])('rejects the steps %j', async (checklist) => {
    expect((await request('POST', '/tasks', { title: 'x', checklist })).status).toBe(400);
  });
});
