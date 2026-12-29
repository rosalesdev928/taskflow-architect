import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { ConsoleLogger, type LogLevel, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule } from '@nestjs/swagger';
import { context, trace } from '@opentelemetry/api';
import { getRPCMetadata } from '@opentelemetry/core';
import { appModule } from './app.module.js';
import type { AppConfig } from './config.js';
import { createOpenApi } from './shared/http/openapi.js';
import { sendProblem } from './shared/http/problem.filter.js';
import { correlation } from './shared/infrastructure/correlation.js';

const NEST_LEVELS: LogLevel[] = ['fatal', 'error', 'warn', 'log'];

export async function createApp(config: AppConfig): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    logger: { level: config.logLevel },
    bodyLimit: 64 * 1024,
    // Malformed URLs fail before they reach Nest and its filters.
    frameworkErrors: sendProblem,
    trustProxy: config.trustedProxies.length > 0 ? config.trustedProxies : false,
    genReqId: (request: IncomingMessage) => {
      const received = request.headers['x-request-id'];
      return typeof received === 'string' && /^[\w-]{1,64}$/.test(received)
        ? received
        : randomUUID();
    },
  });
  const app = await NestFactory.create<NestFastifyApplication>(appModule(config), adapter, {
    logger:
      config.logLevel === 'silent'
        ? false
        : new ConsoleLogger({ json: true, logLevels: NEST_LEVELS }),
  });

  adapter.getInstance().addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    // Lets support find the trace from the reference code that the user sees.
    trace.getActiveSpan()?.setAttribute('request.id', request.id);
    const metadata = getRPCMetadata(context.active());
    if (metadata) metadata.route = request.routeOptions.url ?? 'unknown';
  });
  // After body parsing, which would otherwise lose the asynchronous context.
  adapter.getInstance().addHook('preHandler', (request, _reply, done) => {
    correlation.run(request.id, done);
  });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        // TLS ends at the proxy; upgrading requests would break plain HTTP in development.
        upgradeInsecureRequests: null,
      },
    },
  });
  await app.register(cors, {
    origin: config.webOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    exposedHeaders: ['x-request-id', 'retry-after'],
  });
  await app.register(cookie);

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.enableShutdownHooks();

  SwaggerModule.setup('api/docs', app, createOpenApi(app));
  return app;
}
