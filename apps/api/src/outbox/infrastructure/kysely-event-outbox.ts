import { randomUUID } from 'node:crypto';
import { context, propagation } from '@opentelemetry/api';
import type { EventOutbox, IntegrationEvent } from '../../shared/application/events.js';
import { correlation } from '../../shared/infrastructure/correlation.js';
import type { Db } from '../../shared/infrastructure/database.js';

export class KyselyEventOutbox implements EventOutbox {
  constructor(private readonly db: Db) {}

  async append({ type, occurredAt, data }: IntegrationEvent): Promise<void> {
    const eventId = randomUUID();
    const carrier: { traceparent?: string } = {};
    propagation.inject(context.active(), carrier);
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
        traceparent: carrier.traceparent ?? null,
        published_at: null,
      })
      .execute();
  }
}
