import { createRequire } from 'node:module';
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
const CONFIRM_TIMEOUT_MS = 10_000;

interface Session {
  connection: ChannelModel;
  channel: ConfirmChannel;
  /** Ids of messages that no queue accepted. */
  unroutable: Set<string>;
}

export class AmqpEventPublisher implements EventPublisher {
  private session: Session | undefined;

  constructor(private readonly config: RelayConfig['rabbitmq']) {}

  async publish(events: EventEnvelope[]): Promise<void> {
    this.session ??= await this.connect();
    const { channel, unroutable } = this.session;
    try {
      await withTimeout(Promise.all(events.map((event) => send(channel, event))));
      if (unroutable.size > 0) throw new Error(`${unroutable.size} events reached no queue`);
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  /** The next publish opens a new connection. */
  async close(): Promise<void> {
    const session = this.session;
    this.session = undefined;
    await session?.connection.close().catch(() => undefined);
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
    } catch (error) {
      await connection.close().catch(() => undefined);
      throw error;
    }
  }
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

async function withTimeout(work: Promise<unknown>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error('The broker did not confirm in time')),
      CONFIRM_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
