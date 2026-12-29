import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { Db } from '../../shared/infrastructure/database.js';
import type { RefreshSession, RefreshSessionRepository } from '../application/ports.js';

export class KyselyRefreshSessionRepository implements RefreshSessionRepository {
  constructor(private readonly db: Db) {}

  async start(session: RefreshSession, tokenHash: string): Promise<void> {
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

  rotate(tokenHash: string, nextTokenHash: string, now: Date): Promise<RefreshSession | null> {
    return this.db.transaction().execute(async (tx) => {
      if (!(await lockFamily(tx, tokenHash))) return null;
      const session = await tx
        .selectFrom('app.refresh_sessions')
        .selectAll()
        .where('token_hash', '=', tokenHash)
        .executeTakeFirst();
      if (!session || session.revoked_at || session.expires_at <= now) return null;

      if (session.used_at) {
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

  async revokeFamily(tokenHash: string, now: Date): Promise<void> {
    await this.db.transaction().execute(async (tx) => {
      const familyId = await lockFamily(tx, tokenHash);
      if (familyId) await revoke(tx, familyId, now);
    });
  }
}

/**
 * Rotations and revocations of one family take turns until the transaction ends.
 * Locking only the token row would let a revocation miss a token being inserted.
 */
async function lockFamily(tx: Db, tokenHash: string): Promise<string | null> {
  const row = await tx
    .selectFrom('app.refresh_sessions')
    .select('family_id')
    .where('token_hash', '=', tokenHash)
    .executeTakeFirst();
  if (!row) return null;
  await sql`SELECT pg_advisory_xact_lock(hashtextextended(${row.family_id}, 0))`.execute(tx);
  return row.family_id;
}

async function revoke(db: Db, familyId: string, now: Date): Promise<void> {
  await db
    .updateTable('app.refresh_sessions')
    .set({ revoked_at: now })
    .where('family_id', '=', familyId)
    .where('revoked_at', 'is', null)
    .execute();
}
