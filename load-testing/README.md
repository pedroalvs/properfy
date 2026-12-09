# Properfy — Load & Stress Test Suite

Reusable suite to answer two go-live questions with realistic data and usage:

1. **How long does each API take?** — per-endpoint p50/p95/p99 latency.
2. **Where does it break under load?** — stress curve + breaking point.

Two phases (as agreed): **Phase A = local** (latency profile + bottleneck hunting,
externals stubbed), then **Phase B = production** capacity (gated, see below).

The deliverable is [`readiness-report.md`](./readiness-report.md), filled from the runs.

---

## What's here

| Path | What it is |
|---|---|
| `apps/backend/src/scripts/load-test/seed.ts` | Parameterized, idempotent multi-tenant seeder (its own graph, no fixed IDs). |
| `apps/backend/src/scripts/load-test/mint-tokens.ts` | Mints one RS256 token per simulated user → `tokens.json`/`tokens.csv` + a filled Postman env. |
| `apps/backend/src/scripts/load-test/cleanup.ts` | Removes everything the seed (and the load run) created, by marker. |
| `apps/backend/src/scripts/load-test/perf-queries.ts` | `EXPLAIN ANALYZE` of the heaviest queries (server-side ms, seq-scan flags). |
| `k6/` | `smoke.js`, `ramp.js`, `spike.js`, `soak.js` — concurrent stress, one token per VU. |
| `postman/` | Collection (per-role journeys + the write path) + environment template. |

**Scale (env, defaults = "Médio"):** `LOADTEST_AGENCIES=20`, `LOADTEST_INSPECTORS=100`,
`LOADTEST_APPTS_PER_DAY=500`, `LOADTEST_DAYS=30`, `LOADTEST_PROPERTIES_PER_AGENCY=50`,
`LOADTEST_CL_USERS_PER_AGENCY=4`. The seed and the minter must use the **same** values
(the minter derives the same deterministic users).

---

## Phase A — Local

### Option 1 — one-command production-shaped stack (recommended)

`load-testing/docker/` brings up the **production topology**: two identical API
machines (1 vCPU / 1 GB each, mirroring `fly.production.toml`) behind an nginx
round-robin LB, plus PostgreSQL/PostGIS and the migrator. It boots in strict
`NODE_ENV=production` mode with externals stubbed (no cost, no side effects).

```bash
cd load-testing/docker
docker compose -f docker-compose.loadtest.yml build
docker compose -f docker-compose.loadtest.yml up -d          # db → migrate → app1+app2 → lb

# seed + mint from the host against the published DB port (55432):
cd ../../apps/backend
npx tsx --env-file ../../load-testing/docker/.env.host src/scripts/load-test/seed.ts
npx tsx --env-file ../../load-testing/docker/.env.host src/scripts/load-test/mint-tokens.ts
npx tsx --env-file ../../load-testing/docker/.env.host src/scripts/load-test/perf-queries.ts

# load via k6 in Docker on the stack's network (target the LB directly as http://lb:80):
cd ../..
NET=properfy-loadtest_default
docker run --rm --network "$NET" -v "$PWD/load-testing":/ltest -e BASE_URL=http://lb:80 grafana/k6 run /ltest/k6/smoke.js
docker run --rm --network "$NET" -v "$PWD/load-testing":/ltest -e BASE_URL=http://lb:80 -e PEAK=150 \
  grafana/k6 run --summary-export=/ltest/results/ramp.summary.json /ltest/k6/ramp.js

docker compose -f load-testing/docker/docker-compose.loadtest.yml down -v   # tear down + wipe
```

Env files (`docker/.env.app`, `docker/.env.host`) are generated with fresh RS256 +
encryption keys and are git-ignored (they are credentials). The containers set
`RATE_LIMIT_GLOBAL_MAX` high so a single-IP generator measures app capacity instead
of the per-IP anti-abuse guard (production keeps the default 200); the per-token
heavy-endpoint buckets stay in force. `/metrics` is scrapable per instance on
`localhost:3001` (app1) and `localhost:3002` (app2); the load target is `localhost:8080`.

### Option 2 — against your own Postgres

### 0. Prerequisites

- A local **PostgreSQL + PostGIS** (the repo `docker-compose.yml` does NOT provide a DB).
- `apps/backend/.env` pointing at it, with **externals stubbed** so no real email/SMS/
  geocoding fires and nothing costs money:
  - Leave `MAPBOX_ACCESS_TOKEN`, `RESEND_API_KEY`, `MOBILE_MESSAGE_*`, `SUPABASE_S3_*`,
    `VAPID_*` **unset** → `env.ts` degrades to stub providers.
  - Set `DAY_PLAN_ROUTING_PROVIDER=stub`.
  - Confirm the DB's Integrations Hub has **no** `mapbox`/`resend` row (it overrides env).
- Tools: [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) and the
  [Postman CLI](https://learning.postman.com/docs/postman-cli/postman-cli-installation/)
  (`postman login` once for `postman performance run`).

### 1. Migrate + seed + mint

```bash
cd apps/backend
pnpm prisma:migrate                                   # apply migrations to the local DB
npx tsx --env-file .env src/scripts/load-test/seed.ts         # ~15k appointments by default
npx tsx --env-file .env src/scripts/load-test/mint-tokens.ts  # writes ../../load-testing/tokens.*
```

### 2. Run the backend (two configurations)

Measure both, to isolate the in-process pg-boss workers' effect on latency:

```bash
ENABLE_JOB_QUEUE=false pnpm dev   # pure HTTP latency
ENABLE_JOB_QUEUE=true  pnpm dev   # realistic contention (workers + crons share the pool)
```

Tuning knob (no app-level Prisma pool): append `?connection_limit=N` to `DATABASE_URL`.

### 3. Server-side query timings

```bash
cd apps/backend && npx tsx --env-file .env src/scripts/load-test/perf-queries.ts
```

### 4. k6 — stress + per-endpoint latency (one token per VU)

```bash
cd <repo root>
k6 run load-testing/k6/smoke.js                                           # FIRST: catch wiring errors
k6 run -e PEAK=150 --summary-export=load-testing/results/ramp.summary.json load-testing/k6/ramp.js
k6 run -e PEAK=150 load-testing/k6/spike.js
k6 run -e VUS=40 -e DURATION=20m load-testing/k6/soak.js   # watch GET /metrics meanwhile
```

The ramp summary's per-`name` `http_req_duration` p95/p99 rows ARE the latency table.

### 5. Postman — per-role journeys + the write path (functional + write latency)

```bash
postman collection run load-testing/postman/properfy-load.postman_collection.json \
  -e load-testing/postman/properfy.local.postman_environment.json
# load profile (modest VUs — see the per-token rate-limit note below):
postman performance run load-testing/postman/properfy-load.postman_collection.json \
  -e load-testing/postman/properfy.local.postman_environment.json \
  --vus 10 --duration 120 --pass-if "less_than(p95, 500)"
```

> **Why k6 for heavy concurrency, Postman for journeys/writes:** live-day / locked-time /
> alert-thresholds rate-limit by `sha256(Authorization)`. k6 uses a **distinct token per
> VU** (minted per user), so buckets spread; Postman shares one token per role, so at high
> VU it would hit 429 on those routes. Use Postman at modest VUs for journey correctness and
> write-path latency; use k6 for the real capacity/stress numbers.

### 6. Capture `/metrics`

`GET /metrics` (no auth) at each peak → `process.memoryRss`, `http.activeRequests`,
per-route `avgMs`, job durations. (No percentiles there — those come from k6/Postman.)

### 7. Reset

```bash
cd apps/backend && npx tsx --env-file .env src/scripts/load-test/cleanup.ts
# or, for a full wipe, just recreate the local DB.
```

---

## Phase B — Production capacity (GATED)

Production is the **client's** org (`properfy-api`, syd). Only after explicit approval and
a scheduled off-peak window:

- **Read-dominant only against prod.** In prod the externals have real credentials — any
  write that triggers a notification/geocoding **sends real email/SMS and costs money** and
  pollutes data. Run only the GET journeys (k6 ramp with the write paths off) against prod.
- For the **write/capacity** dimension, prefer an **ephemeral prod-sized clone** (Fly syd +
  a Postgres of the same tier): same capacity answer, zero impact on the client's data/costs.
  If writes must run against prod, confine them to a **dedicated disposable test tenant** +
  test inspector.
- Monitor `GET /metrics` + Fly metrics with abort thresholds. Nothing destructive.
- Append the prod/clone numbers to the same `readiness-report.md`.

---

## Notes

- `tokens.json`, `tokens.csv` and `postman/properfy.local.postman_environment.json` hold
  signed tokens and are **git-ignored**. The Postman collection + the env **template** are
  committed.
- Marketplace offers and TNT-portal journeys are not exercised (offers need published
  service groups; the portal needs per-appointment tokens) — noted in the report as a gap.
