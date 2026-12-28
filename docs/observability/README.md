# Observability — Grafana dashboards & alerts

Backend metrics are scraped by **Fly's managed Prometheus** from the private
`/metrics/prometheus` endpoint (port `9091`, declared via `[[metrics]]` in each
`fly.*.toml`; see `apps/backend/CLAUDE.md` §11). Grafana is Fly's hosted
instance at **`https://fly-metrics.net`** — there is no Grafana to deploy, you
only import the artifacts in this folder.

Traces (OpenTelemetry) go to a separate backend (Grafana Cloud Tempo
recommended) and are **not** part of these dashboards; logs carry `trace_id`/
`span_id` so you can pivot log → trace there.

> For the full operator walkthrough — verifying the scrape, importing this
> dashboard, creating the alerts, and enabling tracing per environment — see
> **`docs/runbooks/observability-grafana.md`**.

## Files

| File | What it is | How to apply |
|---|---|---|
| `grafana-dashboard.json` | Application dashboard — the `properfy_*` app signals (HTTP, jobs, domain, runtime) | Import in Grafana (below) |
| `grafana-machines-dashboard.json` | Machine dashboard — Fly's built-in **`fly_*`** host metrics (CPU, load, memory, network per machine) | Import in Grafana (below) |
| `prometheus-alerts.yml` | Alert rules (expr / for / severity) as portable Prometheus rules | Recreate as Grafana-managed alerts (below) |

> **App vs. machine metrics.** `properfy_*` metrics come from the backend's own
> exposition (port 9091); `fly_*` metrics are published by Fly about the VM itself
> and need no instrumentation. Both land in the same Prometheus, so both dashboards
> use the same `prometheus_on_fly` datasource and `app` variable. The machine
> dashboard's `fly_*` metric names follow Fly's current reference — if a panel
> reads empty, confirm the name in Explore (type `fly_`) and adjust.

## Import the dashboard

1. `fly-metrics.net` → your org → **Dashboards → New → Import**.
2. Upload `grafana-dashboard.json` (or paste its contents). It's pinned to the
   Fly-managed Prometheus datasource (`uid: prometheus_on_fly`), so there's no
   datasource prompt — it imports in one click. (If your org's Prometheus has a
   different uid, repoint the panels' datasource after import.)
3. The dashboard has an **`app`** variable — select `properfy-api` (prod),
   `properfy-api-staging`, or `properfy-api-dev`. Every panel is scoped to it.

## Create the alerts

Fly's managed Prometheus does not ingest your own alerting rules, so alerts are
**Grafana-managed**. `prometheus-alerts.yml` is the source of truth for each
rule's PromQL, `for:` duration and severity; recreate each as a Grafana alert
rule (**Alerting → Alert rules → New**, Prometheus datasource, paste the
`expr`, set *Pending period* = the `for:`, add the labels/annotations) and point
it at your contact point (email/Slack). The YAML is intentionally also valid for
a self-hosted Prometheus if one is ever added.

## Multi-machine correctness (read before editing queries)

Prod runs **2 machines** and metrics are **per-instance**; Fly labels every
series with `app`, `instance` and `region`. Two rules keep the maths honest:

- **Counters reset on deploy / restart.** Always wrap them in `rate()` /
  `increase()` and aggregate with `sum` — never read a raw `_total`.
- **Some gauges read shared state, so every instance reports the _same_ value.**
  `properfy_pgboss_failed_jobs` (queries the shared `pgboss.job` table),
  `properfy_geocoding_failed_properties` (shared DB) and
  `properfy_jwt_previous_key_days_remaining` (same key material) must be
  aggregated with **`max by (app)`** (or `min` for the JWT countdown) — **never
  `sum`**, which would multiply the real value by the machine count. Per-request
  gauges like `properfy_http_active_requests` are genuinely per-instance and
  `sum` is correct there.

## Metric reference

All metrics are prefixed `properfy_` and defined in
`apps/backend/src/shared/infrastructure/prometheus.ts`. HTTP and job latency are
**histograms** (`_bucket`/`_count`/`_sum`), so use `histogram_quantile(…)` for
p50/p95/p99; everything else is a counter (`_total`) or a gauge.

| Metric | Type | Labels |
|---|---|---|
| `properfy_http_request_duration_seconds` | histogram | `method`, `route`, `status_code` |
| `properfy_http_active_requests` | gauge | — |
| `properfy_job_duration_seconds` | histogram | `queue`, `status` |
| `properfy_routing_provider_calls_total` | counter | `api`, `outcome` |
| `properfy_routing_provider_failures_total` | counter | `code` |
| `properfy_routing_matrix_elements_total` | counter | — |
| `properfy_day_plans_approximate_total` | counter | `reason` |
| `properfy_sms_parts_total` | counter | `template_code` |
| `properfy_tenant_eta_notices_total` | counter | `kind`, `channel` |
| `properfy_notification_handler_errors_total` | counter | — |
| `properfy_notification_agency_forward_failed_total` | counter | — |
| `properfy_notification_missing_variables_total` | counter | — |
| `properfy_geocoding_failed_properties` | gauge (shared) | — |
| `properfy_jwt_previous_key_days_remaining` | gauge (shared) | — |
| `properfy_pgboss_failed_jobs` | gauge (shared) | — |
| `process_*`, `nodejs_*` | default | `instance` |

The `route` label is always the matched Fastify template (e.g.
`/v1/appointments/:appointmentId`) or `__unmatched__` — never a raw URL, so it
is safe to group by and never leaks a path token (see `apps/backend/CLAUDE.md`
§11).
