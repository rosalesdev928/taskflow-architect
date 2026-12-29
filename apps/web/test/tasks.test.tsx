import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test } from 'vitest';
import { fakeApi, json, networkFailure, openApp, problem, rememberUser, task } from './helpers';

const page = (...items: ReturnType<typeof task>[]) => json({ items, nextCursor: null });
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

let api: ReturnType<typeof fakeApi>;
beforeEach(() => {
  rememberUser('ana');
  api = fakeApi();
});

test('loads more tasks with the cursor and moves the focus to the first new one', async () => {
  api.on('GET /tasks', ({ query }) =>
    query.get('cursor') === 'next'
      ? page(task({ id: 'b', title: 'Segunda' }))
      : json({ items: [task({ id: 'a', title: 'Primera' })], nextCursor: 'next' }),
  );
  await openApp();
  await screen.findByText('Primera');

  await click('Cargar más');

  const added = await screen.findByRole('heading', { name: 'Segunda' });
  await waitFor(() => expect(document.activeElement).toBe(added));
  screen.getByText('Primera');
  expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
});

test('a failure loading more keeps the loaded tasks and can be retried', async () => {
  let broken = true;
  api.on('GET /tasks', ({ query }) => {
    if (!query.has('cursor')) return json({ items: [task()], nextCursor: 'next' });
    return broken
      ? problem(429, {}, { 'retry-after': '5' })
      : page(task({ id: 'b', title: 'Segunda' }));
  });
  await openApp();
  await screen.findByText('Preparar informe');
  await click('Cargar más');
  await screen.findByText(/No pudimos cargar más tareas.*Espera 5 segundos/);
  screen.getByText('Preparar informe');

  broken = false;
  await click('Reintentar');

  await screen.findByText('Segunda');
});

test('filters by status', async () => {
  api.on('GET /tasks', ({ query }) =>
    query.get('status') === 'completed' ? page() : page(task()),
  );
  await openApp();
  await screen.findByText('Preparar informe');

  await click('Completadas');

  await screen.findByText('No tienes tareas en este estado.');
  expect(screen.queryByText('Preparar informe')).toBeNull();
});

test('a failed list can be retried', async () => {
  api.on('GET /tasks', () => problem(400));
  await openApp();
  await screen.findByText(/No pudimos cargar tus tareas/);

  api.on('GET /tasks', () => page(task()));
  await click('Reintentar');

  await screen.findByText('Preparar informe');
});

test('retrying a submission reuses its idempotency key; other content gets a new one', async () => {
  api.on('POST /tasks', networkFailure);
  await openApp();
  const title = await screen.findByLabelText('Título');
  await userEvent.type(title, 'Comprar pan');
  await click('Crear tarea');
  await screen.findByRole('alert');
  await click('Crear tarea');
  await waitFor(() => expect(api.to('POST /tasks')).toHaveLength(2));
  await screen.findByRole('alert');

  api.on('POST /tasks', ({ body }) => json(task(body), 201));
  await userEvent.type(title, ' integral');
  await click('Crear tarea');
  await screen.findByText('Creaste «Comprar pan integral».');
  await userEvent.type(title, 'Comprar pan integral');
  await click('Crear tarea');
  await waitFor(() => expect(api.to('POST /tasks')).toHaveLength(4));

  const keys = api.to('POST /tasks').map(({ headers }) => headers.get('idempotency-key'));
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  // Changed content, and then a second task that happens to have the same content.
  expect(new Set(keys).size).toBe(3);
});

test('after a 422 the same content is sent with a new key', async () => {
  api.on('POST /tasks', () => problem(422));
  await openApp();
  await userEvent.type(await screen.findByLabelText('Título'), 'Comprar pan');
  await click('Crear tarea');
  await screen.findByText(/No pudimos confirmar este envío/);
  await click('Crear tarea');

  await waitFor(() => expect(api.to('POST /tasks')).toHaveLength(2));
  const [first, second] = api.to('POST /tasks');
  expect(second?.headers.get('idempotency-key')).not.toBe(first?.headers.get('idempotency-key'));
});

test('does not send a blank title', async () => {
  await openApp();
  await userEvent.type(await screen.findByLabelText('Título'), '   ');
  await click('Crear tarea');

  screen.getByText('Escribe un título de hasta 200 caracteres.');
  expect(api.to('POST /tasks')).toHaveLength(0);
});

test.each([
  ['pending', ['Empezar', 'Completar']],
  ['in_progress', ['Completar', 'Volver a pendiente']],
  ['completed', ['Reabrir']],
] as const)('a %s task offers only the allowed changes', async (status, expected) => {
  api.on('GET /tasks', () => page(task({ status })));
  await openApp();

  const actions = await screen.findByRole('group', { name: 'Acciones para Preparar informe' });

  const names = within(actions)
    .getAllByRole('button')
    .map((button) => button.textContent);
  expect(names).toEqual([...expected, 'Editar', 'Eliminar']);
});

test('changing the status sends the version and keeps the focus on the task', async () => {
  let current = task({ version: 4 });
  api.on('GET /tasks', () => page(current));
  api.on('PATCH /tasks/task-1/status', ({ body }) => {
    current = { ...current, status: body.status, version: 5 };
    return json(current);
  });
  await openApp();
  await screen.findByText('Preparar informe');

  await click('Empezar');

  await screen.findByRole('button', { name: 'Volver a pendiente' });
  expect(api.to('PATCH /tasks/task-1/status')[0]?.body).toEqual({
    version: 4,
    status: 'in_progress',
  });
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Preparar informe' }));
});

test('a stale status change reloads the task and explains it', async () => {
  let current = task({ version: 1 });
  api.on('GET /tasks', () => page(current));
  await openApp();
  await screen.findByText('Preparar informe');
  current = task({ version: 2, status: 'completed' });
  api.on('PATCH /tasks/task-1/status', () => problem(409));
  api.on('GET /tasks/task-1', () => json(current));

  await click('Empezar');

  await screen.findByText(/Esta tarea cambió desde otro lugar/);
  screen.getByRole('button', { name: 'Reabrir' });
});

test('a stale edit keeps the draft, shows the current version and can then be saved', async () => {
  let current = task();
  api.on('GET /tasks', () => page(current));
  api.on('GET /tasks/task-1', () => json(current));
  api.on('PATCH /tasks/task-1', ({ body: { version, ...content } }) => {
    if (version !== current.version) return problem(409);
    current = { ...current, ...content, version: version + 1 };
    return json(current);
  });
  await openApp();
  await screen.findByText('Preparar informe');
  await click('Editar');
  const title = screen.getByDisplayValue('Preparar informe');
  await userEvent.clear(title);
  await userEvent.type(title, 'Mi versión');
  current = task({ version: 2, title: 'Otra versión' });
  // The list learns about version 2 while the user is still editing version 1.
  window.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() => expect(api.to('GET /tasks')).toHaveLength(2));

  await click('Guardar cambios');
  const alert = await screen.findByRole('alert');
  within(alert).getByText('Otra versión');
  screen.getByDisplayValue('Mi versión');
  await click('Guardar cambios');

  await screen.findByRole('heading', { name: 'Mi versión' });
  expect(api.to('PATCH /tasks/task-1').map(({ body }) => body.version)).toEqual([1, 2]);
});

test('deletes only after a confirmation and does not lose the focus', async () => {
  let items = [task()];
  api.on('GET /tasks', () => page(...items));
  api.on('DELETE /tasks/task-1', () => {
    items = [];
    return new Response(null, { status: 204 });
  });
  await openApp();
  await screen.findByText('Preparar informe');

  await click('Eliminar');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }));
  expect(api.to('DELETE /tasks/task-1')).toHaveLength(0);
  await click('Sí, eliminar');

  await screen.findByText('Eliminaste «Preparar informe».');
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Tus tareas' })),
  );
});

test('explains that a task was already deleted elsewhere', async () => {
  let items = [task()];
  api.on('GET /tasks', () => page(...items));
  api.on('PATCH /tasks/task-1/status', () => problem(404));
  await openApp();
  await screen.findByText('Preparar informe');
  items = [];

  await click('Completar');

  await screen.findByText('«Preparar informe» ya no existe.');
  await screen.findByText('Aún no tienes tareas. Crea la primera.');
});

describe('board', () => {
  let current = task();
  beforeEach(() => {
    localStorage.removeItem('taskflow.view');
    current = task();
    api.on('GET /tasks', ({ query }) =>
      query.get('status') === current.status ? page(current) : page(),
    );
    api.on('PATCH /tasks/task-1/status', ({ body }) => {
      current = { ...current, status: body.status, version: current.version + 1 };
      return json(current);
    });
  });
  const column = (name: string) => within(screen.getByRole('region', { name }));

  test('moves a task to its new column and keeps the focus on it', async () => {
    await openApp();
    await column('Pendientes').findByText('Preparar informe');

    await click('Empezar');

    const moved = await column('En progreso').findByRole('heading', { name: 'Preparar informe' });
    expect(column('Pendientes').queryByText('Preparar informe')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(moved));
  });

  test('keeps the draft when the task was moved to another column', async () => {
    await openApp();
    await column('Pendientes').findByText('Preparar informe');
    await click('Editar');
    const title = screen.getByDisplayValue('Preparar informe');
    await userEvent.type(title, ' anual');
    current = { ...current, status: 'in_progress', version: 2 };
    api.on('GET /tasks/task-1', () => json(current));
    api.on('PATCH /tasks/task-1', () => problem(409));

    await click('Guardar cambios');

    await column('En progreso').findByText('Preparar informe');
    await screen.findByText(/Esta tarea cambió desde otro lugar/);
    screen.getByDisplayValue('Preparar informe anual');
  });

  test('remembers the chosen view', async () => {
    await openApp();
    await column('Pendientes').findByText('Preparar informe');

    await click('Lista');

    expect(screen.queryByRole('region', { name: 'Pendientes' })).toBeNull();
    screen.getByRole('group', { name: 'Filtrar por estado' });
    expect(localStorage.getItem('taskflow.view')).toBe('list');
  });
});
