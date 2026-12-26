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

/**
 * Collapsed label for a request that matched no route, matching the metrics
 * convention (`resolveMetricRoute`, `metrics.ts`). A raw URL is never exported.
 */
export const UNMATCHED_ROUTE_LABEL = '__unmatched__';

/**
 * Span attribute keys that can carry a raw URL — the path (which holds the
 * rental-tenant portal `:token`) or the query string (which holds webhook
 * tokens). @fastify/otel sets `url.path`; outbound-HTTP instrumentation (if ever
 * added) would set `url.full`/`http.url`/`http.target`; `url.query` is never safe.
 */
const URL_BEARING_ATTRS = ['url.path', 'url.full', 'url.query', 'http.url', 'http.target'] as const;

/**
 * Neutralise every URL-bearing attribute on a span before it is exported:
 * replace it with the matched route template (`http.route`, bounded + secret-free)
 * or `__unmatched__`, and drop the query string outright. Exported and applied at
 * the exporter boundary as defence-in-depth — the producer-side `requestHook`
 * (plugins.ts) already sets `url.path` to the template, but this guarantees NO
 * span, from any instrumentation present or future, ships a token or query string.
 */
export function sanitizeSpanUrlAttributes(attributes: Record<string, unknown>): void {
  const route = typeof attributes['http.route'] === 'string' ? attributes['http.route'] : undefined;
  for (const key of URL_BEARING_ATTRS) {
    if (attributes[key] === undefined) continue;
    if (key === 'url.query') {
      delete attributes[key];
      continue;
    }
    attributes[key] = route ?? UNMATCHED_ROUTE_LABEL;
  }
}

/**
 * Exception-event attribute keys whose values are free text from arbitrary code
 * paths and can embed a secret (a token quoted in an error, a Prisma error
 * echoing query parameters). `exception.type` is kept for triage; the message
 * and stacktrace are dropped.
 */
const EXCEPTION_FREE_TEXT_KEYS = ['exception.message', 'exception.stacktrace'];

type SanitizableSpan = {
  attributes: Record<string, unknown>;
  events?: { name: string; attributes?: Record<string, unknown> }[];
  status?: { code: number; message?: string };
};

/**
 * Drop the free-text diagnostics a span can carry beyond its attributes:
 * recorded-exception messages/stacktraces (keeping `exception.type`) and the
 * status description. Like the URL sanitizer this runs at the exporter boundary,
 * so it covers EVERY instrumentation (Fastify request spans, Prisma DB spans,
 * any future one) rather than relying on per-instrumentation `recordExceptions`
 * flags — one chokepoint before bytes leave the process.
 */
export function redactSpanDiagnostics(span: SanitizableSpan): void {
  if (span.events) {
    for (const event of span.events) {
      if (!event.attributes) continue;
      for (const key of EXCEPTION_FREE_TEXT_KEYS) {
        if (event.attributes[key] !== undefined) delete event.attributes[key];
      }
    }
  }
  if (span.status?.message) span.status.message = '';
}

type SanitizableExporter = {
  export: (spans: SanitizableSpan[], resultCallback: (result: unknown) => void) => void;
};

/**
 * Wrap a SpanExporter so every batch is scrubbed just before export: URL-bearing
 * attributes (`sanitizeSpanUrlAttributes`) AND free-text diagnostics
 * (`redactSpanDiagnostics`). Mutates the exporter's `export` in place (the spans
 * are about to be serialised and discarded), preserving its other methods.
 */
function installSpanSanitizer<E extends OTLPTraceExporter>(exporter: E): E {
  const wrappable = exporter as unknown as SanitizableExporter;
  const original = wrappable.export.bind(wrappable);
  wrappable.export = (spans, resultCallback) => {
    for (const span of spans) {
      sanitizeSpanUrlAttributes(span.attributes);
      redactSpanDiagnostics(span);
    }
    original(spans, resultCallback);
  };
  return exporter;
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
    // The exporter is wrapped so no span ever ships a raw URL (portal token in
    // the path, bearer token in the query) nor free-text diagnostics (exception
    // message/stacktrace, status message) to the trace backend.
    traceExporter: installSpanSanitizer(new OTLPTraceExporter()),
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
