import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';
import { trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import amqp, { type Channel, type ChannelModel } from 'amqplib';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runRelay } from '../../src/outbox/application/run-relay.js';
import {
  AmqpEventPublisher,
  topology,
} from '../../src/outbox/infrastructure/amqp-event-publisher.js';
import { KyselyEventOutbox } from '../../src/outbox/infrastructure/kysely-event-outbox.js';
import { KyselyOutboxQueue } from '../../src/outbox/infrastructure/kysely-outbox-queue.js';
import { createDb, type Db } from '../../src/shared/infrastructure/database.js';

const QUEUE = 'worker.events';
const broker = inject('rabbitmq');
let db: Db;
let publisher: AmqpEventPublisher;
let admin: ChannelModel;
let channel: Channel;
beforeAll(async () => {
  db = createDb(inject('db'), console.error);
  publisher = new AmqpEventPublisher(broker);
  await openAdmin();
});
afterAll(async () => {
  await Promise.all([publisher.close(), admin.close()]);
  await db.destroy();
});

async function openAdmin() {
  admin = await amqp.connect({
    hostname: broker.host,
    port: broker.port,
    username: broker.user,
    password: broker.password,
  });
  admin.on('error', () => undefined);
  channel = await admin.createChannel();
}

const rabbitmqctl = async (...args: string[]) => {
  const command = ['exec', broker.containerId, 'rabbitmqctl', '-q', ...args];
  return (await promisify(execFile)('docker', command)).stdout;
};

/** Appends report events and returns their report ids, in order. */
async function append(count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => randomUUID());
  const outbox = new KyselyEventOutbox(db);
  for (const reportId of ids) {
    await outbox.append({
      type: 'report.requested',
      occurredAt: new Date(),
      data: { reportId, userId: randomUUID() },
    });
  }
  return ids;
}

/** Other test files share the outbox, so only the given ids are considered. */
async function unpublished(ids: string[]): Promise<number> {
  const rows = await db
    .selectFrom('app.outbox')
    .select('payload')
    .where('published_at', 'is', null)
    .execute();
  return rows.filter(
    ({ payload }) => 'reportId' in payload.data && ids.includes(payload.data.reportId),
  ).length;
}

async function received(ids: string[]): Promise<string[]> {
  const found: string[] = [];
  for (;;) {
    const message = await channel.get(QUEUE, { noAck: true });
    if (!message) return found;
    const { reportId } = JSON.parse(message.content.toString()).data;
    if (ids.includes(reportId)) found.push(reportId);
  }
}

const drainAll = async (ids: string[], through = publisher) => {
  const queue = new KyselyOutboxQueue(db);
  while ((await unpublished(ids)) > 0) await queue.drain(10, (events) => through.publish(events));
};

const discardSpans = {
  onStart: () => undefined,
  onEnd: () => undefined,
  forceFlush: async () => undefined,
  shutdown: async () => undefined,
};

describe('outbox relay', () => {
  it('delivers every event once and in order', async () => {
    const ids = await append(25);
    await drainAll(ids);
    expect(await received(ids)).toEqual(ids);
  });

  it('continues the trace of the request in the message', async () => {
    const telemetry = new NodeSDK({
      spanProcessors: [discardSpans],
      metricReaders: [],
      logRecordProcessors: [],
      instrumentations: [],
    });
    telemetry.start();
    try {
      const [ids, traceId] = await trace
        .getTracer('test')
        .startActiveSpan('request', async (span) => {
          const appended = await append(1);
          span.end();
          return [appended, span.spanContext().traceId] as const;
        });
      await drainAll(ids);
      const message = await channel.get(QUEUE, { noAck: true });
      if (!message) throw new Error('The queue is empty');
      expect(JSON.parse(String(message.content)).data.reportId).toBe(ids[0]);
      expect(message.properties.headers?.traceparent).toContain(traceId);
    } finally {
      await telemetry.shutdown();
    }
  });

  it('splits the work between simultaneous relays without losing or repeating', async () => {
    const ids = await append(60);
    const second = new AmqpEventPublisher(broker);
    await Promise.all([drainAll(ids), drainAll(ids, second)]);
    await second.close();
    expect((await received(ids)).sort()).toEqual([...ids].sort());
  });

  it('keeps events while the broker is down and delivers them afterwards', async () => {
    const ids = await append(3);
    const offline = new AmqpEventPublisher({ ...broker, port: 1 });
    await expect(drainAll(ids, offline)).rejects.toThrow();
    expect(await unpublished(ids)).toBe(3);
    await drainAll(ids);
    expect(await received(ids)).toEqual(ids);
  });

  it('keeps events that no queue would receive', async () => {
    const ids = await append(1);
    await publisher.publish([]);
    for (const { queue, routingKey } of topology.bindings) {
      await channel.unbindQueue(queue, topology.exchange.name, routingKey);
    }
    await expect(drainAll(ids)).rejects.toThrow('reached no queue');
    expect(await unpublished(ids)).toBe(1);
    // Reconnecting declares the bindings again.
    await drainAll(ids);
    expect(await received(ids)).toEqual(ids);
  });

  it('recovers by itself after losing the connection, and stops on request', async () => {
    const stop = new AbortController();
    const errors: unknown[] = [];
    const running = runRelay({
      queue: new KyselyOutboxQueue(db),
      publisher,
      pollMs: 20,
      signal: stop.signal,
      onPass: () => undefined,
      onPublished: () => undefined,
      onError: (error) => errors.push(error),
    });
    const settled = async (ids: string[]) => {
      await expect.poll(() => unpublished(ids), { timeout: 10_000 }).toBe(0);
    };
    const before = await append(2);
    await settled(before);
    await rabbitmqctl('close_all_connections', 'test');
    const after = await append(2);
    await settled(after);
    stop.abort();
    await running;

    await openAdmin();
    const ids = [...before, ...after];
    // At least once: a cut connection may repeat an event, never lose it.
    expect(new Set(await received(ids))).toEqual(new Set(ids));
  });

  it('survives losing the database while it waits for the broker', async () => {
    const ids = await append(3);
    const cut = new KyselyOutboxQueue(db).drain(100, async () => {
      await sql`
        SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE state = 'idle in transaction' AND query LIKE '%skip locked%'
      `.execute(db);
      await setTimeout(100);
    });
    await expect(cut).rejects.toThrow();
    expect(await unpublished(ids)).toBe(3);
    await drainAll(ids);
    expect(await received(ids)).toEqual(ids);
  });

  it('lets the database release the events of a frozen relay', async () => {
    const { rows } = await sql<{ limit: string }>`
      SELECT current_setting('idle_in_transaction_session_timeout') AS limit
    `.execute(db);
    expect(rows).toEqual([{ limit: '30s' }]);
  });

  it('leaves no connections behind while the broker refuses messages', async () => {
    // Counted on this side: a broker short of memory does not notice closed sockets.
    const sockets = () =>
      process.getActiveResourcesInfo().filter((name) => name === 'TCPSocketWrap').length;
    const ids = await append(2);
    const impatient = new AmqpEventPublisher(broker, 200);
    const before = sockets();
    await rabbitmqctl('set_vm_memory_high_watermark', 'absolute', '1MB');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        await expect(drainAll(ids, impatient)).rejects.toThrow('in time');
      }
      await expect.poll(sockets).toBeLessThanOrEqual(before);
    } finally {
      await rabbitmqctl('set_vm_memory_high_watermark', '0.6');
    }
    await drainAll(ids);
    // The refused attempts may arrive too: delivery is at least once.
    expect(new Set(await received(ids))).toEqual(new Set(ids));
  });

  it('deletes only old published events', async () => {
    const [old, recent, pending] = await append(3);
    const publishedAt = (id: string | undefined, date: Date) =>
      db
        .updateTable('app.outbox')
        .set({ published_at: date })
        .where('payload', '@>', JSON.stringify({ data: { reportId: id } }) as never)
        .execute();
    await publishedAt(old, new Date('2020-01-01'));
    await publishedAt(recent, new Date());
    await new KyselyOutboxQueue(db).deletePublishedBefore(new Date('2021-01-01'));
    const rows = await db.selectFrom('app.outbox').select('payload').execute();
    const left = rows.map(({ payload }) =>
      'reportId' in payload.data ? payload.data.reportId : '',
    );
    expect(left).not.toContain(old);
    expect(left).toEqual(expect.arrayContaining([recent, pending]));
  });
});
