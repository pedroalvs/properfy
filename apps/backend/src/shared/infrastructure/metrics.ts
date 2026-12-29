import {
  httpRequestDuration,
  httpActiveRequests,
  jobDuration,
  routingProviderCalls,
  routingProviderFailures,
  routingMatrixElements as promRoutingMatrixElements,
  dayPlansApproximate,
  smsParts,
  tenantEtaNotices,
  notificationHandlerErrors,
  notificationAgencyForwardFailed,
  notificationMissingVariables,
  geocodingFailedProperties,
  setJwtDaysProvider,
  resetPromMetrics,
} from './prometheus';

const startTime = Date.now();

/**
 * Label used for requests that matched no route (404s, probes, scanners).
 * Raw request URLs are attacker-controlled and unbounded, so they must NEVER
 * become a metric label value — doing so explodes time-series cardinality
 * (one histogram per distinct URL → memory blow-up) and leaks path/query data
 * into telemetry. We only ever label with the matched route TEMPLATE.
 */
export const UNMATCHED_ROUTE_LABEL = '__unmatched__';

/**
 * Resolve the bounded `route` metric label from Fastify's matched route template
 * (`request.routeOptions.url`, e.g. `/v1/appointments/:appointmentId`). Any
 * unmatched request collapses to {@link UNMATCHED_ROUTE_LABEL} — never the raw URL.
 */
export function resolveMetricRoute(routeTemplate: string | undefined): string {
  return routeTemplate && routeTemplate.length > 0 ? routeTemplate : UNMATCHED_ROUTE_LABEL;
}

interface HttpMetricKey {
  method: string;
  route: string;
  statusCode: number;
}

interface JobMetricKey {
  queue: string;
  status: 'success' | 'failure';
}

interface DurationBucket {
  count: number;
  totalMs: number;
  minMs: number;
  maxMs: number;
}

function serializeHttpKey(key: HttpMetricKey): string {
  return `${key.method}|${key.route}|${key.statusCode}`;
}

function serializeJobKey(key: JobMetricKey): string {
  return `${key.queue}|${key.status}`;
}

function serializeDurationKey(method: string, route: string): string {
  return `${method}|${route}`;
}

function serializeJobDurationKey(queue: string): string {
  return queue;
}

function newDurationBucket(): DurationBucket {
  return { count: 0, totalMs: 0, minMs: Infinity, maxMs: 0 };
}

function recordDuration(bucket: DurationBucket, durationMs: number): void {
  bucket.count += 1;
  bucket.totalMs += durationMs;
  if (durationMs < bucket.minMs) bucket.minMs = durationMs;
  if (durationMs > bucket.maxMs) bucket.maxMs = durationMs;
}

export class MetricsCollector {
  private httpRequestCounts = new Map<string, number>();
  private httpDurations = new Map<string, DurationBucket>();
  private activeRequests = 0;
  private jobCounts = new Map<string, number>();
  private jobDurations = new Map<string, DurationBucket>();
  private jwtPreviousKeyDaysRemaining: number | null = null;
  private jwtGaugeProvider: (() => number | null) | null = null;
  private geocodingFailedCount = 0;
  private notificationHandlerErrorCount = 0;
  private agencyForwardFailedCount = 0;
  private notificationMissingVariableCount = 0;
  private routingProviderCalls = new Map<string, number>();
  private routingMatrixElements = 0;
  private routingProviderFailuresByCode = new Map<string, number>();
  private dayPlansApproximateTotal = new Map<string, number>();
  private smsPartsByTemplate = new Map<string, number>();
  private tenantEtaNoticeCounts = new Map<string, number>();

  /** Register a function that returns the current JWT previous key days remaining. Called on each snapshot. */
  setJwtGaugeProvider(provider: () => number | null): void {
    this.jwtGaugeProvider = provider;
    setJwtDaysProvider(provider);
  }

  /** Update the cached count of properties in FAILED geocoding status. */
  setGeocodingFailedCount(count: number): void {
    this.geocodingFailedCount = count;
    geocodingFailedProperties.set(count);
  }

  /** Increment the notification handler error counter. */
  incrementNotificationHandlerErrorCount(): void {
    this.notificationHandlerErrorCount += 1;
    notificationHandlerErrors.inc();
  }

  /**
   * A rental-tenant message was withheld by the agency switch AND the mirror to the
   * agency could not be delivered — so nobody was told about the inspection.
   *
   * Its own counter rather than the shared handler-error one because this is the single
   * failure mode that breaks the feature's guarantee, and it needs to be alertable
   * without being drowned in unrelated handler noise.
   */
  incrementAgencyForwardFailedCount(): void {
    this.agencyForwardFailedCount += 1;
    notificationAgencyForwardFailed.inc();
  }

  /** Increment the count of missing template variable occurrences. */
  incrementMissingVariableCount(count: number = 1): void {
    this.notificationMissingVariableCount += count;
    notificationMissingVariables.inc(count);
  }

  /**
   * Record one Mapbox routing provider call. `outcome` is 'OK' for a success or
   * the failure's RoutingProviderError code; on a non-OK outcome the same code is
   * also accumulated in the per-code failure counter (L-F04-09). `elements` is the
   * Matrix element count (n²) for a matrix call; omitted/0 for directions.
   */
  recordRoutingProviderCall(entry: {
    api: 'matrix' | 'directions';
    outcome: string;
    elements?: number;
    code?: string;
  }): void {
    const key = `${entry.api}|${entry.outcome}`;
    this.routingProviderCalls.set(key, (this.routingProviderCalls.get(key) ?? 0) + 1);
    routingProviderCalls.inc({ api: entry.api, outcome: entry.outcome });
    if (entry.elements && entry.elements > 0) {
      this.routingMatrixElements += entry.elements;
      promRoutingMatrixElements.inc(entry.elements);
    }
    if (entry.outcome !== 'OK') {
      const code = entry.code ?? entry.outcome;
      this.routingProviderFailuresByCode.set(
        code,
        (this.routingProviderFailuresByCode.get(code) ?? 0) + 1,
      );
      routingProviderFailures.inc({ code });
    }
  }

  /**
   * Count one day plan published with approximate travel times, keyed by its
   * `approximateReason` (L-F04-09). Feeds `/metrics` so persistent provider
   * failures (anything other than NO_PROVIDER) are visible without log scraping.
   */
  incrementDayPlansApproximate(reason: string): void {
    this.dayPlansApproximateTotal.set(reason, (this.dayPlansApproximateTotal.get(reason) ?? 0) + 1);
    dayPlansApproximate.inc({ reason });
  }

  /**
   * Accumulate the SMS-segment cost of a dispatched message, keyed by template
   * code (F06 L-F06-11). Per-machine, like the other counters. Feeds `/metrics`
   * so the arrival-notice SMS cost is visible without log scraping.
   */
  addSmsParts(templateCode: string, parts: number): void {
    this.smsPartsByTemplate.set(templateCode, (this.smsPartsByTemplate.get(templateCode) ?? 0) + parts);
    smsParts.inc({ template_code: templateCode }, parts);
  }

  /**
   * Count one created tenant arrival notice, keyed by kind + channel (F06-2
   * L-F06-11). Per-machine, like the other counters. Feeds `/metrics` so the
   * arrival-notice volume is visible without log scraping.
   */
  incrementTenantEtaNoticeCount(kind: string, channel: string): void {
    const key = `${kind}|${channel}`;
    this.tenantEtaNoticeCounts.set(key, (this.tenantEtaNoticeCounts.get(key) ?? 0) + 1);
    tenantEtaNotices.inc({ kind, channel });
  }

  httpRequestStart(): () => number {
    this.activeRequests += 1;
    httpActiveRequests.inc();
    const start = performance.now();
    return () => {
      const durationMs = performance.now() - start;
      return durationMs;
    };
  }

  httpRequestEnd(
    method: string,
    route: string,
    statusCode: number,
    durationMs: number,
  ): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    httpActiveRequests.dec();
    httpRequestDuration.observe(
      { method, route, status_code: statusCode },
      durationMs / 1000,
    );

    // Increment request count
    const countKey = serializeHttpKey({ method, route, statusCode });
    this.httpRequestCounts.set(
      countKey,
      (this.httpRequestCounts.get(countKey) ?? 0) + 1,
    );

    // Record duration
    const durationKey = serializeDurationKey(method, route);
    if (!this.httpDurations.has(durationKey)) {
      this.httpDurations.set(durationKey, newDurationBucket());
    }
    recordDuration(this.httpDurations.get(durationKey)!, durationMs);
  }

  jobExecuted(queue: string, status: 'success' | 'failure', durationMs: number): void {
    jobDuration.observe({ queue, status }, durationMs / 1000);

    // Increment job count
    const countKey = serializeJobKey({ queue, status });
    this.jobCounts.set(countKey, (this.jobCounts.get(countKey) ?? 0) + 1);

    // Record job duration
    const durationKey = serializeJobDurationKey(queue);
    if (!this.jobDurations.has(durationKey)) {
      this.jobDurations.set(durationKey, newDurationBucket());
    }
    recordDuration(this.jobDurations.get(durationKey)!, durationMs);
  }

  reset(): void {
    resetPromMetrics();
    this.httpRequestCounts.clear();
    this.httpDurations.clear();
    this.activeRequests = 0;
    this.jobCounts.clear();
    this.jobDurations.clear();
    this.notificationHandlerErrorCount = 0;
    this.agencyForwardFailedCount = 0;
    this.notificationMissingVariableCount = 0;
    this.routingProviderCalls.clear();
    this.routingMatrixElements = 0;
    this.routingProviderFailuresByCode.clear();
    this.dayPlansApproximateTotal.clear();
    this.smsPartsByTemplate.clear();
    this.tenantEtaNoticeCounts.clear();
  }

  getSnapshot(): MetricsSnapshot {
    const httpRequests: HttpRequestMetric[] = [];
    for (const [key, count] of this.httpRequestCounts) {
      const [method, route, statusCode] = key.split('|');
      httpRequests.push({
        method: method!,
        route: route!,
        statusCode: Number(statusCode),
        count,
      });
    }

    const httpDurations: HttpDurationMetric[] = [];
    for (const [key, bucket] of this.httpDurations) {
      const [method, route] = key.split('|');
      httpDurations.push({
        method: method!,
        route: route!,
        count: bucket.count,
        totalMs: Math.round(bucket.totalMs * 100) / 100,
        avgMs: Math.round((bucket.totalMs / bucket.count) * 100) / 100,
        minMs: bucket.minMs === Infinity ? 0 : Math.round(bucket.minMs * 100) / 100,
        maxMs: Math.round(bucket.maxMs * 100) / 100,
      });
    }

    const jobs: JobMetric[] = [];
    for (const [key, count] of this.jobCounts) {
      const [queue, status] = key.split('|');
      jobs.push({
        queue: queue!,
        status: status as 'success' | 'failure',
        count,
      });
    }

    const jobDurations: JobDurationMetric[] = [];
    for (const [key, bucket] of this.jobDurations) {
      jobDurations.push({
        queue: key,
        count: bucket.count,
        totalMs: Math.round(bucket.totalMs * 100) / 100,
        avgMs: Math.round((bucket.totalMs / bucket.count) * 100) / 100,
        minMs: bucket.minMs === Infinity ? 0 : Math.round(bucket.minMs * 100) / 100,
        maxMs: Math.round(bucket.maxMs * 100) / 100,
      });
    }

    const memoryUsage = process.memoryUsage();

    return {
      uptimeMs: Date.now() - startTime,
      timestamp: new Date().toISOString(),
      process: {
        memoryRss: memoryUsage.rss,
        memoryHeapUsed: memoryUsage.heapUsed,
        memoryHeapTotal: memoryUsage.heapTotal,
        memoryExternal: memoryUsage.external,
      },
      http: {
        activeRequests: this.activeRequests,
        requests: httpRequests,
        durations: httpDurations,
      },
      jobs: {
        executions: jobs,
        durations: jobDurations,
      },
      jwt: {
        previousKeyDaysRemaining: this.jwtGaugeProvider ? this.jwtGaugeProvider() : this.jwtPreviousKeyDaysRemaining,
      },
      geocoding: {
        failedCount: this.geocodingFailedCount,
      },
      notification: {
        handlerErrorCount: this.notificationHandlerErrorCount,
        agencyForwardFailedCount: this.agencyForwardFailedCount,
        missingVariableCount: this.notificationMissingVariableCount,
        smsPartsByTemplate: Object.fromEntries(this.smsPartsByTemplate),
        tenantEtaNoticeCounts: Object.fromEntries(this.tenantEtaNoticeCounts),
      },
      routing: {
        providerCalls: Array.from(this.routingProviderCalls, ([key, count]) => {
          const [api, outcome] = key.split('|');
          return { api: api!, outcome: outcome!, count };
        }),
        matrixElements: this.routingMatrixElements,
        providerFailuresByCode: Object.fromEntries(this.routingProviderFailuresByCode),
        dayPlansApproximateTotal: Object.fromEntries(this.dayPlansApproximateTotal),
      },
    };
  }
}

export interface HttpRequestMetric {
  method: string;
  route: string;
  statusCode: number;
  count: number;
}

export interface HttpDurationMetric {
  method: string;
  route: string;
  count: number;
  totalMs: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
}

export interface JobMetric {
  queue: string;
  status: 'success' | 'failure';
  count: number;
}

export interface JobDurationMetric {
  queue: string;
  count: number;
  totalMs: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
}

export interface MetricsSnapshot {
  uptimeMs: number;
  timestamp: string;
  process: {
    memoryRss: number;
    memoryHeapUsed: number;
    memoryHeapTotal: number;
    memoryExternal: number;
  };
  http: {
    activeRequests: number;
    requests: HttpRequestMetric[];
    durations: HttpDurationMetric[];
  };
  jobs: {
    executions: JobMetric[];
    durations: JobDurationMetric[];
  };
  jwt?: {
    previousKeyDaysRemaining: number | null;
  };
  geocoding?: {
    failedCount: number;
  };
  notification?: {
    handlerErrorCount: number;
    /** Withheld from the tenant AND not mirrored to the agency — nobody was told. */
    agencyForwardFailedCount: number;
    missingVariableCount: number;
    /** Dispatched SMS segments, keyed by template code (F06 L-F06-11). */
    smsPartsByTemplate: Record<string, number>;
    /** Created tenant arrival notices, keyed by `{kind}|{channel}` (F06-2 L-F06-11). */
    tenantEtaNoticeCounts: Record<string, number>;
  };
  routing?: {
    providerCalls: Array<{ api: string; outcome: string; count: number }>;
    matrixElements: number;
    /** Per-RoutingProviderError-code failure counts (L-F04-09). */
    providerFailuresByCode: Record<string, number>;
    /** Day plans published approximate, keyed by approximateReason (L-F04-09, F04-2). */
    dayPlansApproximateTotal: Record<string, number>;
  };
}

export const metrics = new MetricsCollector();
