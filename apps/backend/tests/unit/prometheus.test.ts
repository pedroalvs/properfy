import { describe, it, expect, beforeEach } from 'vitest';
import {
  renderMetrics,
  resetPromMetrics,
  setJwtDaysProvider,
  setDlqProvider,
} from '../../src/shared/infrastructure/prometheus';
import { metrics } from '../../src/shared/infrastructure/metrics';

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
