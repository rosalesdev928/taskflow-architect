import { createRequire } from 'node:module';
import type { Socket } from 'node:net';
import amqp, { type ChannelModel, type ConfirmChannel } from 'amqplib';
import type { RelayConfig } from '../../config.js';
import type { EventEnvelope } from '../../shared/application/events.js';
import type { EventPublisher } from '../application/ports.js';

interface Topology {
  exchange: { name: string; type: string };
  queues: { name: string; arguments: Record<string, unknown> }[];
  bindings: { queue: string; routingKey: string }[];
}

/** Shared with the worker, so both sides declare exactly the same queues. */
export const topology: Topology = createRequire(import.meta.url)(
  '@taskflow/contracts/messaging.v1.json',
);

const CONNECT_TIMEOUT_MS = 5_000;
const CLOSE_TIMEOUT_MS = 2_000;

interface Session {
  connection: ChannelModel;
  channel: ConfirmChannel;
  /** Ids of messages that no queue accepted. */
  unroutable: Set<string>;
}

export class AmqpEventPublisher implements EventPublisher {
  private session: Session | undefined;

  constructor(
    private readonly config: RelayConfig['rabbitmq'],
    private readonly confirmTimeoutMs = 10_000,
  ) {}

  async publish(events: EventEnvelope[]): Promise<void> {
    this.session ??= await this.connect();
    const { connection, channel, unroutable } = this.session;
    try {
      await withTimeout(
        Promise.all(events.map((event) => send(channel, event))),
        this.confirmTimeoutMs,
      );
      if (unroutable.size > 0) throw new Error(`${unroutable.size} events reached no queue`);
    } catch (error) {
      this.session = undefined;
      destroy(connection);
      throw error;
    }
  }

  async close(): Promise<void> {
    const connection = this.session?.connection;
    this.session = undefined;
    if (!connection) return;
    await withTimeout(connection.close(), CLOSE_TIMEOUT_MS).catch(() => undefined);
    destroy(connection);
  }

  private async connect(): Promise<Session> {
    const { host, port, user, password } = this.config;
    const connection = await amqp.connect(
      { hostname: host, port, username: user, password, heartbeat: 10 },
      { timeout: CONNECT_TIMEOUT_MS },
    );
    // An 'error' without a listener would end the process; 'close' always follows it.
    connection.on('error', () => undefined);
    connection.on('close', () => {
      if (this.session?.connection === connection) this.session = undefined;
    });
    try {
      return await withTimeout(openSession(connection), CONNECT_TIMEOUT_MS);
    } catch (error) {
      destroy(connection);
      throw error;
    }
  }
}

async function openSession(connection: ChannelModel): Promise<Session> {
  const channel = await connection.createConfirmChannel();
  channel.on('error', () => undefined);
  const unroutable = new Set<string>();
  channel.on('return', (message) => unroutable.add(message.properties.messageId));
  // Declared before the first publish: without a queue, events would be lost
  // if the worker had never been started.
  await channel.assertExchange(topology.exchange.name, topology.exchange.type);
  for (const queue of topology.queues) {
    await channel.assertQueue(queue.name, { durable: true, arguments: queue.arguments });
  }
  for (const { queue, routingKey } of topology.bindings) {
    await channel.bindQueue(queue, topology.exchange.name, routingKey);
  }
  return { connection, channel, unroutable };
}

/**
 * Cuts the socket at once. A polite close waits for the broker, which stops
 * reading while it is short of memory or disk, and the connection would leak.
 */
function destroy(connection: ChannelModel): void {
  const { stream } = connection.connection as unknown as { stream: Socket };
  stream.destroy();
}

function send(channel: ConfirmChannel, event: EventEnvelope): Promise<void> {
  return new Promise((resolve, reject) => {
    channel.publish(
      topology.exchange.name,
      event.type,
      Buffer.from(JSON.stringify(event)),
      {
        messageId: event.eventId,
        correlationId: event.correlationId,
        type: event.type,
        contentType: 'application/json',
        persistent: true,
        mandatory: true,
      },
      (error) => (error ? reject(error) : resolve()),
    );
  });
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The broker did not answer in time')), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
