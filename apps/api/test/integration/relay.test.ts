import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import amqp, { type Channel, type ChannelModel } from 'amqplib';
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

describe('outbox relay', () => {
  it('delivers every event once and in order', async () => {
    const ids = await append(25);
    await drainAll(ids);
    expect(await received(ids)).toEqual(ids);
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
      onPublished: () => undefined,
      onError: (error) => errors.push(error),
    });
    const settled = async (ids: string[]) => {
      await expect.poll(() => unpublished(ids), { timeout: 10_000 }).toBe(0);
    };
    const before = await append(2);
    await settled(before);
    await promisify(execFile)('docker', [
      'exec',
      broker.containerId,
      'rabbitmqctl',
      'close_all_connections',
      'test',
    ]);
    const after = await append(2);
    await settled(after);
    stop.abort();
    await running;

    await openAdmin();
    const ids = [...before, ...after];
    // At least once: a cut connection may repeat an event, never lose it.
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
