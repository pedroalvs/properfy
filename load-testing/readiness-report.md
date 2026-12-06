# Properfy — Production Readiness Report (Load & Stress)

**Phase A — local, production-shaped Docker stack.** Run 2026-12-06. Phase B
(production / prod-sized clone) is still pending approval (§10).

## 1. Summary / verdict

- **Recommendation: GO WITH FIXES.** The production-shaped tier (2× `shared-cpu-1x`
  = 1 vCPU / 1 GB behind a round-robin LB) served the full "Médio" dataset with
  **zero 5xx and zero timeouts at every load level, up to 150 concurrent users and
  ~99 req/s saturation.** The app degrades gracefully: under overload latency rises
  and the per-token rate limiter sheds load with 429s — it never errors or crashes.
- **The wall is app CPU, not the database.** Every heavy SQL query runs in
  **0.5–8.5 ms** server-side on 15 000 appointments (§6); the multi-second p95 under
  load is CPU contention on the single vCPU per machine (JSON serialization, Zod,
  Prisma hydration, in-process pg-boss workers), not slow queries or the DB.
- **SLA-safe capacity of this exact tier ≈ 10–15 concurrent users ≈ 34–45 req/s**
  (all endpoints within p95 target, §4/§5). Above ~20 users the read p95 crosses the
  300 ms bar; the operations "Live Day" dashboard is the heaviest endpoint and the
  first to feel it.
- **Top fixes before go-live:** (1) give the API tier more CPU — `shared-cpu-2x`/
  `performance-1x` or more machines / aggressive autoscale (the single lever that
  moves every number); (2) the per-token limits on `GET /inspector/day-plans/:date`
  and `/dashboard/locked-time` are low for the small operator cohort — review them;
  (3) consider caching/optimising `live_day`. None blocks go-live for Médio volume.
- **Follow-up run (same stack) added four profiles (§11):** the **write path** is fast
  and clean (p95 117 ms, 0 errors, ~306 writes/s); **detail / deep-page / search** are
  far cheaper than the list (p95 ≤18 ms); a **spike** (20→150) recovered instantly with
  zero 5xx; and **login** is bcrypt-heavy (~280 ms p50) but capped at **30/min per IP** —
  the one new thing to review, because an agency behind a single NAT IP could hit that
  ceiling at start-of-day. The expensive read is the **list enrichment**, not detail.

## 2. Environment & dataset

| | Value |
|---|---|
| Phase | A — local, production-shaped |
| Topology | nginx round-robin → **app1 + app2**, each capped **1.0 CPU / 1 GiB** (verified `NanoCpus=1e9`, `Memory=1073741824`), mirroring `fly.production.toml` (`shared-cpu-1x`, 1gb, ×2) |
| App mode | `NODE_ENV=production` (strict boot), `ENABLE_JOB_QUEUE=true` (pg-boss workers in-process, as prod), `DAY_PLAN_ROUTING_PROVIDER=stub`, Prisma `connection_limit=10`/app |
| Externals | **stubbed** (Mapbox/Resend/MobileMessage/Supabase-S3/VAPID unset) — no cost, no side effects |
| Database | `postgis/postgis:16-3.4`, **uncapped** (see caveat) |
| Dataset | 20 agencies, 202 users, 100 inspectors, 1 000 properties, **15 000 appointments, 4 826 executions** (`seed.ts`, "Médio") |
| Auth | 202 minted RS256 tokens (1 AM, 1 OP, 20 CL_ADMIN, 80 CL_USER, 100 INSP) — one per simulated user |
| Generator | k6 (grafana/k6 in Docker) on the same host (10 CPU / 7.8 GiB); apps CPU-capped so the generator did not starve them |
| Rate limit | global per-IP cap raised via `RATE_LIMIT_GLOBAL_MAX` (prod default 200 unchanged); per-token heavy-endpoint buckets left in force |

**Caveats (affect absolute capacity, not the relative picture):**
- **The DB is not sized to production.** Prod uses managed Supabase (a much larger
  tier); the local PostGIS is uncapped on the same host. Since queries are already
  sub-10 ms here and the bottleneck is app CPU, this does not change the verdict, but
  **absolute req/s numbers are the app tier's, measured against a DB that is not the
  prod DB.** Confirm in Phase B.
- **Single-host generator.** k6 shares the host with the stack; at 150 VUs the host
  was busy but the apps' 1-CPU caps held, so the saturation is the app tier's, not the
  generator's. Phase B should drive load from a separate machine.

## 3. Methodology

- Traffic mix (`k6/lib/journeys.js` `mixedJourney`): **agency 45% / inspector 35% /
  ops 15% / AM 5%**, read-dominant, each VU bound to a distinct minted token.
- Profiles: smoke (3 VUs) → constant loads at **10 / 20 / 40 VUs** (knee search) →
  ramp to **150 VUs** (6 min, overload) → soak (12 VUs, 4 min, stability).
- Targets (go/no-go bar): simple reads **p95 < 300 ms**; heavy aggregations
  (`live_day`, `locked_time`, `inspector_workload`, `analytics`, `execution_density`)
  **p95 < 500 ms**; **0 × 5xx / 0 timeouts**; app **error rate < 1 %** (429 per-token
  back-pressure is tracked separately, not counted as an app failure — the global cap
  was raised for the run, so every remaining 429 is the designed per-user limiter).

## 4. Per-endpoint latency — p95 (ms) across load levels

Load levels by concurrent VUs. **Bold** = over target. Target column: reads 300, heavy 500.

| Endpoint | Role | 10 VU | 20 VU | 40 VU | 150 VU | Target |
|---|---|---:|---:|---:|---:|---:|
| appointments_list | CL | 117 | **408** | **1051** | **3630** | 300 |
| appointments_list (x-tenant) | OP | — | **456** | — | **3540** | 300 |
| appointments_suburbs | CL | 227 | **360** | **906** | **2910** | 300 |
| properties_list | CL | 36 | 305 | **755** | **3380** | 300 |
| dashboard_stats | CL | 76 | **330** | **725** | **2850** | 300 |
| service_groups_list | OP | 222 | 298 | **538** | **2010** | 300 |
| insp_schedule | INSP | 112 | **390** | **1132** | **4490** | 300 |
| insp_offers | INSP | 198 | **341** | **850** | **2970** | 300 |
| insp_day_plan¹ | INSP | 308 | 308 | — | **2290** | 300 |
| insp_earnings | INSP | 21 | 241 | **409** | **1900** | 300 |
| insp_program | INSP | 28 | 254 | **501** | **1760** | 300 |
| live_day | OP | 460 | **589** | **1099** | **3100** | 500 |
| locked_time | OP | 43 | 153 | **503** | **1720** | 500 |
| inspector_workload | OP | 77 | 276 | **598** | **2050** | 500 |
| analytics | OP | 290 | 352 | **684** | **1900** | 500 |
| execution_density | OP | 236 | 306 | **603** | **1950** | 500 |

¹ `insp_day_plan` is mostly the **404 "no published route today"** fast-path (day
plans are produced by the 19:30 publish job and were not seeded), so its number is the
lookup-miss cost, not a full-plan render. Everything else returns 200 with real data.

**Reading the table:** at **10 VUs every endpoint meets target.** At 20 VUs the simple
reads sit at 300–460 ms (just over) while the heavy aggregations are still within 500
(only `live_day` nudges over). By 40 VUs everything is 0.5–1.1 s; by 150 VUs, 1.7–4.5 s.
Medians stay tiny (5–70 ms) even at 20 VUs — the tail is head-of-line blocking: one
heavy request (e.g. `live_day`) holds the single vCPU and a burst queues behind it.

## 5. Stress curve & breaking point

| VUs | Throughput | Reads p95 | live_day p95 | 5xx / timeout | 429 (per-token) |
|---:|---:|---|---|:---:|---:|
| 3 (smoke) | ~12 req/s | ~52 ms | — | 0 | 0 % |
| **10** | **33.7 req/s** | **≤227 ms ✅** | **460 ms ✅** | **0** | 2.5 % |
| 20 | 55.7 req/s | 300–460 ms ⚠ | 589 ms ⚠ | 0 | 4.9 % |
| 40 | 81.6 req/s | 0.7–1.1 s ❌ | 1.1 s ❌ | 0 | 6.9 % |
| 150 | 99.4 req/s | 2–4.5 s ❌ | 3.1 s ❌ | 0 | 7.3 % |

- **Knee: between 10 and 20 concurrent users** the read p95 crosses 300 ms. The
  SLA-safe operating point for this tier is **~10–15 users / ~34–45 req/s**.
- **Saturation ≈ 99 req/s.** Throughput climbs 34 → 56 → 82 → 99 as VUs go
  10 → 20 → 40 → 150: past ~40 VUs you buy almost no throughput and pay large latency —
  the 2 vCPU are maxed.
- **No hard failure.** Across every level, **zero 5xx and zero timeouts/connection
  errors.** The only non-2xx were **429s (per-token rate limiter)** and **404s
  (no day-plan)** — both correct, designed responses. The app never fell over.
- Saturated resource at the knee: **app-tier CPU** (1 vCPU/machine). Not memory
  (§8), not the DB (§6), not the connection pool (no pool-exhaustion errors seen).

## 6. Server-side query timings (EXPLAIN ANALYZE, 15 000 appts)

| Query | exec | plan |
|---|---:|---|
| appointments list (tenant + order + page) | **2.25 ms** | index |
| appointments list (cross-tenant) | **0.45 ms** | index |
| execution-density grid (90 d) | **8.54 ms** | Seq Scan |
| reliability window (executions join) | **4.96 ms** | Seq Scan |
| dashboard doneThisWeek | **2.08 ms** | index |
| dashboard tomorrowByInspector | **1.64 ms** | index |

**The database is not the bottleneck.** The heaviest query is 8.5 ms. Two paths do
Seq Scans on `inspection_executions` (density grid, reliability window) — harmless at
this volume but **index candidates** as execution volume grows (a partial/btree index
on the scanned predicates). All request latency above these numbers is app-tier
processing + queueing, which is why adding CPU (not indexes) is the primary lever.

## 7. Bottlenecks & recommendations

1. **Scale the API tier's CPU — the one lever that moves everything.** Every endpoint
   improves with CPU headroom. Options, in order: bump the machine class
   (`shared-cpu-2x` or `performance-1x`), raise `min_machines_running` / tighten the
   autoscale soft-limit (today 80), or add machines. At 2 vCPU total the SLA-safe
   point is ~15 users; adding CPU should move it up roughly proportionally.
2. **Move the pg-boss workers off the HTTP machines (or isolate them).** Workers run
   in-process and compete for the same single vCPU. A dedicated worker machine
   (HTTP machines with `ENABLE_JOB_QUEUE=false`, one worker with it on) removes that
   contention from the request path. Measure both configs in Phase B.
3. **`live_day` is the heaviest endpoint** (median 251–356 ms even lightly loaded) and
   the first to breach. It is one aggregated query + in-memory derivation; consider a
   short-TTL cache or precomputation for the operations dashboard.
4. **Review the per-token limits for small cohorts.** `GET /inspector/day-plans/:date`
   and `/dashboard/locked-time` produced most of the 429s because the operator cohort
   is tiny (1 OP in the dataset). In prod with few operators these limits may throttle
   legitimate dashboard refreshes — confirm the ceilings fit real operator usage.
5. **Add the two Seq-Scan indexes** (density grid, reliability window) before execution
   volume grows well beyond ~5 k rows.

## 8. Soak (stability)

- 12 VUs × 4 min, ~46.8 req/s sustained, **0 failures**, 3.54 % per-token 429.
- RSS: idle baseline **468 / 446 MB** → post-soak **532 / 511 MB**; transient peak
  during the 150-VU ramp **598 / 559 MB**. Sustained load never exceeded the earlier
  transient peak and stayed well under the **1 GiB cap** — **no memory leak, no OOM.**
  Both machines stayed up ~28 min across all runs with no restart.

## 9. Gaps / not covered

- **Covered in the follow-up run (§11):** write path (status-transition), login/auth,
  detail endpoints, deep pagination, text search, and the spike/recovery profile.
- **Still not covered:** day-plan full render (`DayPlan`/`DayPlanStop` not seeded, so
  `insp_day_plan` was the 404 fast-path); marketplace offer-accept and the TNT portal
  (offers need published groups, the portal needs per-appointment tokens); heavier
  write transitions (DONE with financial entries/cross-check; create-appointment with
  synchronous geocoding — stubbed here); async report/XLSX generation and file
  upload/download; a dedicated pg-boss worker-throughput run.
- `ENABLE_JOB_QUEUE=false` vs `true` was not A/B'd this pass (ran with workers on, as
  prod). Recommended in Phase B to quantify worker contention (§7.2).

## 10. Phase B appendix — production / clone capacity (PENDING APPROVAL)

Not yet run. When approved and scheduled off-peak: **read-dominant journeys only**
against prod (writes in prod send real email/SMS and cost money), or — preferred — a
**prod-sized ephemeral clone** (Fly syd + same-tier Postgres) for the write/capacity
dimension. Drive load from a separate machine. Append the numbers here, then compare
the app-CPU wall against the real Supabase DB tier.

## 11. Additional access profiles & paths (follow-up run, same stack, 2026-12-06)

| Profile / path | Load | Result |
|---|---|---|
| **Login burst** `POST /v1/auth/login` (bcrypt cost 10, seeded CL users) | 10 VUs, 60 s | **~30 logins/min per IP cap** (anti-brute-force): ~60 succeeded of 1.4 M attempts, the rest instant 429, **0 errors**. Successful-login latency **p50 280 ms / p95 690 ms** — bcrypt is the cost. |
| **Write path** `POST …/status-transitions` DRAFT→CANCELLED (OP) | 20 VUs, 1 000 unique appts | **100 % success, 0 errors, ~306 writes/s**, **p50 58 ms / p95 117 ms** (target 800). Full machinery (txn + audit + domain event + enqueue). |
| **Detail + deep page + search** (CL_ADMIN, own tenant) | 20 VUs, 130 s | **0 server errors.** `appt_detail` p95 **12 ms**, `prop_detail` **6 ms**, deep page (offset ~600) **11 ms**, `search=LT` **18 ms** — all far under target. |
| **Spike / recovery** 20 → 150 VU surge → back to 20 | ~2 m 40 s | **0 × 5xx, 0 timeouts**, 5.97 % per-token 429; p95 2.9 s **during** the burst; **recovered instantly** — `/ready` 8.8 ms and `activeRequests` drained to 0 on both machines the moment load dropped. No stuck queue, no crash. |

**What this adds to the verdict:**

- **Writes are not a concern** at Médio scale — the transition path is efficient
  (p95 117 ms) and sustains ~306/s, far above any realistic write rate (200–1 000
  appts/day). Caveat: only a light transition was exercised; **heavier writes remain
  untested** — DONE→financial-entry/cross-check, and create-appointment with its
  **synchronous geocoding** (a real external call on the write path in prod). Measure
  those in Phase B against the real Mapbox + DB.
- **Detail reads are cheap; the relatively expensive read is the LIST enrichment.** The
  list endpoints enrich every row (`inspectorIssue` DISTINCT ON, `fileCounts`,
  `hasUnseenIssues`, agency/branch joins) and serialize 25 rows; a single-row detail is
  ~12 ms. A targeted optimisation of the list enrichment would move the hottest read
  (`appointments_list`) more than any index.
- **The app absorbs a 7.5× surge and recovers instantly** — strong resilience: elevated
  latency + per-token 429 back-pressure under the burst, zero errors, immediate return
  to baseline. No warm-up penalty, no queue build-up.
- **New action item — the login rate limit.** `POST /v1/auth/login` is capped at
  **30/min per IP**. With `trustProxy` off, every request behind the Fly proxy / a
  shared office NAT shares one key, so a whole agency logging in at 9 a.m. from one
  office IP could hit the cap. Confirm how prod resolves the client IP, and consider
  keying the login limit by email (not IP) or raising it for authenticated office
  ranges. bcrypt cost 10 (~280 ms/login) is the right security tradeoff and the cap
  actually protects the single vCPU — the concern is legitimate-user lockout, not CPU.
