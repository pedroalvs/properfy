import { describe, it, expect, afterEach } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { startMetricsServer, DEFAULT_METRICS_PATH } from '../../src/shared/infrastructure/metrics-server';

describe('private metrics server', () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
  });

  function startOnEphemeralPort(): Promise<string> {
    return new Promise((resolve) => {
      server = startMetricsServer({ port: 0, host: '127.0.0.1' });
      server.on('listening', () => {
        const { port } = server!.address() as AddressInfo;
        resolve(`http://127.0.0.1:${port}`);
      });
    });
  }

  it('serves the exposition on the metrics path with the prom content-type', async () => {
    const base = await startOnEphemeralPort();
    const res = await fetch(`${base}${DEFAULT_METRICS_PATH}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    const body = await res.text();
    expect(body).toContain('properfy_http_request_duration_seconds');
    // Default process metrics are enabled by the server.
    expect(body).toContain('process_cpu_seconds_total');
  });

  it('404s any other path', async () => {
    const base = await startOnEphemeralPort();
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(404);
  });

  it('404s a non-GET method on the metrics path', async () => {
    const base = await startOnEphemeralPort();
    const res = await fetch(`${base}${DEFAULT_METRICS_PATH}`, { method: 'POST' });
    expect(res.status).toBe(404);
  });
});
