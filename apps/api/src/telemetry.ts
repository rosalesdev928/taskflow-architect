import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { NodeSDK } from '@opentelemetry/sdk-node';

// Loaded with --import, because libraries must be instrumented before anything uses them.
// The standard OTEL_* variables configure it; without an endpoint it stays off.
const enabled =
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;

const sdk = enabled
  ? new NodeSDK({
      instrumentations: [
        new HttpInstrumentation({
          ignoreIncomingRequestHook: ({ url }) => url?.startsWith('/api/v1/health/') ?? false,
        }),
        // Without a parent, every poll of the relay would become a trace.
        new PgInstrumentation({ requireParentSpan: true }),
      ],
    })
  : undefined;
sdk?.start();

/** Sends what is still in memory. It never fails: losing telemetry must not matter. */
export async function stopTelemetry(): Promise<void> {
  await sdk?.shutdown().catch(() => undefined);
}
