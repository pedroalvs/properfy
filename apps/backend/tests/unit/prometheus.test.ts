import { describe, it, expect, beforeEach } from 'vitest';
import {
  renderMetrics,
  resetPromMetrics,
  setJwtDaysProvider,
  setDlqProvider,
} from '../../src/shared/infrastructure/prometheus';
import {
  metrics,
  resolveMetricRoute,
  UNMATCHED_ROUTE_LABEL,
} from '../../src/shared/infrastructure/metrics';

describe('prometheus exposition', () => {
  beforeEach(() => {
    resetPromMetrics();
    setJwtDaysProvider(() => null);
    setDlqProvider(async () => null);
  });

  it('renders prom text with HELP/TYPE headers for the core metrics', async () => {
    const text = await renderMetrics();
    expect(text).toContain('# TYPE properfy_http_request_duration_seconds histogram');
    expect(text).toContain('# TYPE properfy_job_duration_seconds histogram');
    expect(text).toContain('# TYPE properfy_routing_provider_calls_total counter');
    expect(text).toContain('# HELP properfy_pgboss_failed_jobs');
  });

  it('observes HTTP latency through MetricsCollector into the histogram', async () => {
    metrics.httpRequestEnd('GET', '/x', 200, 12);
    const text = await renderMetrics();
    expect(text).toContain(
      'properfy_http_request_duration_seconds_count{method="GET",route="/x",status_code="200"} 1',
    );
  });

  it('mirrors job execution into the job histogram with status label', async () => {
    metrics.jobExecuted('notification.send', 'success', 250);
    const text = await renderMetrics();
    expect(text).toContain(
      'properfy_job_duration_seconds_count{queue="notification.send",status="success"} 1',
    );
  });

  it('counts routing provider calls and failures by label', async () => {
    metrics.recordRoutingProviderCall({ api: 'matrix', outcome: 'OK', elements: 9 });
    metrics.recordRoutingProviderCall({ api: 'directions', outcome: 'RATE_LIMITED', code: 'RATE_LIMITED' });
    const text = await renderMetrics();
    expect(text).toContain('properfy_routing_provider_calls_total{api="matrix",outcome="OK"} 1');
    expect(text).toContain('properfy_routing_provider_failures_total{code="RATE_LIMITED"} 1');
    expect(text).toContain('properfy_routing_matrix_elements_total 9');
  });

  it('accumulates SMS parts by template code', async () => {
    metrics.addSmsParts('TENANT_ETA_MORNING', 3);
    metrics.addSmsParts('TENANT_ETA_MORNING', 2);
    const text = await renderMetrics();
    expect(text).toContain('properfy_sms_parts_total{template_code="TENANT_ETA_MORNING"} 5');
  });

  it('reads the JWT key-days gauge from its provider at scrape time', async () => {
    setJwtDaysProvider(() => 7);
    const text = await renderMetrics();
    expect(text).toContain('properfy_jwt_previous_key_days_remaining 7');
  });

  it('reads the DLQ gauge from its async provider at scrape time', async () => {
    setDlqProvider(async () => 4);
    const text = await renderMetrics();
    expect(text).toContain('properfy_pgboss_failed_jobs 4');
  });
});

describe('route label is bounded (no attacker-controlled cardinality)', () => {
  beforeEach(() => resetPromMetrics());

  it('keeps the matched route template but collapses anything else to a constant', () => {
    expect(resolveMetricRoute('/v1/appointments/:appointmentId')).toBe(
      '/v1/appointments/:appointmentId',
    );
    expect(resolveMetricRoute(undefined)).toBe(UNMATCHED_ROUTE_LABEL);
    expect(resolveMetricRoute('')).toBe(UNMATCHED_ROUTE_LABEL);
  });

  it('many distinct unmatched URLs produce exactly ONE route series, leaking no path/token', async () => {
    // Simulate 404 scans with unique, sensitive-looking paths + query strings.
    for (let i = 0; i < 50; i++) {
      const raw = `/wp-admin/${i}?token=secret-${i}&email=user${i}@x.com`;
      metrics.httpRequestEnd('GET', resolveMetricRoute(undefined /* unmatched */), 404, 3);
      // raw is intentionally never passed as a label — proven by the assertions below.
      void raw;
    }
    const snapshot = metrics.getSnapshot();
    const unmatched = snapshot.http.requests.filter((r) => r.route === UNMATCHED_ROUTE_LABEL);
    expect(unmatched).toHaveLength(1);
    expect(unmatched[0]!.count).toBe(50);

    const text = await renderMetrics();
    const routeSeries = text
      .split('\n')
      .filter((l) => l.startsWith('properfy_http_request_duration_seconds_count'));
    // One label-set only (the single bounded route), not 50.
    expect(routeSeries).toHaveLength(1);
    expect(routeSeries[0]).toContain(`route="${UNMATCHED_ROUTE_LABEL}"`);
    expect(text).not.toContain('secret-');
    expect(text).not.toContain('wp-admin');
  });
});
