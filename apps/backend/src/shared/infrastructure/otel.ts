/**
 * OpenTelemetry tracing bootstrap (plugin-based, ESM-safe).
 *
 * Deliberately avoids `@opentelemetry/auto-instrumentations-node` + the
 * `import-in-the-middle` loader hook (fragile under ESM, needs a `--import`
 * preload and a Dockerfile change). Instead:
 *   - request spans come from `@fastify/otel`, registered as a Fastify PLUGIN
 *     (see `plugins.ts`) — it hooks Fastify's own lifecycle, no module patching;
 *   - DB spans come from `@prisma/instrumentation`, which taps Prisma's
 *     engine-level tracing (not module patching).
 *
 * Tracing is a NO-OP unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set, so local dev
 * and tests never start an exporter. The endpoint and its auth header are Fly
 * secrets (never in fly.toml); recommended backend is Grafana Cloud Tempo.
 *
 * Ordering contract: `initTracing()` must run BEFORE the Prisma client is created
 * and before the Fastify OTel plugin registers, because `sdk.start()` installs
 * the global tracer provider those consumers read.
 */
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { defaultResource, resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { PrismaInstrumentation } from '@prisma/instrumentation';

export const DEFAULT_SERVICE_NAME = 'properfy-api';

/** True when an OTLP endpoint is configured — the single on/off switch. */
export function isTracingEnabled(): boolean {
  return Boolean(process.env['OTEL_EXPORTER_OTLP_ENDPOINT']);
}

let sdk: NodeSDK | null = null;

/**
 * Start the OTel SDK if tracing is enabled and not already started.
 * Returns true when it started tracing, false on a no-op (disabled or already up).
 * The OTLP exporter reads `OTEL_EXPORTER_OTLP_*` env itself (endpoint, headers).
 */
export function initTracing(version: string = process.env['APP_VERSION'] ?? '0.0.0'): boolean {
  if (sdk || !isTracingEnabled()) return false;
  const resource = defaultResource().merge(
    resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env['OTEL_SERVICE_NAME'] ?? DEFAULT_SERVICE_NAME,
      [ATTR_SERVICE_VERSION]: version,
      'deployment.environment.name': process.env['NODE_ENV'] ?? 'development',
    }),
  );
  sdk = new NodeSDK({
    resource,
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [new PrismaInstrumentation()],
  });
  sdk.start();
  return true;
}

/** Flush and stop the SDK (called on graceful shutdown). No-op when not started. */
export async function shutdownTracing(): Promise<void> {
  if (!sdk) return;
  await sdk.shutdown();
  sdk = null;
}
