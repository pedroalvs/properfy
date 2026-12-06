# Properfy — Production Readiness Report (Load & Stress)

> **Status: TEMPLATE.** Fill from the Phase A (local) runs, then append Phase B
> (prod/clone). Replace every `…`. Keep the thresholds as the go/no-go bar.

## 1. Summary / verdict

- **Go-live recommendation:** … (GO / GO-WITH-FIXES / NO-GO)
- **One-line rationale:** …
- **Top risks:** …

## 2. Environment & dataset

| | Value |
|---|---|
| Phase | A (local) / B (prod or clone) |
| API host | … (CPU/RAM) |
| DB | … (Postgres version, tier, `connection_limit`) |
| `ENABLE_JOB_QUEUE` | false / true (both measured) |
| Externals | stubbed (local) / real (prod) |
| Scale | … agencies, … inspectors, … appointments, … executions |
| Tools | k6 vX, Postman CLI vX |
| Date | … |

## 3. Methodology

- Traffic mix (k6 `mixedJourney`): agency 45% / inspector 35% / ops 15% / AM 5%.
- Profiles: smoke → ramp (0→PEAK) → spike (1.5×) → soak (VUS×DURATION).
- Auth: one minted RS256 token per simulated user (distinct rate-limit buckets).
- Thresholds (go/no-go bar):
  - simple reads **p95 < 300 ms**
  - heavy aggregations (`live_day`, `locked_time`, `inspector_workload`, `analytics`, `execution_density`) **p95 < 500 ms**
  - writes (create, status-transition) **p95 < 800 ms**
  - **error_rate < 1%**, **0× 5xx** at nominal load

## 4. Per-endpoint latency (from ramp @ PEAK = …)

| Endpoint (`name`) | Role | reqs | p50 | p95 | p99 | max | error% | target p95 | verdict |
|---|---|---|---|---|---|---|---|---|---|
| appointments_list | CL | … | … | … | … | … | … | 300 | … |
| appointments_list_xtenant | OP | … | … | … | … | … | … | 300 | … |
| appointments_suburbs | CL | … | … | … | … | … | … | 300 | … |
| dashboard_stats | CL | … | … | … | … | … | … | 300 | … |
| properties_list | CL | … | … | … | … | … | … | 300 | … |
| service_groups_list | OP | … | … | … | … | … | … | 300 | … |
| live_day | OP | … | … | … | … | … | … | 500 | … |
| locked_time | OP | … | … | … | … | … | … | 500 | … |
| inspector_workload | OP | … | … | … | … | … | … | 500 | … |
| analytics | OP | … | … | … | … | … | … | 500 | … |
| execution_density | OP | … | … | … | … | … | … | 500 | … |
| insp_schedule | INSP | … | … | … | … | … | … | 300 | … |
| insp_offers | INSP | … | … | … | … | … | … | 300 | … |
| insp_day_plan | INSP | … | … | … | … | … | … | 300 | … |
| insp_earnings | INSP | … | … | … | … | … | … | 300 | … |
| insp_program | INSP | … | … | … | … | … | … | 300 | … |
| create appointment (POST) | OP | … | … | … | … | … | … | 800 | … |
| status-transition (POST) | OP | … | … | … | … | … | … | 800 | … |

(Writes come from the Postman run; reads from k6.)

## 5. Stress curve & breaking point

- First threshold breach at ≈ … VUs (metric: …).
- First 5xx / sustained error-rate climb at ≈ … VUs.
- Spike recovery time: …
- Saturated resource at the knee: CPU / DB connection pool / pg-boss contention / memory.
- `ENABLE_JOB_QUEUE=false` vs `true` delta: …

## 6. Server-side query timings (EXPLAIN ANALYZE)

| Query | exec ms | seq scan? | note |
|---|---|---|---|
| appointments list (tenant+order) | … | … | … |
| appointments list (cross-tenant) | … | … | … |
| execution-density grid (90d) | … | … | … |
| reliability window (executions join) | … | … | … |
| dashboard doneThisWeek | … | … | … |
| dashboard tomorrowByInspector | … | … | … |

## 7. Bottlenecks & recommendations

1. …  (e.g. index candidate X; raise `connection_limit` to N; move pg-boss workers to a separate process; add pagination cap; cache …)

## 8. Soak (stability)

- Duration / VUs: …
- Memory (`/metrics` `process.memoryRss`) start → end: … (leak? …)
- Latency drift over time: …

## 9. Gaps / not covered

- Marketplace offers (need published service groups) and TNT portal journeys not load-tested.
- …

## 10. Phase B appendix — production / clone capacity

- Target: … (prod read-only / ephemeral clone)
- Window: …
- Read capacity (RPS at p95 target): …
- Notes / deltas vs local: …
