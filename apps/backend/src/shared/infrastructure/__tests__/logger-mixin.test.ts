import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest';
import pino from 'pino';
import {
  context,
  ROOT_CONTEXT,
  TraceFlags,
  trace,
  type Context,
  type ContextManager,
} from '@opentelemetry/api';
import { requestContextMixin } from '../logger-mixin';
import { runWithRequestContext } from '../request-context';
import { ExpireTokensWorker } from '../../../modules/rental-tenant-portal/infrastructure/workers/expire-tokens.worker';

describe('requestContextMixin (WI-B7 / #506)', () => {
  it('returns request_id (and tenant_id/user_id) inside a request context', () => {
    const fields = runWithRequestContext(
      { requestId: 'r1', tenantId: 't1', userId: 'u1' },
      () => requestContextMixin(),
    );
    expect(fields).toEqual({ request_id: 'r1', tenant_id: 't1', user_id: 'u1' });
  });

  it('returns only request_id when tenant/user are absent', () => {
    const fields = runWithRequestContext({ requestId: 'r2' }, () => requestContextMixin());
    expect(fields).toEqual({ request_id: 'r2' });
  });

  it('returns {} outside any request context', () => {
    expect(requestContextMixin()).toEqual({});
  });
});

describe('worker logs carry request_id via the mixin (WI-B7 / #506)', () => {
  it('stamps request_id on an ExpireTokensWorker log line running under the ALS context', async () => {
    const lines: string[] = [];
    const stream = { write: (chunk: string) => { lines.push(chunk); } };
    const logger = pino({ mixin: requestContextMixin }, stream);

    const tokenRepo = { expireActiveTokens: vi.fn().mockResolvedValue(2) };
    const worker = new ExpireTokensWorker(tokenRepo as any, logger as any);

    await runWithRequestContext({ requestId: 'job-req-1' }, () => worker.execute());

    const parsed = lines.map((l) => JSON.parse(l));
    const workerLine = parsed.find((l) => l.msg === 'Expired portal tokens');
    expect(workerLine).toBeDefined();
    // This is the assertion that fails if the mixin is ever removed.
    expect(workerLine.request_id).toBe('job-req-1');
    expect(workerLine.expiredCount).toBe(2);
  });
});

const TRACE_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SPAN_ID = 'bbbbbbbbbbbbbbbb';

/**
 * A minimal synchronous ContextManager. The OTel API's default manager never
 * propagates, so `context.with(setSpan(...))` would not reach getActiveSpan().
 * This one sets/restores a single active context around a synchronous callback —
 * enough to exercise the mixin, with no dependency on context-async-hooks.
 */
class SyncContextManager implements ContextManager {
  private _active: Context = ROOT_CONTEXT;

  active(): Context {
    return this._active;
  }

  with<A extends unknown[], F extends (...args: A) => ReturnType<F>>(
    ctx: Context,
    fn: F,
    thisArg?: ThisParameterType<F>,
    ...args: A
  ): ReturnType<F> {
    const previous = this._active;
    this._active = ctx;
    try {
      return fn.call(thisArg, ...args);
    } finally {
      this._active = previous;
    }
  }

  bind<T>(_ctx: Context, target: T): T {
    return target;
  }

  enable(): this {
    return this;
  }

  disable(): this {
    this._active = ROOT_CONTEXT;
    return this;
  }
}

function withActiveSpan<T>(
  spanContext: { traceId: string; spanId: string; traceFlags: number },
  fn: () => T,
): T {
  const span = trace.wrapSpanContext(spanContext);
  return context.with(trace.setSpan(context.active(), span), fn);
}

describe('requestContextMixin trace correlation (PR-2 OTel)', () => {
  beforeAll(() => {
    context.setGlobalContextManager(new SyncContextManager());
  });

  afterAll(() => {
    context.disable();
  });

  it('stamps trace_id / span_id from a valid active span', () => {
    const fields = withActiveSpan(
      { traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: TraceFlags.SAMPLED },
      () => requestContextMixin(),
    );
    expect(fields.trace_id).toBe(TRACE_ID);
    expect(fields.span_id).toBe(SPAN_ID);
  });

  it('correlates request context AND trace when both are present', () => {
    const fields = runWithRequestContext({ requestId: 'req-2' }, () =>
      withActiveSpan(
        { traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: TraceFlags.SAMPLED },
        () => requestContextMixin(),
      ),
    );
    expect(fields).toMatchObject({
      request_id: 'req-2',
      trace_id: TRACE_ID,
      span_id: SPAN_ID,
    });
  });

  it('ignores an invalid (all-zero) span context', () => {
    const fields = withActiveSpan(
      {
        traceId: '00000000000000000000000000000000',
        spanId: '0000000000000000',
        traceFlags: TraceFlags.NONE,
      },
      () => requestContextMixin(),
    );
    expect(fields.trace_id).toBeUndefined();
    expect(fields.span_id).toBeUndefined();
  });
});
