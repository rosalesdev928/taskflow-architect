import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { Db } from '../../shared/infrastructure/database.js';
import type { RefreshSession, RefreshSessionRepository } from '../application/ports.js';

const REUSE_GRACE_MS = 10_000;

export class KyselyRefreshSessionRepository implements RefreshSessionRepository {
  constructor(private readonly db: Db) {}

  async start(session: RefreshSession, tokenHash: string, now: Date): Promise<void> {
    await this.db
      .deleteFrom('app.refresh_sessions')
      .where('user_id', '=', session.userId)
      .where('expires_at', '<=', now)
      .execute();
    await this.db
      .insertInto('app.refresh_sessions')
      .values({
        id: randomUUID(),
        user_id: session.userId,
        family_id: randomUUID(),
        token_hash: tokenHash,
        expires_at: session.expiresAt,
        used_at: null,
        revoked_at: null,
      })
      .execute();
  }

  rotate(
    tokenHash: string,
    nextTokenHash: string,
    now: Date,
  ): Promise<RefreshSession | 'superseded' | null> {
    return this.db.transaction().execute(async (tx) => {
      const session = await lockFamily(tx, tokenHash);
      if (!session || session.revoked_at || session.expires_at <= now) return null;

      if (session.used_at) {
        if (now.getTime() - session.used_at.getTime() < REUSE_GRACE_MS) return 'superseded';
        await revoke(tx, session.family_id, now);
        return null;
      }

      await tx
        .updateTable('app.refresh_sessions')
        .set({ used_at: now })
        .where('id', '=', session.id)
        .execute();
      await tx
        .insertInto('app.refresh_sessions')
        .values({
          id: randomUUID(),
          user_id: session.user_id,
          family_id: session.family_id,
          token_hash: nextTokenHash,
          expires_at: session.expires_at,
          used_at: null,
          revoked_at: null,
        })
        .execute();
      return { userId: session.user_id, expiresAt: session.expires_at };
    });
  }

  revokeFamily(tokenHash: string, now: Date): Promise<void> {
    return this.db.transaction().execute(async (tx) => {
      const session = await lockFamily(tx, tokenHash);
      if (session) await revoke(tx, session.family_id, now);
    });
  }
}

/**
 * Serializes every change to a family until the transaction ends. Row locks are
 * not enough: a revocation would miss the token that a concurrent rotation is
 * about to insert. The session is read after the lock, so it is up to date.
 */
async function lockFamily(tx: Db, tokenHash: string) {
  const found = await tx
    .selectFrom('app.refresh_sessions')
    .select('family_id')
    .where('token_hash', '=', tokenHash)
    .executeTakeFirst();
  if (!found) return undefined;
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${found.family_id}, 0))`.execute(tx);
  return tx
    .selectFrom('app.refresh_sessions')
    .selectAll()
    .where('token_hash', '=', tokenHash)
    .executeTakeFirst();
}

async function revoke(db: Db, familyId: string, now: Date): Promise<void> {
  await db
    .updateTable('app.refresh_sessions')
    .set({ revoked_at: now })
    .where('family_id', '=', familyId)
    .where('revoked_at', 'is', null)
    .execute();
}
