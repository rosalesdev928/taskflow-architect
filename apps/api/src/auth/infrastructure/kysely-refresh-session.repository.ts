import { randomUUID } from 'node:crypto';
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
      // The row lock makes two simultaneous uses of one token run one after the other.
      const session = await tx
        .selectFrom('app.refresh_sessions')
        .selectAll()
        .where('token_hash', '=', tokenHash)
        .forUpdate()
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
    const session = await this.db
      .selectFrom('app.refresh_sessions')
      .select('family_id')
      .where('token_hash', '=', tokenHash)
      .executeTakeFirst();
    if (session) await revoke(this.db, session.family_id, now);
  }
}

async function revoke(db: Db, familyId: string, now: Date): Promise<void> {
  await db
    .updateTable('app.refresh_sessions')
    .set({ revoked_at: now })
    .where('family_id', '=', familyId)
    .where('revoked_at', 'is', null)
    .execute();
}
