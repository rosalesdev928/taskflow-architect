import { sql } from 'kysely';
import type { Db } from '../../shared/infrastructure/database.js';
import type { EventPublisher, OutboxQueue } from '../application/ports.js';

const CLEANUP_BATCH = 5_000;

export class KyselyOutboxQueue implements OutboxQueue {
  constructor(private readonly db: Db) {}

  drain(limit: number, publish: EventPublisher['publish']): Promise<number> {
    return this.db.transaction().execute(async (tx) => {
      // The locks last until the commit: other relays skip these rows, and a
      // crash releases them unpublished. The cost is a possible duplicate.
      const rows = await tx
        .selectFrom('app.outbox')
        .select(['id', 'payload', 'traceparent'])
        .where('published_at', 'is', null)
        .orderBy('id')
        .limit(limit)
        .forUpdate()
        .skipLocked()
        .execute();
      if (rows.length === 0) return 0;

      await publish(rows);
      await tx
        .updateTable('app.outbox')
        .set({ published_at: new Date() })
        .where(
          'id',
          'in',
          rows.map((row) => row.id),
        )
        .execute();
      return rows.length;
    });
  }

  async backlog(): Promise<{ count: number; oldestAgeSeconds: number }> {
    const { count, age } = await this.db
      .selectFrom('app.outbox')
      .select((query) => [
        query.fn.countAll<string>().as('count'),
        sql<number>`coalesce(extract(epoch FROM now() - min(created_at)), 0)::float8`.as('age'),
      ])
      .where('published_at', 'is', null)
      .executeTakeFirstOrThrow();
    return { count: Number(count), oldestAgeSeconds: age };
  }

  async deletePublishedBefore(date: Date): Promise<void> {
    await this.db
      .deleteFrom('app.outbox')
      .where('id', 'in', (query) =>
        query
          .selectFrom('app.outbox')
          .select('id')
          .where('published_at', '<', date)
          .limit(CLEANUP_BATCH),
      )
      .execute();
  }
}
