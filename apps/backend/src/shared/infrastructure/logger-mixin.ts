import { trace, isSpanContextValid } from '@opentelemetry/api';
import { getRequestContext } from './request-context';

/**
 * pino `mixin`: stamps every log line emitted inside a request's or job's
 * AsyncLocalStorage context with `request_id` (and `tenant_id` / `user_id` when
 * known), plus `trace_id` / `span_id` when an OpenTelemetry span is active.
 * Workers wrap each job in `runWithRequestContext`, but nothing fed that
 * context back into the logger, so worker log lines carried no `request_id`.
 * A mixin fixes it once for every code path — HTTP and workers alike — instead
 * of threading a `requestId` argument through every handler signature.
 *
 * `trace_id`/`span_id` come from the ambient active span (`@opentelemetry/api`
 * is a lightweight facade that is a no-op until the SDK starts — see `otel.ts`),
 * so logs correlate with traces without any handler passing a span around. When
 * tracing is disabled there is no active span and the fields are simply absent.
 *
 * Field names are snake_case to match the observability convention
 * (`apps/backend/CLAUDE.md §11`). Returns `{}` outside any context and with no
 * active span, so unwrapped logs are unchanged.
 */
export function requestContextMixin(): Record<string, string> {
  const fields: Record<string, string> = {};
  const ctx = getRequestContext();
  if (ctx) {
    fields.request_id = ctx.requestId;
    if (ctx.tenantId) fields.tenant_id = ctx.tenantId;
    if (ctx.userId) fields.user_id = ctx.userId;
  }
  // A non-recording span carries an all-zero context; isSpanContextValid rejects
  // it, so we never stamp a meaningless trace_id when tracing is off.
  const spanContext = trace.getActiveSpan()?.spanContext();
  if (spanContext && isSpanContextValid(spanContext)) {
    fields.trace_id = spanContext.traceId;
    fields.span_id = spanContext.spanId;
  }
  return fields;
}
