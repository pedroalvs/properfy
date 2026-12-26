import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SERVICE_NAME,
  UNMATCHED_ROUTE_LABEL,
  initTracing,
  isTracingEnabled,
  redactSpanDiagnostics,
  sanitizeSpanUrlAttributes,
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

  describe('sanitizeSpanUrlAttributes (no secret reaches the trace backend)', () => {
    const PORTAL_TOKEN = 'ptkn_SECRET_abcdefghijklmnop';
    const WEBHOOK_TOKEN = 'whtkn_SECRET_0123456789';

    it('replaces a portal path token with the matched route template', () => {
      const attributes: Record<string, unknown> = {
        'url.path': `/v1/rental-tenant-portal/${PORTAL_TOKEN}/confirm-appointment`,
        'http.route': '/v1/rental-tenant-portal/:token/confirm-appointment',
        'http.request.method': 'POST',
      };
      sanitizeSpanUrlAttributes(attributes);
      expect(attributes['url.path']).toBe('/v1/rental-tenant-portal/:token/confirm-appointment');
      // The exported span carries no attribute value containing the token.
      for (const value of Object.values(attributes)) {
        expect(String(value)).not.toContain(PORTAL_TOKEN);
      }
    });

    it('drops the query string (webhook bearer token) outright', () => {
      const attributes: Record<string, unknown> = {
        'url.path': '/v1/webhooks/mobilemessage',
        'url.query': `token=${WEBHOOK_TOKEN}`,
        'http.route': '/v1/webhooks/mobilemessage',
      };
      sanitizeSpanUrlAttributes(attributes);
      expect(attributes['url.query']).toBeUndefined();
      for (const value of Object.values(attributes)) {
        expect(String(value)).not.toContain(WEBHOOK_TOKEN);
      }
    });

    it('collapses a raw URL with no matched route to __unmatched__', () => {
      const attributes: Record<string, unknown> = {
        'url.full': `https://api.example/v1/rental-tenant-portal/${PORTAL_TOKEN}/typo?x=${WEBHOOK_TOKEN}`,
        'url.path': `/v1/rental-tenant-portal/${PORTAL_TOKEN}/typo`,
      };
      sanitizeSpanUrlAttributes(attributes);
      expect(attributes['url.full']).toBe(UNMATCHED_ROUTE_LABEL);
      expect(attributes['url.path']).toBe(UNMATCHED_ROUTE_LABEL);
      for (const value of Object.values(attributes)) {
        expect(String(value)).not.toContain(PORTAL_TOKEN);
        expect(String(value)).not.toContain(WEBHOOK_TOKEN);
      }
    });

    it('leaves non-URL attributes untouched', () => {
      const attributes: Record<string, unknown> = {
        'http.response.status_code': 200,
        'db.system': 'postgresql',
      };
      sanitizeSpanUrlAttributes(attributes);
      expect(attributes).toEqual({
        'http.response.status_code': 200,
        'db.system': 'postgresql',
      });
    });
  });

  describe('redactSpanDiagnostics (no secret in exceptions/status)', () => {
    const SECRET = 'ptkn_SECRET_abcdefghijklmnop';

    it('drops exception message + stacktrace but keeps the type', () => {
      const span = {
        attributes: {},
        events: [
          {
            name: 'exception',
            attributes: {
              'exception.type': 'ValidationError',
              'exception.message': `portal token ${SECRET} is invalid`,
              'exception.stacktrace': `Error: ${SECRET}\n  at handler (/app/x.js:1:1)`,
              'exception.escaped': false,
            },
          },
        ],
      };
      redactSpanDiagnostics(span);
      const attrs = span.events[0].attributes;
      expect(attrs['exception.type']).toBe('ValidationError');
      expect(attrs['exception.escaped']).toBe(false);
      expect(attrs['exception.message']).toBeUndefined();
      expect(attrs['exception.stacktrace']).toBeUndefined();
      for (const value of Object.values(attrs)) {
        expect(String(value)).not.toContain(SECRET);
      }
    });

    it('clears the status message', () => {
      const span = {
        attributes: {},
        status: { code: 2, message: `DB error near ${SECRET}` },
      };
      redactSpanDiagnostics(span);
      expect(span.status.message).toBe('');
    });

    it('is a no-op for a span with no events or status', () => {
      const span = { attributes: { 'db.system': 'postgresql' } };
      expect(() => redactSpanDiagnostics(span)).not.toThrow();
      expect(span.attributes).toEqual({ 'db.system': 'postgresql' });
    });
  });
});
