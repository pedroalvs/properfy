/**
 * Prometheus exposition layer.
 *
 * Mirrors the in-memory {@link MetricsCollector} into prom-client metrics so Fly's
 * managed Prometheus can scrape them (text exposition format). The JSON `/metrics`
 * endpoint and `MetricsCollector.getSnapshot()` are unchanged — this is an additive
 * second view of the same signals, served ONLY on the private metrics port
 * (see `metrics-server.ts`), never on the public HTTP service.
 *
 * Counters here are monotonic (Prometheus requirement): `MetricsCollector.reset()`
 * is never called in production, and when it is (one unit test) it also calls
 * `resetPromMetrics()` so the two views stay coherent.
 */
import {
  Registry,
  Counter,
  Gauge,
  Histogram,
  collectDefaultMetrics,
} from 'prom-client';

/** Dedicated registry — isolated from prom-client's global default registry. */
export const promRegistry = new Registry();

/**
 * Latency SLA buckets (seconds) for the HTTP API. Tuned for a web API that is
 * mostly sub-second with a long tail; drives histogram_quantile() p50/p95/p99 in
 * Grafana. Adjust if the latency profile shifts (e.g. heavier export endpoints).
 */
const HTTP_DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

/** Jobs run from sub-second to minutes, so the buckets reach further than HTTP. */
const JOB_DURATION_BUCKETS = [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300];

export const httpRequestDuration = new Histogram({
  name: 'properfy_http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: HTTP_DURATION_BUCKETS,
  registers: [promRegistry],
});

export const httpActiveRequests = new Gauge({
  name: 'properfy_http_active_requests',
  help: 'In-flight HTTP requests being served right now',
  registers: [promRegistry],
});

export const jobDuration = new Histogram({
  name: 'properfy_job_duration_seconds',
  help: 'Background job (pg-boss) execution duration in seconds',
  labelNames: ['queue', 'status'] as const,
  buckets: JOB_DURATION_BUCKETS,
  registers: [promRegistry],
});

export const routingProviderCalls = new Counter({
  name: 'properfy_routing_provider_calls_total',
  help: 'Mapbox routing provider calls, by api and outcome',
  labelNames: ['api', 'outcome'] as const,
  registers: [promRegistry],
});

export const routingProviderFailures = new Counter({
  name: 'properfy_routing_provider_failures_total',
  help: 'Mapbox routing provider failures, by RoutingProviderError code',
  labelNames: ['code'] as const,
  registers: [promRegistry],
});

export const routingMatrixElements = new Counter({
  name: 'properfy_routing_matrix_elements_total',
  help: 'Total Mapbox Matrix elements (n squared) consumed',
  registers: [promRegistry],
});

export const dayPlansApproximate = new Counter({
  name: 'properfy_day_plans_approximate_total',
  help: 'Day plans published with approximate travel times, by reason',
  labelNames: ['reason'] as const,
  registers: [promRegistry],
});

export const smsParts = new Counter({
  name: 'properfy_sms_parts_total',
  help: 'Dispatched SMS segments, by template code',
  labelNames: ['template_code'] as const,
  registers: [promRegistry],
});

export const tenantEtaNotices = new Counter({
  name: 'properfy_tenant_eta_notices_total',
  help: 'Created tenant arrival notices, by kind and channel',
  labelNames: ['kind', 'channel'] as const,
  registers: [promRegistry],
});

export const notificationHandlerErrors = new Counter({
  name: 'properfy_notification_handler_errors_total',
  help: 'Notification handler errors',
  registers: [promRegistry],
});

export const notificationAgencyForwardFailed = new Counter({
  name: 'properfy_notification_agency_forward_failed_total',
  help: 'Rental-tenant messages withheld AND not mirrored to the agency (nobody told)',
  registers: [promRegistry],
});

export const notificationMissingVariables = new Counter({
  name: 'properfy_notification_missing_variables_total',
  help: 'Missing template variable occurrences',
  registers: [promRegistry],
});

export const geocodingFailedProperties = new Gauge({
  name: 'properfy_geocoding_failed_properties',
  help: 'Properties currently in FAILED geocoding status',
  registers: [promRegistry],
});

let jwtDaysProvider: (() => number | null) | null = null;
let dlqProvider: (() => Promise<number | null>) | null = null;

export const jwtPreviousKeyDaysRemaining = new Gauge({
  name: 'properfy_jwt_previous_key_days_remaining',
  help: 'Days until the previous JWT signing key is rejected',
  registers: [promRegistry],
  collect() {
    const value = jwtDaysProvider ? jwtDaysProvider() : null;
    if (value !== null) this.set(value);
  },
});

export const dlqFailedJobs = new Gauge({
  name: 'properfy_pgboss_failed_jobs',
  help: 'pg-boss jobs currently in the failed state (DLQ depth)',
  registers: [promRegistry],
  async collect() {
    if (!dlqProvider) return;
    const value = await dlqProvider();
    if (value !== null) this.set(value);
  },
});

/** Register the current JWT previous-key-days source, read at scrape time. */
export function setJwtDaysProvider(provider: () => number | null): void {
  jwtDaysProvider = provider;
}

/** Register the pg-boss failed-job-count source, queried at scrape time. */
export function setDlqProvider(provider: () => Promise<number | null>): void {
  dlqProvider = provider;
}

let defaultMetricsEnabled = false;

/**
 * Turn on process/runtime metrics (memory, CPU, event-loop lag, GC, handles).
 * Called lazily by the metrics server so test imports never start the GC
 * observer / event-loop monitor timers that collectDefaultMetrics installs.
 */
export function enableDefaultMetrics(): void {
  if (defaultMetricsEnabled) return;
  collectDefaultMetrics({ register: promRegistry });
  defaultMetricsEnabled = true;
}

/** Render the Prometheus text exposition for a scrape. */
export function renderMetrics(): Promise<string> {
  return promRegistry.metrics();
}

/** Content-Type for the exposition (includes the format version). */
export function metricsContentType(): string {
  return promRegistry.contentType;
}

/** Reset every counter/gauge/histogram. Prod never calls this; one unit test does. */
export function resetPromMetrics(): void {
  promRegistry.resetMetrics();
}
