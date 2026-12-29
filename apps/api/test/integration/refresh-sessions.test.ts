import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, inject, it } from 'vitest';
import { KyselyRefreshSessionRepository } from '../../src/auth/infrastructure/kysely-refresh-session.repository.js';
import { createDb, type Db } from '../../src/shared/infrastructure/database.js';

const start = new Date('2026-01-01T10:00:00Z');
const after = (seconds: number) => new Date(start.getTime() + seconds * 1000);
const expiresAt = after(3600);

let db: Db;
let sessions: KyselyRefreshSessionRepository;
let userId: string;
beforeAll(() => {
  db = createDb(inject('db'), console.error);
  sessions = new KyselyRefreshSessionRepository(db);
});
afterAll(() => db.destroy());
beforeEach(async () => {
  userId = randomUUID();
  await db
    .insertInto('app.users')
    .values({
      id: userId,
      email: `${userId}@example.com`,
      password_hash: 'unused',
      created_at: start,
    })
    .execute();
});

const open = async () => {
  const token = randomUUID();
  await sessions.start({ userId, expiresAt }, token, start);
  return token;
};
const rotate = async (token: string, at: Date) => {
  const next = randomUUID();
  return { next, result: await sessions.rotate(token, next, at) };
};

it('tolerates a quick reuse without ending the session', async () => {
  const first = await open();
  const { next } = await rotate(first, start);
  expect((await rotate(first, after(9))).result).toBe('superseded');
  expect((await rotate(next, after(10))).result).toEqual({ userId, expiresAt });
});

it('revokes the family, and only that family, on a later reuse', async () => {
  const [first, other] = [await open(), await open()];
  const { next } = await rotate(first, start);
  expect((await rotate(first, after(10))).result).toBeNull();
  expect((await rotate(next, after(11))).result).toBeNull();
  expect((await rotate(other, after(11))).result).toEqual({ userId, expiresAt });
});

it('survives simultaneous replays and a rotation of one family', async () => {
  for (let round = 0; round < 20; round++) {
    const first = await open();
    const { next: second } = await rotate(first, start);
    const { next: third } = await rotate(second, start);
    const [replayed, replayedToo, rotated] = await Promise.all([
      rotate(first, after(60)),
      rotate(second, after(60)),
      rotate(third, after(60)),
    ]);
    expect([replayed.result, replayedToo.result]).toEqual([null, null]);
    const latest = rotated.result ? rotated.next : third;
    expect((await rotate(latest, after(61))).result).toBeNull();
  }
});
