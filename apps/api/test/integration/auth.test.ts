import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDb } from '../../src/shared/infrastructure/database.js';
import { client, ORIGIN, PASSWORD, signUp, startApp } from './helpers.js';

let app: NestFastifyApplication;
beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app.close());

const refresh = (token: string, headers: object = {}) =>
  client(app)('POST', '/auth/refresh', undefined, { cookie: `refresh_token=${token}`, ...headers });

const logout = (token: string) =>
  client(app)('POST', '/auth/logout', undefined, { cookie: `refresh_token=${token}` });

describe('register and login', () => {
  it('normalizes the email and never returns the password', async () => {
    const id = randomUUID();
    const created = await client(app)('POST', '/auth/register', {
      email: ` ${id}@Example.COM `,
      password: PASSWORD,
    });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ id: expect.any(String), email: `${id}@example.com` });
  });

  it('rejects a duplicate email, even in parallel', async () => {
    const body = { email: `${randomUUID()}@example.com`, password: PASSWORD };
    const results = await Promise.all(
      [1, 2, 3].map(() => client(app)('POST', '/auth/register', body)),
    );
    expect(results.map((result) => result.status).sort()).toEqual([201, 409, 409]);
  });

  it.each([
    [{ email: 'nope', password: PASSWORD }],
    [{ email: 'a@example.com', password: 'short' }],
    [{ email: 'a@example.com', password: 'x'.repeat(129) }],
    [{ email: 'a@example.com' }],
    [{ email: 'a@example.com', password: PASSWORD, role: 'admin' }],
  ])('rejects invalid input %#', async (body) => {
    expect((await client(app)('POST', '/auth/register', body)).status).toBe(400);
  });

  it('answers the same for a wrong password and an unknown email', async () => {
    const { credentials } = await signUp(app);
    const login = (body: object) => client(app)('POST', '/auth/login', body);
    const wrong = await login({ ...credentials, password: 'wrong password' });
    const unknown = await login({ email: `${randomUUID()}@example.com`, password: PASSWORD });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body.detail).toBe(unknown.body.detail);
  });

  it('protects the refresh cookie', async () => {
    const { credentials } = await signUp(app);
    const login = await client(app)('POST', '/auth/login', credentials);
    expect(login.headers['cache-control']).toBe('no-store');
    expect(login.cookies).toMatchObject([
      {
        name: 'refresh_token',
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
        path: '/api/v1/auth',
      },
    ]);
  });
});

it('rejects a login form sent by another site', async () => {
  const { credentials } = await signUp(app);
  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: {
      origin: 'http://evil.test',
      'content-type': 'application/x-www-form-urlencoded',
    },
    payload: new URLSearchParams(credentials).toString(),
  });
  expect(login.statusCode).toBe(403);
  expect(login.headers).not.toHaveProperty('set-cookie');
});

describe('refresh', () => {
  it('rotates the token and returns a working access token', async () => {
    const { refreshToken } = await signUp(app);
    const refreshed = await refresh(refreshToken, { origin: ORIGIN });
    expect(refreshed.status).toBe(200);
    expect(refreshed.cookies[0]?.value).not.toBe(refreshToken);
    expect((await client(app, refreshed.body.accessToken)('GET', '/tasks')).status).toBe(200);
  });

  it('revokes the whole family when a token is reused', async () => {
    const { refreshToken } = await signUp(app);
    const next = (await refresh(refreshToken)).cookies[0]?.value ?? '';
    expect((await refresh(refreshToken)).status).toBe(401);
    expect((await refresh(next)).status).toBe(401);
  });

  it('lets only one of several simultaneous uses win', async () => {
    const { refreshToken } = await signUp(app);
    const results = await Promise.all([1, 2, 3, 4].map(() => refresh(refreshToken)));
    expect(results.filter((result) => result.status === 200)).toHaveLength(1);
  });

  it('keeps other sessions of the user alive', async () => {
    const { credentials, refreshToken } = await signUp(app);
    const other = await client(app)('POST', '/auth/login', credentials);
    await refresh(refreshToken);
    await refresh(refreshToken);
    expect((await refresh(other.cookies[0]?.value ?? '')).status).toBe(200);
  });

  it('rejects expired, unknown and missing tokens', async () => {
    const shortLived = await startApp({ refreshTokenTtlSeconds: 1 });
    const { refreshToken } = await signUp(shortLived);
    await shortLived.close();
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    expect((await refresh(refreshToken)).status).toBe(401);
    expect((await refresh('unknown')).status).toBe(401);
    expect((await client(app)('POST', '/auth/refresh')).status).toBe(401);
  });

  // Each race is repeated because the interleaving is up to the database.
  it.each(Array.from({ length: 8 }, (_, round) => round))(
    'leaves no live token when logout races a refresh (%i)',
    async () => {
      const { refreshToken } = await signUp(app);
      const [refreshed] = await Promise.all([refresh(refreshToken), logout(refreshToken)]);
      const successor = refreshed.cookies[0]?.value ?? 'none';
      expect((await refresh(successor)).status).toBe(401);
    },
  );

  it.each(Array.from({ length: 8 }, (_, round) => round))(
    'survives simultaneous replays and a refresh of one family (%i)',
    async () => {
      const { refreshToken: first } = await signUp(app);
      const second = (await refresh(first)).cookies[0]?.value ?? '';
      const third = (await refresh(second)).cookies[0]?.value ?? '';
      const [replayed, replayedToo, refreshed] = await Promise.all([
        refresh(first),
        refresh(second),
        refresh(third),
      ]);
      expect([replayed.status, replayedToo.status]).toEqual([401, 401]);
      const successor = refreshed.cookies[0]?.value ?? 'none';
      expect((await refresh(successor)).status).toBe(401);
    },
  );

  it('rejects other sites', async () => {
    const { credentials, refreshToken } = await signUp(app);
    const evil = { origin: 'http://evil.test' };
    expect((await refresh(refreshToken, evil)).status).toBe(403);
    expect((await client(app)('POST', '/auth/login', credentials, evil)).status).toBe(403);
    expect((await refresh(refreshToken)).status).toBe(200);
  });
});

it('logout ends the session', async () => {
  const { refreshToken } = await signUp(app);
  const response = await logout(refreshToken);
  expect(response.status).toBe(204);
  expect(response.cookies[0]?.value).toBe('');
  expect((await refresh(refreshToken)).status).toBe(401);
});

it('login removes the expired sessions of the user', async () => {
  const shortLived = await startApp({ refreshTokenTtlSeconds: 1 });
  const { credentials } = await signUp(shortLived);
  await shortLived.close();
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  await client(app)('POST', '/auth/login', credentials);

  const db = createDb(inject('db'), console.error);
  const sessions = await db
    .selectFrom('app.refresh_sessions')
    .innerJoin('app.users', 'app.users.id', 'app.refresh_sessions.user_id')
    .select('app.refresh_sessions.id')
    .where('email', '=', credentials.email)
    .execute();
  await db.destroy();
  expect(sessions).toHaveLength(1);
});
