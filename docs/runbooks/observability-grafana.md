# Runbook — Observability on Fly's hosted Grafana (`fly-metrics.net`)

How to light up metrics dashboards + alerts, and (optionally) tracing, for the
Properfy backend on Fly's **managed** Prometheus + Grafana. Nothing here is
deployed from the repo — the code/config ships with the app; these are the
one-time console steps an operator does per environment.

**Prerequisites**

- The backend code with the metrics endpoint is deployed (merged to `develop`
  → DEV, promoted to `staging`/`main`). The scrape config (`[[metrics]]`, port
  `9091`) is already in every `fly.*.toml`, so a normal deploy is all that's
  needed — no per-app Fly setting to toggle.
- Fly org access to `https://fly-metrics.net` (the hosted Grafana).
- `flyctl` authenticated (`fly auth whoami`). Production actions only on
  explicit request.

**Environments**

| Env | Fly app | Region | Deployed from |
|---|---|---|---|
| dev | `properfy-api-dev` | `iad` | `develop` |
| staging | `properfy-api-staging` | `syd` | `staging` |
| prod | `properfy-api` | `syd` | `main` |

**Source artifacts** (apply these, don't hand-edit live):
`docs/observability/grafana-dashboard.json`, `docs/observability/prometheus-alerts.yml`,
`docs/observability/README.md`. Metric definitions live in
`apps/backend/src/shared/infrastructure/prometheus.ts`.

---

## 1. Confirm the scrape is working (do this first)

Fly's managed Prometheus auto-discovers the `[[metrics]]` block
(`port = 9091`, `path = '/metrics/prometheus'`) over the private 6PN network —
there is no scrape config to write. After a deploy:

1. **Check the endpoint is up inside the app** (private port, never public):
   ```bash
   fly ssh console -a properfy-api-dev -C "wget -qO- http://localhost:9091/metrics/prometheus | head -20"
   ```
   Expect Prometheus text (`# HELP properfy_… / # TYPE …`). A connection refused
   means `METRICS_PORT` is unset or the app predates the metrics code — redeploy.
2. **Check Prometheus is scraping it.** In `fly-metrics.net` → **Explore** →
   Prometheus datasource, run:
   ```promql
   up{app="properfy-api-dev"}
   ```
   Expect `1` (per machine). Then confirm app metrics exist:
   ```promql
   sum(rate(properfy_http_request_duration_seconds_count{app="properfy-api-dev"}[5m]))
   ```
   If `up` is present but `properfy_*` is empty, generate a little traffic and
   retry — counters don't appear until first increment (see Troubleshooting).

> Replace `properfy-api-dev` with `properfy-api-staging` / `properfy-api` for the
> other environments. Fly adds the `app`, `instance` and `region` labels to every
> series at scrape time — the dashboard's `app` variable uses them.

---

## 2. Import the dashboard

1. `fly-metrics.net` → your org → **Dashboards → New → Import**.
2. Upload `docs/observability/grafana-dashboard.json` (or paste its contents).
   It's pinned to the Fly-managed Prometheus datasource
   (`uid: prometheus_on_fly`, the same across the org's apps), so there is no
   datasource prompt — it imports in one click. (Only if your org's Prometheus
   uses a different uid: repoint the panels' datasource after import.)
3. Open the dashboard and set the **`App`** variable (top-left) to the
   environment you're viewing (`properfy-api`, `-staging`, or `-dev`). Every
   panel is scoped to it.
4. Sanity-check a few panels populate: *Request rate*, *Request latency
   (p50/p95/p99)*, *Resident memory*. Low-traffic panels (day-plan approximate,
   SMS parts, tenant-ETA notices, routing failures) stay empty until the first
   such event — that's expected, not a broken panel.

Re-importing after a repo change: delete the old dashboard or import with
*Overwrite*; the dashboard `uid` is `properfy-backend`.

---

## 3. Create the alerts (Grafana-managed)

Fly's managed Prometheus does not ingest custom alerting rules, so alerts are
created in Grafana. `docs/observability/prometheus-alerts.yml` is the source of
truth for each rule's `expr`, `for:` and `severity`. For each rule:

1. **Alerting → Alert rules → New alert rule.**
2. Query = the rule's `expr` (Prometheus datasource). Leave `app` unscoped so one
   rule covers all environments, or append `{app="properfy-api"}` to alert on
   prod only.
3. **Pending period** = the rule's `for:` value.
4. Add the `severity` label and the `summary`/`description` annotations from the
   YAML.
5. Point it at your contact point (email / Slack) and save.

Rules to create (all in `prometheus-alerts.yml`):

| Alert | Fires when | For |
|---|---|---|
| `HighHttp5xxRate` | 5xx share > 2% | 5m |
| `HighApiLatencyP95` | p95 latency > 1s | 10m |
| `QueueBacklogGrowing` | DLQ depth (`max by (app)`) > 10 | 10m |
| `QueueStalled` | no job completed in 15m | 15m |
| `ExternalProviderFailing` | routing failures sustained | 10m |
| `GeocodingBacklog` | FAILED geocoding (`max by (app)`) > 20 | 1h |
| `JwtPreviousKeyExpiringSoon` | previous key < 3 days (`min by (app)`) | 1h |

> **Tune `QueueStalled` per env.** In an idle DEV/STAGING overnight no job may run
> for long stretches; scope this rule to `properfy-api` (prod) or widen the window
> if it's noisy. There is no dedicated heartbeat metric.

---

## 4. (Optional) Enable tracing

Tracing is a **true no-op until `OTEL_EXPORTER_OTLP_ENDPOINT` is set** — the OTel
SDK never starts and `@fastify/otel` is never registered. To turn it on:

1. **Provision a trace backend.** Grafana Cloud Tempo free tier is the
   recommended pairing (viewable from the same Grafana). Get its **OTLP/HTTP**
   endpoint and the auth header (Basic `base64(instanceID:token)` for Grafana
   Cloud).
2. **Set the Fly secrets** on the target app (secrets, never `fly.*.toml`):
   ```bash
   fly secrets set \
     OTEL_EXPORTER_OTLP_ENDPOINT='https://otlp-gateway-<region>.grafana.net/otlp' \
     OTEL_EXPORTER_OTLP_HEADERS='Authorization=Basic <base64 instanceID:token>' \
     -a properfy-api-dev
   ```
   (Optional: `OTEL_SERVICE_NAME` to override the default `properfy-api`.)
   Setting secrets triggers a rolling restart; tracing starts on boot.
3. **Verify.** Generate a request, then:
   - in the app logs (`fly logs -a properfy-api-dev`) confirm lines now carry
     `trace_id` / `span_id`;
   - in Tempo, search recent traces for service `properfy-api` and open one —
     you should see the Fastify request span with child Prisma DB spans.
4. **Privacy check (should always hold):** span `url.path` must read as the route
   template (e.g. `/v1/rental-tenant-portal/:token/...`), never a real token;
   no `exception.message`/`status.message` free text. These are redacted at the
   exporter by construction — if you ever see a raw URL or token in a span,
   stop and treat it as an incident.

**Disable / roll back tracing:**
```bash
fly secrets unset OTEL_EXPORTER_OTLP_ENDPOINT -a properfy-api-dev
```
The next boot is a clean no-op again.

> Hygiene: when first wiring Tempo, consider rotating `MOBILE_MESSAGE_WEBHOOK_TOKEN`.
> There is no past exposure (tracing was never enabled before), but a rotation
> after turning on any new telemetry sink is good practice.

---

## 5. Post-setup verification checklist

- [ ] `up{app="…"}` = 1 in Grafana Explore for the environment.
- [ ] Dashboard imported, `App` variable set, core panels populate.
- [ ] 7 alert rules created and attached to a contact point.
- [ ] DLQ panel/alert read a sane number (`0` on a healthy system).
- [ ] (If tracing on) logs carry `trace_id`; a trace is visible in Tempo; span
      URLs show the route template, not a token.

---

## 6. Troubleshooting

- **`App` dropdown shows `None` and every panel is "No data".** The `App`
  variable is populated from `label_values(properfy_http_active_requests, app)`.
  If it's empty: (a) Prometheus hasn't scraped the app yet — confirm with
  `up{app="properfy-api-dev"}` in Explore; or (b) the scrape works but the panel
  queries filter on `app="None"`. Pick the app in the dropdown once it lists one.
  (The variable is intentionally sourced from the always-present
  `properfy_http_active_requests` gauge, not the HTTP-count histogram, so a
  freshly-deployed or idle app still populates it without needing live traffic.)
- **`up` present but `properfy_*` empty.** Counters materialise on first
  increment; hit a non-skipped endpoint (`/health`, `/ready`, `/metrics` are
  excluded) or wait for a job. Gauges (DLQ, geocoding, JWT, active-requests) and
  default `process_*`/`nodejs_*` appear immediately at scrape.
- **No `up` / target missing.** The app likely predates the metrics code, or
  `METRICS_PORT` is unset — redeploy from a branch that has the `[[metrics]]`
  block; confirm step 1's `wget` works inside the machine.
- **A panel is always empty.** Check it's a low-frequency counter (expected) vs.
  a real gap: query its metric directly in Explore. If a metric name truly
  doesn't exist, the dashboard is stale relative to `prometheus.ts` — re-import
  the updated JSON.
- **A gauge reads ~2× the real value in prod.** A query is using `sum` instead of
  `max by (app)` on a shared-state gauge (`properfy_pgboss_failed_jobs`,
  `properfy_geocoding_failed_properties`, `properfy_jwt_previous_key_days_remaining`).
  Every instance reports the same value for these — use `max` (or `min` for the
  JWT countdown). See `docs/observability/README.md`.
- **Tracing not producing spans.** Confirm `OTEL_EXPORTER_OTLP_ENDPOINT` is set
  (`fly secrets list -a <app>`), the app restarted, and the OTLP endpoint/header
  are correct (a 401 from the collector is silently dropped by the exporter —
  check the collector/Tempo side).
- **High egress / cost worry on tracing.** It batches and only exports when the
  endpoint is set; disable instantly by unsetting the secret (step 4).

---

## Related

- `docs/observability/README.md` — artifact details + metric reference.
- `apps/backend/CLAUDE.md` §11 — how the metrics/tracing are wired in code.
- `docs/runbooks/queue-and-jobs.md` — pg-boss DLQ handling (the `QueueBacklogGrowing` alert).
- `docs/runbooks/jwt-key-rotation.md` — the rotation the `JwtPreviousKeyExpiringSoon` alert prompts.
