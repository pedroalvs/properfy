// Write-path load: transition DRAFT → CANCELLED as OP over the seeded DRAFT pool
// (one unique appointment per iteration, so no transition conflicts). A clean,
// valid transition that exercises the full status-transition machinery:
// validation, audit log, domain events, pg-boss enqueue — the write cost profile
// the read journeys never touch. (DRAFT → AWAITING_INSPECTOR is not direct: it
// requires a published service group first — APPOINTMENT_SERVICE_GROUP_REQUIRED.)
//   docker run ... -e BASE_URL=http://lb:80 grafana/k6 run /ltest/k6/write.js
import http from 'k6/http';
import { check } from 'k6';
import { Rate } from 'k6/metrics';
import exec from 'k6/execution';

const tokens = JSON.parse(open('../tokens.json'));
const draftIds = JSON.parse(open('../draft-ids.json'));
const BASE = __ENV.BASE_URL || 'http://localhost:8080';
const OP = tokens.subjects.find((s) => s.role === 'OP').token;
const N = Math.min(draftIds.length, Number(__ENV.N || draftIds.length));

export const writeErrors = new Rate('write_errors');

export const options = {
  scenarios: {
    writes: {
      executor: 'shared-iterations',
      vus: Number(__ENV.VUS || 20),
      iterations: N,
      maxDuration: '5m',
    },
  },
  thresholds: {
    'http_req_duration{name:transition}': ['p(95)<800', 'p(99)<1500'],
    write_errors: ['rate<0.01'],
  },
};

export default function () {
  const id = draftIds[exec.scenario.iterationInTest % draftIds.length];
  const res = http.post(
    `${BASE}/v1/appointments/${id}/status-transitions`,
    JSON.stringify({ targetStatus: 'CANCELLED', reason: 'load test' }),
    {
      headers: {
        Authorization: `Bearer ${OP}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `lt-write-${id}`, // stable per appointment → safe re-run
      },
      tags: { name: 'transition' },
    },
  );
  const ok = res.status === 200;
  writeErrors.add(!ok);
  check(res, { 'transition 200': () => ok });
}
