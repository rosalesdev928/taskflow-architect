import { randomUUID } from 'node:crypto';
import type { EventOutbox, IntegrationEvent } from '../../shared/application/events.js';
import { correlation } from '../../shared/infrastructure/correlation.js';
import type { Db } from '../../shared/infrastructure/database.js';

export class KyselyEventOutbox implements EventOutbox {
  constructor(private readonly db: Db) {}

  async append({ type, occurredAt, data }: IntegrationEvent): Promise<void> {
    const eventId = randomUUID();
    await this.db
      .insertInto('app.outbox')
      .values({
        event_id: eventId,
        type,
        payload: {
          eventId,
          type,
          schemaVersion: 1,
          occurredAt: occurredAt.toISOString(),
          correlationId: correlation.getStore() ?? eventId,
          data,
        },
        published_at: null,
      })
      .execute();
  }
}
