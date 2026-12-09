// Shared k6 helpers: load minted tokens, model the real per-role traffic mix,
// and tag every request by endpoint `name` so the end-of-test summary yields a
// per-endpoint p50/p95/p99 table (via the per-name thresholds each script sets).
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

// tokens.json is produced by `mint-tokens.ts` in load-testing/ (one level up).
const data = JSON.parse(open('../../tokens.json'));
export const BASE = __ENV.BASE_URL || data.baseUrl || 'http://localhost:3000';

const byRole = {};
for (const s of data.subjects) (byRole[s.role] = byRole[s.role] || []).push(s);

function pick(role) {
  const arr = byRole[role] || [];
  return arr.length ? arr[Math.floor(Math.random() * arr.length)] : null;
}

const ymd = (d) => d.toISOString().slice(0, 10);
const TODAY = ymd(new Date());
const daysAgo = (n) => ymd(new Date(Date.now() - n * 86400000));

export const endpointErrors = new Rate('endpoint_errors');
// 429 in this run is purely the designed PER-TOKEN back-pressure (the global
// per-IP cap is raised for the load stack), so it is tracked separately and not
// counted as an app failure — it is the rate limiter working as intended.
export const rateLimited = new Rate('rate_limited');

function get(path, token, name, okExtra) {
  // Accept 2xx/3xx, 429 (designed back-pressure) and any listed domain status
  // (e.g. 404 "no published route today") — none is a server failure.
  const okStatuses = okExtra ? [429, ...okExtra] : [429];
  const params = {
    headers: { Authorization: `Bearer ${token}` },
    tags: { name },
    responseCallback: http.expectedStatuses({ min: 200, max: 399 }, ...okStatuses),
  };
  const res = http.get(`${BASE}${path}`, params);
  const ok = (res.status > 0 && res.status < 400) || okStatuses.includes(res.status);
  rateLimited.add(res.status === 429, { name });
  check(res, { [`${name} ok`]: () => ok });
  endpointErrors.add(!ok, { name });
  return res;
}

// ─── Per-role journeys (read-only; writes are exercised by the Postman run) ───

function agencyJourney(sub) {
  get('/v1/appointments?page=1&pageSize=25', sub.token, 'appointments_list');
  get('/v1/appointments/suburbs', sub.token, 'appointments_suburbs');
  get('/v1/dashboard/stats', sub.token, 'dashboard_stats');
  get('/v1/properties?page=1&pageSize=25', sub.token, 'properties_list');
}

function opsJourney(sub) {
  get('/v1/appointments?page=1&pageSize=25', sub.token, 'appointments_list_xtenant');
  get(`/v1/dashboard/live-day?date=${TODAY}`, sub.token, 'live_day');
  get(`/v1/dashboard/locked-time?from=${daysAgo(30)}&to=${TODAY}`, sub.token, 'locked_time');
  get('/v1/dashboard/inspector-workload', sub.token, 'inspector_workload');
  get(`/v1/dashboard/analytics?startDate=${daysAgo(30)}&endDate=${TODAY}`, sub.token, 'analytics');
  get(`/v1/map/execution-density?fromDate=${daysAgo(30)}&toDate=${TODAY}`, sub.token, 'execution_density');
  get('/v1/service-groups?page=1&pageSize=25', sub.token, 'service_groups_list');
}

function inspectorJourney(sub) {
  get('/v1/inspector/schedule', sub.token, 'insp_schedule');
  get('/v1/inspector/offers', sub.token, 'insp_offers');
  get(`/v1/inspector/day-plans/${TODAY}`, sub.token, 'insp_day_plan', [404]); // 404 = no published route that day (plans not seeded)
  get('/v1/inspector/earnings/summary', sub.token, 'insp_earnings');
  get('/v1/inspector/program', sub.token, 'insp_program');
}

// Weighted mix ≈ real usage: agency 45%, inspector 35%, ops 15%, AM 5%.
export function mixedJourney() {
  const roll = Math.random();
  let sub;
  if (roll < 0.45) sub = pick('CL_ADMIN') || pick('CL_USER');
  else if (roll < 0.8) sub = pick('INSP');
  else if (roll < 0.95) sub = pick('OP');
  else sub = pick('AM');
  if (!sub) return;

  if (sub.role === 'INSP') inspectorJourney(sub);
  else if (sub.role === 'OP' || sub.role === 'AM') opsJourney(sub);
  else agencyJourney(sub);

  sleep(Math.random() * 1 + 0.5); // 0.5–1.5s think time between journeys
}

export { agencyJourney, opsJourney, inspectorJourney };
