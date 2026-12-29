import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import {
  fakeApi,
  json,
  networkFailure,
  openApp,
  problem,
  rememberUser,
  session,
  task,
} from './helpers';

async function fillIn(email: string, password: string, button: string) {
  await userEvent.type(screen.getByLabelText('Correo'), email);
  await userEvent.type(screen.getByLabelText('Contraseña'), password);
  await userEvent.click(screen.getByRole('button', { name: button }));
}

test('registers and logs in', async () => {
  const api = fakeApi();
  api.on('POST /auth/register', () => json({ id: 'ana', email: 'ana@example.com' }, 201));
  api.on('POST /auth/login', () => json(session('ana')));
  await openApp();

  await userEvent.click(screen.getByRole('button', { name: 'Crea una' }));
  await fillIn('ana@example.com', 'correct horse', 'Crear cuenta');

  await screen.findByRole('heading', { name: 'Tus tareas' });
  expect(api.to('POST /auth/login')[0]?.body).toEqual({
    email: 'ana@example.com',
    password: 'correct horse',
  });
});

test('if only the login fails after registering, the retry does not register again', async () => {
  const api = fakeApi();
  api.on('POST /auth/register', () => json({ id: 'ana', email: 'ana@example.com' }, 201));
  api.on('POST /auth/login', networkFailure);
  await openApp();
  await userEvent.click(screen.getByRole('button', { name: 'Crea una' }));
  await fillIn('ana@example.com', 'correct horse', 'Crear cuenta');
  await screen.findByText('Tu cuenta está lista.');

  api.on('POST /auth/login', () => json(session('ana')));
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

  await screen.findByRole('button', { name: 'Cerrar sesión' });
  expect(api.to('POST /auth/register')).toHaveLength(1);
});

test('validates before sending', async () => {
  const api = fakeApi();
  await openApp();
  await userEvent.click(screen.getByRole('button', { name: 'Crea una' }));

  await fillIn('ana', 'short', 'Crear cuenta');

  const email = screen.getByLabelText('Correo');
  expect(email.getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(email);
  expect(api.to('POST /auth/register')).toHaveLength(0);
});

test('marks the fields that the API rejects', async () => {
  const api = fakeApi();
  api.on('POST /auth/login', () => problem(400, { errors: ['email must be an email'] }));
  await openApp();

  await fillIn('ana@localhost', 'correct horse', 'Entrar');

  await screen.findByText(/Escribe un correo válido/);
  expect(screen.getByLabelText('Contraseña').getAttribute('aria-invalid')).toBe('false');
});

test.each([
  ['wrong credentials', () => problem(401), /El correo o la contraseña no coinciden/],
  ['rate limit', () => problem(429, {}, { 'retry-after': '90' }), /Espera 1 minuto y 30 segundos/],
  ['no connection', networkFailure, /No pudimos conectarnos con el servidor/],
  ['proxy without an API', () => new Response('', { status: 502 }), /No pudimos conectarnos/],
  ['internal error', () => problem(500, { requestId: 'abc-1' }), /Código de referencia: abc-1/],
])('explains a failed login: %s', async (_case, answer, message) => {
  fakeApi().on('POST /auth/login', answer);
  await openApp();

  await fillIn('ana@example.com', 'correct horse', 'Entrar');

  expect((await screen.findByRole('alert')).textContent).toMatch(message);
});

test('an expired session returns to the login with an explanation', async () => {
  rememberUser('ana');
  fakeApi().on('POST /auth/refresh', () => problem(401));

  await openApp();

  await screen.findByText(/Tu sesión terminó/);
  screen.getByRole('button', { name: 'Entrar' });
});

test('with the API down on page load, offers to retry and then restores the session', async () => {
  rememberUser('ana');
  const api = fakeApi();
  api.on('POST /auth/refresh', networkFailure);
  await openApp();
  await screen.findByText(/No pudimos conectarnos.*Tu sesión sigue abierta/);

  api.on('POST /auth/refresh', () => json(session('ana')));
  await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  await screen.findByRole('button', { name: 'Cerrar sesión' });
});

test('the next user never sees the tasks of the previous one', async () => {
  rememberUser('ana');
  const api = fakeApi();
  api.on('GET /tasks', () => json({ items: [task({ title: 'Secreto' })], nextCursor: null }));
  api.on('POST /auth/logout', () => new Response(null, { status: 204 }));
  api.on('POST /auth/login', () => json(session('luis')));
  await openApp('#lista');
  await screen.findByText('Secreto');

  await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
  await screen.findByRole('button', { name: 'Entrar' });
  api.on('GET /tasks', () => new Promise(() => {}));
  await fillIn('luis@example.com', 'correct horse', 'Entrar');

  await screen.findByText('Cargando tareas…');
  expect(screen.queryByText('Secreto')).toBeNull();
});

test('can show the password', async () => {
  await openApp();
  const password = await screen.findByLabelText('Contraseña');
  expect(password.getAttribute('type')).toBe('password');

  await userEvent.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));

  expect(password.getAttribute('type')).toBe('text');
});
