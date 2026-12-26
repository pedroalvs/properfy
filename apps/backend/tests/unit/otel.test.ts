import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SERVICE_NAME,
  initTracing,
  isTracingEnabled,
  shutdownTracing,
} from '../../src/shared/infrastructure/otel';

const ENDPOINT = 'OTEL_EXPORTER_OTLP_ENDPOINT';

describe('otel tracing bootstrap', () => {
  afterEach(async () => {
    // Always stop any SDK a test started and clear the switch, so files stay
    // independent and no exporter timer leaks between tests.
    await shutdownTracing();
    delete process.env[ENDPOINT];
  });

  describe('isTracingEnabled', () => {
    it('is false when OTEL_EXPORTER_OTLP_ENDPOINT is unset', () => {
      delete process.env[ENDPOINT];
      expect(isTracingEnabled()).toBe(false);
    });

    it('is true when OTEL_EXPORTER_OTLP_ENDPOINT is set', () => {
      process.env[ENDPOINT] = 'http://localhost:4318/v1/traces';
      expect(isTracingEnabled()).toBe(true);
    });
  });

  describe('initTracing', () => {
    it('is a no-op (returns false) when tracing is disabled', () => {
      delete process.env[ENDPOINT];
      expect(initTracing()).toBe(false);
    });

    it('starts the SDK (returns true) when enabled, and is idempotent', () => {
      process.env[ENDPOINT] = 'http://localhost:4318/v1/traces';
      expect(initTracing()).toBe(true);
      // A second call must not start a second SDK.
      expect(initTracing()).toBe(false);
    });
  });

  describe('shutdownTracing', () => {
    it('resolves when nothing was started', async () => {
      delete process.env[ENDPOINT];
      await expect(shutdownTracing()).resolves.toBeUndefined();
    });

    it('stops a started SDK and allows a fresh start afterwards', async () => {
      process.env[ENDPOINT] = 'http://localhost:4318/v1/traces';
      expect(initTracing()).toBe(true);
      await shutdownTracing();
      // After shutdown the switch is still on, so a new start succeeds.
      expect(initTracing()).toBe(true);
    });
  });

  it('exposes the service name used as the trace resource', () => {
    expect(DEFAULT_SERVICE_NAME).toBe('properfy-api');
  });
});
