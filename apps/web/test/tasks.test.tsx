import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test } from 'vitest';
import type { Task } from '../src/api';
import { describeDueDate } from '../src/format';
import {
  fakeApi,
  json,
  networkFailure,
  openApp,
  problem,
  rememberUser,
  summary,
  task,
} from './helpers';

const page = (...items: ReturnType<typeof task>[]) => json({ items, nextCursor: null });
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const quickAdd = () => screen.findByLabelText('Agregar una tarea pendiente');
const dialog = () => within(screen.getByRole('dialog'));
/** An answer that arrives when the test says so. */
function later() {
  let send = (_: Response) => {};
  const response = new Promise<Response>((resolve) => {
    send = resolve;
  });
  return { response, send: (answer: Response) => act(async () => send(answer)) };
}

let api: ReturnType<typeof fakeApi>;
beforeEach(() => {
  rememberUser('ana');
  api = fakeApi();
});

describe('list', () => {
  test('loads more tasks with the cursor and moves the focus to the first new one', async () => {
    api.on('GET /tasks', ({ query }) =>
      query.get('cursor') === 'next'
        ? page(task({ id: 'b', title: 'Segunda' }))
        : json({ items: [task({ id: 'a', title: 'Primera' })], nextCursor: 'next' }),
    );
    await openApp('#lista');
    await screen.findByText('Primera');

    await click('Cargar más');

    const added = await screen.findByRole('button', { name: 'Segunda' });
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
    await openApp('#lista');
    await screen.findByText('Preparar informe');
    await click('Cargar más');
    await screen.findByText(/No pudimos cargar más tareas.*Espera 5 segundos/);
    screen.getByText('Preparar informe');

    broken = false;
    await click('Reintentar');

    await screen.findByText('Segunda');
  });

  test('after a failure loading more, a new task does not take the focus', async () => {
    let items = [task()];
    api.on('GET /tasks', ({ query }) => {
      if (query.has('cursor')) return problem(429);
      return query.get('status') === 'pending' ? json({ items, nextCursor: 'next' }) : page();
    });
    api.on('POST /tasks', ({ body }) => {
      items = [task({ id: 'task-2', ...body }), ...items];
      return json(items[0], 201);
    });
    await openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));
    await screen.findByText(/No pudimos cargar más tareas/);

    await userEvent.type(await quickAdd(), 'Otra{Enter}');

    await screen.findByRole('button', { name: 'Otra' });
    expect(document.activeElement).toBe(await quickAdd());
  });

  test('filters by status', async () => {
    api.on('GET /tasks', ({ query }) =>
      query.get('status') === 'completed' ? page() : page(task()),
    );
    await openApp('#lista');
    await screen.findByText('Preparar informe');

    await click('Completadas');

    await screen.findByText('No tienes tareas en este estado.');
    expect(screen.queryByText('Preparar informe')).toBeNull();
  });

  test('a failed list can be retried', async () => {
    api.on('GET /tasks', () => problem(400));
    await openApp('#lista');
    await screen.findByText(/No pudimos cargar tus tareas/);

    api.on('GET /tasks', () => page(task()));
    await click('Reintentar');

    await screen.findByText('Preparar informe');
  });

  test('searches once the user stops typing, and filters by priority', async () => {
    api.on('GET /tasks', ({ query }) => (query.has('search') ? page() : page(task())));
    await openApp('#lista');
    await screen.findByText('Preparar informe');

    await userEvent.type(screen.getByLabelText('Buscar tareas'), 'web');
    await screen.findByText('Ninguna tarea coincide con tu búsqueda.');
    await userEvent.selectOptions(screen.getByLabelText('Filtrar por prioridad'), 'high');

    await waitFor(() => expect(api.to('GET /tasks')).toHaveLength(3));
    const last = api.to('GET /tasks')[2]?.query;
    expect([last?.get('search'), last?.get('priority')]).toEqual(['web', 'high']);
  });
});

describe('creating', () => {
  test('retrying a submission reuses its idempotency key; other content gets a new one', async () => {
    api.on('POST /tasks', networkFailure);
    await openApp();
    const title = await quickAdd();
    await userEvent.type(title, 'Comprar pan{Enter}');
    await screen.findByRole('alert');
    await userEvent.type(title, '{Enter}');
    await waitFor(() => expect(api.to('POST /tasks')).toHaveLength(2));
    await screen.findByRole('alert');

    api.on('POST /tasks', ({ body }) => json(task(body), 201));
    await userEvent.type(title, ' integral{Enter}');
    await screen.findByText('Creaste «Comprar pan integral».');
    await userEvent.type(title, 'Comprar pan integral{Enter}');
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
    const title = await quickAdd();
    await userEvent.type(title, 'Comprar pan{Enter}');
    await screen.findByText(/No pudimos confirmar este envío/);
    await userEvent.type(title, '{Enter}');

    await waitFor(() => expect(api.to('POST /tasks')).toHaveLength(2));
    const [first, second] = api.to('POST /tasks');
    expect(second?.headers.get('idempotency-key')).not.toBe(first?.headers.get('idempotency-key'));
  });

  test('the dialog sends every field and requires a title', async () => {
    api.on('POST /tasks', ({ body }) => json(task(body), 201));
    await openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Nueva tarea' }));
    await userEvent.click(dialog().getByRole('button', { name: 'Crear tarea' }));
    dialog().getByText('Escribe un título de hasta 200 caracteres.');
    expect(api.to('POST /tasks')).toHaveLength(0);

    await userEvent.type(dialog().getByLabelText('Título'), 'Publicar la web');
    await userEvent.selectOptions(dialog().getByLabelText('Prioridad'), 'high');
    await userEvent.type(dialog().getByLabelText('Fecha límite'), '2027-01-15');
    // The second one is not confirmed with Enter, and must not be lost.
    await userEvent.type(dialog().getByLabelText('Etiquetas'), 'web{Enter}WEB{Enter}diseño');
    await userEvent.type(dialog().getByLabelText('Pasos'), 'Diseñar{Enter}Revisar');
    await userEvent.click(dialog().getByRole('checkbox', { name: 'Diseñar' }));
    await userEvent.click(dialog().getByRole('button', { name: 'Crear tarea' }));

    await screen.findByText('Creaste «Publicar la web».');
    expect(api.to('POST /tasks')[0]?.body).toEqual({
      title: 'Publicar la web',
      description: '',
      priority: 'high',
      dueDate: '2027-01-15',
      labels: ['web', 'diseño'],
      checklist: [
        { text: 'Diseñar', done: true },
        { text: 'Revisar', done: false },
      ],
      projectId: null,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('board', () => {
  let current = task();
  beforeEach(() => {
    current = task();
    api.on('GET /tasks', ({ query }) =>
      query.get('status') === current.status ? page(current) : page(),
    );
    api.on('GET /tasks/task-1', () => json(current));
    api.on('PATCH /tasks/task-1/place', ({ body }) => {
      if (body.version !== current.version) return problem(409);
      current = { ...current, status: body.status, version: current.version + 1 };
      return json(current);
    });
    api.on('PATCH /tasks/task-1', ({ body: { version, ...content } }) => {
      if (version !== current.version) return problem(409);
      current = { ...current, ...content, version: version + 1 };
      return json(current);
    });
  });
  const column = (name: string) => within(screen.getByRole('region', { name }));
  const open = async () => {
    await openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Preparar informe' }));
  };

  test('moves a task to its new column and keeps the focus on it', async () => {
    await openApp();
    await column('Pendientes').findByText('Preparar informe');

    await click('Empezar «Preparar informe»');

    const moved = await column('En progreso').findByRole('button', { name: 'Preparar informe' });
    expect(column('Pendientes').queryByText('Preparar informe')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(moved));
    await screen.findByText('«Preparar informe» pasó a en progreso.');
    expect(api.to('PATCH /tasks/task-1/place')[0]?.body).toEqual({
      version: 1,
      status: 'in_progress',
      afterId: null,
    });
  });

  test('puts the task back if it could not be moved', async () => {
    api.on('PATCH /tasks/task-1/place', networkFailure);
    await openApp();
    await column('Pendientes').findByText('Preparar informe');

    await click('Completar «Preparar informe»');

    await screen.findByText(/No pudimos mover «Preparar informe»/);
    await column('Pendientes').findByText('Preparar informe');
    expect(column('Completadas').queryByText('Preparar informe')).toBeNull();
  });

  test('a stale move shows where the task is now and explains it', async () => {
    await openApp();
    await column('Pendientes').findByText('Preparar informe');
    current = task({ version: 2, status: 'completed' });

    await click('Empezar «Preparar informe»');

    await screen.findByText(/El tablero cambió desde otro lugar/);
    await column('Completadas').findByText('Preparar informe');
  });

  test('explains that a task was already deleted elsewhere', async () => {
    await openApp();
    await column('Pendientes').findByText('Preparar informe');
    api.on('PATCH /tasks/task-1/place', () => problem(404));
    api.on('GET /tasks', () => page());

    await click('Completar «Preparar informe»');

    await screen.findByText('«Preparar informe» ya no existe.');
    await waitFor(() => expect(screen.queryByText('Preparar informe')).toBeNull());
  });

  test('saves the content and the status, each with the right version', async () => {
    await open();
    await userEvent.type(dialog().getByLabelText('Título'), ' anual');
    await userEvent.selectOptions(dialog().getByLabelText('Estado'), 'completed');
    await click('Guardar cambios');

    await column('Completadas').findByText('Preparar informe anual');
    expect(api.to('PATCH /tasks/task-1')[0]?.body.version).toBe(1);
    expect(api.to('PATCH /tasks/task-1/place')[0]?.body.version).toBe(2);
    await waitFor(() => expect(document.activeElement?.id).toBe('task-task-1'));
  });

  test('a stale edit keeps the draft, shows the current version and can then be saved', async () => {
    await open();
    const title = dialog().getByLabelText('Título');
    await userEvent.clear(title);
    await userEvent.type(title, 'Mi versión');
    // Another tab renames the task and moves it to another column.
    current = task({ version: 3, title: 'Otra versión', status: 'in_progress' });

    await click('Guardar cambios');
    const alert = await dialog().findByRole('alert');
    within(alert).getByText('Otra versión');
    await column('En progreso').findByText('Otra versión');
    dialog().getByDisplayValue('Mi versión');
    await click('Guardar cambios');

    // The status set in the other tab stays.
    await column('En progreso').findByText('Mi versión');
    expect(api.to('PATCH /tasks/task-1').map(({ body }) => body.version)).toEqual([1, 3]);
    expect(api.to('PATCH /tasks/task-1/place')).toHaveLength(0);
  });

  test('saving again after a conflict sends only what the user changed', async () => {
    await open();
    await userEvent.type(dialog().getByLabelText('Título'), ' anual');
    await userEvent.selectOptions(dialog().getByLabelText('Prioridad'), 'low');
    current = task({ version: 2, dueDate: '2027-03-03', priority: 'high' });

    await click('Guardar cambios');
    const alert = await dialog().findByRole('alert');
    within(alert).getByText('También cambió la prioridad: quedará lo que elegiste tú.');
    await click('Guardar cambios');

    await column('Pendientes').findByText('Preparar informe anual');
    expect(api.to('PATCH /tasks/task-1')[1]?.body).toEqual({
      version: 2,
      title: 'Preparar informe anual',
      priority: 'low',
    });
    expect(current.dueDate).toBe('2027-03-03');
  });

  test('an incomplete due date is not saved as no date', async () => {
    current = task({ dueDate: '2027-03-03' });
    await open();
    const dueDate = dialog().getByLabelText<HTMLInputElement>('Fecha límite');
    // What browsers report while the date is not complete. jsdom has no such state.
    fireEvent.change(dueDate, { target: { value: '' } });
    Object.defineProperty(dueDate, 'validity', { value: { badInput: true } });

    await click('Guardar cambios');

    dialog().getByText('Elige una fecha que exista.');
    expect(document.activeElement).toBe(dueDate);
    expect(api.to('PATCH /tasks/task-1')).toHaveLength(0);
  });

  test('a save that ends after closing leaves the next dialog alone', async () => {
    const answer = later();
    api.on('PATCH /tasks/task-1', () => answer.response);
    await open();
    await userEvent.type(dialog().getByLabelText('Título'), ' anual');
    await click('Guardar cambios');
    await click('Cerrar');
    await click('Nueva tarea');
    await userEvent.type(dialog().getByLabelText('Título'), 'Borrador');

    await answer.send(json(task({ title: 'Preparar informe anual', version: 2 })));

    await screen.findByText('Guardamos los cambios.');
    dialog().getByDisplayValue('Borrador');
  });

  test('a save that fails after closing is explained', async () => {
    const answer = later();
    api.on('PATCH /tasks/task-1', () => answer.response);
    await open();
    await userEvent.type(dialog().getByLabelText('Título'), ' anual');
    await click('Guardar cambios');
    await click('Cerrar');

    await answer.send(problem(500));

    await screen.findByText(/No pudimos guardar «Preparar informe anual»/);
  });

  test('two quick moves do not undo each other on screen', async () => {
    const saved = [task({ id: 'a', title: 'A' }), task({ id: 'b', title: 'B' })];
    const answers = [later(), later()];
    api.on('GET /tasks', ({ query }) =>
      page(...saved.filter(({ status }) => status === query.get('status'))),
    );
    for (const [i, answer] of answers.entries()) {
      api.on(`PATCH /tasks/${saved[i]?.id}/place`, () => answer.response);
    }
    const finish = (i: number) => {
      saved[i] = { ...(saved[i] as Task), status: 'completed', version: 2 };
      return answers[i]?.send(json(saved[i]));
    };
    await openApp();
    await userEvent.click(await screen.findByRole('button', { name: 'Completar «A»' }));
    await click('Completar «B»');
    const before = api.to('GET /tasks').length;

    await finish(0);
    await column('Completadas').findByText('B');
    expect(api.to('GET /tasks')).toHaveLength(before);
    await finish(1);

    await waitFor(() => expect(api.to('GET /tasks').length).toBeGreaterThan(before));
    column('Completadas').getByText('A');
    column('Completadas').getByText('B');
  });

  test('the keyboard changes the order and keeps the focus on the task', async () => {
    let tasks = [
      task({ id: 'a', title: 'A' }),
      task({ id: 'b', title: 'B' }),
      task({ id: 'c', title: 'C' }),
    ];
    api.on('GET /tasks', ({ query }) =>
      query.get('status') === 'pending' ? page(...tasks) : page(),
    );
    api.on('PATCH /tasks/a/place', () => {
      const [a, b, c] = tasks as [Task, Task, Task];
      tasks = [b, { ...a, version: 2 }, c];
      return json(tasks[1]);
    });
    await openApp();
    (await column('Pendientes').findByRole('button', { name: 'A' })).focus();

    await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(api.to('PATCH /tasks/a/place')).toHaveLength(0);
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');

    await screen.findByText('«A» cambió de lugar.');
    expect(api.to('PATCH /tasks/a/place')[0]?.body).toEqual({
      version: 1,
      status: 'pending',
      afterId: 'b',
    });
    const names = column('Pendientes').getAllByRole('heading', { level: 4 });
    expect(names.map((name) => name.textContent)).toEqual(['B', 'A', 'C']);
    expect(document.activeElement?.id).toBe('task-a');
  });

  test('the history is asked for when it is opened', async () => {
    api.on('GET /tasks/task-1/activity', () =>
      json({
        items: [
          { type: 'status_changed', at: task().createdAt, from: 'pending', to: 'completed' },
          { type: 'edited', at: task().createdAt, fields: ['title', 'checklist'] },
          { type: 'created', at: task().createdAt },
        ],
      }),
    );
    await open();
    expect(api.to('GET /tasks/task-1/activity')).toHaveLength(0);

    await userEvent.click(dialog().getByText('Historial'));

    await dialog().findByText('La pasaste de pendiente a completada');
    dialog().getByText('Cambiaste el título y los pasos');
    dialog().getByText('Creaste la tarea');
  });

  test('deletes only after a confirmation and does not lose the focus', async () => {
    api.on('DELETE /tasks/task-1', () => {
      api.on('GET /tasks', () => page());
      return new Response(null, { status: 204 });
    });
    await open();

    await click('Eliminar');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }));
    expect(api.to('DELETE /tasks/task-1')).toHaveLength(0);
    await click('Sí, eliminar');

    await screen.findByText('Eliminaste «Preparar informe».');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Tus tareas' })),
    );
  });

  test('deleting a task that was already gone takes it off the board', async () => {
    api.on('DELETE /tasks/task-1', () => {
      api.on('GET /tasks', () => page());
      return problem(404);
    });
    await open();
    await click('Eliminar');
    await click('Sí, eliminar');

    await dialog().findByText('Esta tarea ya no existe.');
    await click('Cerrar');
    await waitFor(() => expect(screen.queryByText('Preparar informe')).toBeNull());
  });
});

describe('projects', () => {
  const web = { id: '3f2b8c1e-5d4a-4b6f-9e7a-1c2d3e4f5a6b', name: 'Web', color: 'teal' };
  beforeEach(() => api.on('GET /projects', () => json({ items: [web] })));

  test('the chosen one filters the tasks and receives the new ones', async () => {
    api.on('POST /tasks', ({ body }) => json(task(body), 201));
    await openApp();
    await userEvent.click(await screen.findByRole('link', { name: 'Web' }));
    await screen.findByRole('heading', { name: 'Web' });
    expect(api.to('GET /tasks').at(-1)?.query.get('projectId')).toBe(web.id);
    expect(api.to('GET /tasks/summary').at(-1)?.query.get('projectId')).toBe(web.id);

    await userEvent.type(await quickAdd(), 'Publicar{Enter}');
    await screen.findByText('Creaste «Publicar».');
    expect(api.to('POST /tasks')[0]?.body).toEqual({ title: 'Publicar', projectId: web.id });
    screen.getByRole('link', { name: 'Todos' }).click();
    await screen.findByRole('heading', { name: 'Tus tareas' });
  });

  test('changing it never shows the tasks of the previous one', async () => {
    const other = { id: '7a1b8c1e-5d4a-4b6f-9e7a-1c2d3e4f5a6b', name: 'Api', color: 'red' };
    api.on('GET /projects', () => json({ items: [web, other] }));
    api.on('GET /tasks', ({ query }) =>
      query.get('projectId') === other.id
        ? later().response
        : page(...(query.get('status') === 'pending' ? [task({ projectId: web.id })] : [])),
    );
    await openApp(`#tablero/${web.id}`);
    await screen.findByText('Preparar informe');

    await userEvent.click(screen.getByRole('link', { name: 'Api' }));
    await screen.findByRole('heading', { name: 'Api' });

    expect(screen.queryByText('Preparar informe')).toBeNull();
    expect(screen.queryByText(/Nada pendiente/)).toBeNull();
    expect(screen.getAllByText('Cargando tareas…')).toHaveLength(3);
  });

  test('a failure loading them is shown and can be retried', async () => {
    api.on('GET /projects', () => problem(429));
    await openApp();
    await screen.findByText(/No pudimos cargar tus proyectos/);

    api.on('GET /projects', () => json({ items: [web] }));
    await click('Reintentar');

    await screen.findByRole('link', { name: 'Web' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('editing a task keeps a project that this window did not know yet', async () => {
    api.on('GET /projects', () => json({ items: [{ ...web, id: 'another', name: 'Api' }] }));
    api.on('GET /tasks', ({ query }) =>
      page(...(query.get('status') === 'pending' ? [task({ projectId: web.id })] : [])),
    );
    api.on('PATCH /tasks/task-1', ({ body }) => json(task({ ...body, version: 2 })));
    await openApp();
    await screen.findByRole('link', { name: 'Api' });
    api.on('GET /projects', () => json({ items: [web] }));
    await userEvent.click(await screen.findByRole('button', { name: 'Preparar informe' }));

    await dialog().findByRole('option', { name: 'Web' });
    expect(dialog().getByLabelText<HTMLSelectElement>('Proyecto').value).toBe(web.id);
    await userEvent.type(dialog().getByLabelText('Título'), ' anual');
    await click('Guardar cambios');

    await screen.findByText('Guardamos los cambios.');
    expect(api.to('PATCH /tasks/task-1')[0]?.body).toEqual({
      version: 1,
      title: 'Preparar informe anual',
    });
  });

  test('one that no longer exists shows every task', async () => {
    await openApp('#tablero/00000000-0000-4000-8000-000000000000');
    await screen.findByRole('link', { name: 'Web' });
    await screen.findByRole('heading', { name: 'Tus tareas' });
    await waitFor(() => expect(api.to('GET /tasks').at(-1)?.query.has('projectId')).toBe(false));
  });

  test('are created with a color, edited, and deleted after a confirmation', async () => {
    const api2 = { id: '7a1b8c1e-5d4a-4b6f-9e7a-1c2d3e4f5a6b', name: 'Api', color: 'red' };
    api.on('POST /projects', () => {
      api.on('GET /projects', () => json({ items: [api2, web] }));
      return json(api2, 201);
    });
    await openApp();
    await click('Nuevo proyecto');
    await userEvent.click(dialog().getByRole('button', { name: 'Crear proyecto' }));
    dialog().getByText('Escribe un nombre de hasta 60 caracteres.');
    await userEvent.type(dialog().getByLabelText('Nombre'), 'Api');
    await userEvent.click(dialog().getByLabelText('Rojo'));
    await userEvent.click(dialog().getByRole('button', { name: 'Crear proyecto' }));
    await screen.findByRole('heading', { name: 'Api' });
    expect(api.to('POST /projects')[0]?.body).toEqual({ name: 'Api', color: 'red' });

    api.on(`DELETE /projects/${api2.id}`, () => {
      api.on('GET /projects', () => json({ items: [web] }));
      return new Response(null, { status: 204 });
    });
    await click('Editar proyecto');
    dialog().getByDisplayValue('Api');
    await click('Eliminar');
    await click('Sí, eliminar');
    await screen.findByText('Eliminaste el proyecto «Api».');
    await screen.findByRole('heading', { name: 'Tus tareas' });
    expect(screen.queryByRole('link', { name: 'Api' })).toBeNull();
  });
});

test('the overview shows the totals and the days with completed tasks', async () => {
  api.on('GET /tasks/summary', () =>
    json(
      summary({
        byStatus: { pending: 4, in_progress: 2, completed: 9 },
        overdue: 3,
        completedByDay: [
          { date: '2026-12-28', count: 1 },
          { date: '2026-12-29', count: 8 },
        ],
      }),
    ),
  );
  await openApp('#resumen');

  const totals = await screen.findAllByRole('definition');
  expect(totals.map((total) => total.textContent)).toEqual(['4', '2', '9', '3']);
  const rows = within(screen.getByRole('table')).getAllByRole('row');
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringMatching(/28.*1$/),
    expect.stringMatching(/29.*8$/),
  ]);
});

test('the chosen theme is applied and remembered', async () => {
  await openApp();
  await userEvent.click(await screen.findByRole('button', { name: 'Oscuro' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(localStorage.getItem('taskflow.theme')).toBe('dark');

  await click('Como el sistema');
  expect(document.documentElement.dataset.theme).toBeUndefined();
  expect(localStorage.getItem('taskflow.theme')).toBeNull();
});

test('the language changes at once, keeps the draft and is remembered', async () => {
  api.on('GET /tasks', ({ query }) =>
    query.get('status') === 'pending' ? page(task({ dueDate: '2020-01-15' })) : page(),
  );
  await openApp();
  await screen.findByText(/^Venció el 15/);
  await userEvent.type(await quickAdd(), 'Borrador');

  await click('English');

  await screen.findByRole('heading', { name: 'Your tasks' });
  screen.getByText(/^Was due Jan 15/);
  screen.getByRole('region', { name: 'In progress' });
  expect(screen.getByLabelText<HTMLInputElement>('Add a pending task').value).toBe('Borrador');
  expect(document.documentElement.lang).toBe('en');

  cleanup();
  await openApp();
  await screen.findByRole('heading', { name: 'Your tasks' });
  await click('Español');
  await screen.findByRole('heading', { name: 'Tus tareas' });
});

test.each([
  ['2026-12-28', false, 'late', /^Venció el 28/],
  ['2026-12-28', true, 'later', /^28/],
  ['2026-12-29', false, 'soon', /^Vence hoy$/],
  ['2026-12-30', false, 'soon', /^Vence mañana$/],
  ['2027-01-05', false, 'later', /2027/],
])('a due date of %s (completed: %s) is %s', (date, isDone, state, text) => {
  const due = describeDueDate(date, isDone, new Date(2026, 11, 29, 23, 59));
  expect(due.state).toBe(state);
  expect(due.text).toMatch(text);
});
