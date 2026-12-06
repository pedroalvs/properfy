// Ramp-up: the main latency + degradation run. VUs climb to PEAK (default 150,
// the "Médio" peak) so you can see where p95 crosses target and where errors
// start. Per-endpoint thresholds make the summary print a p95/p99 table by
// endpoint — that table IS the "how long does each API take" deliverable.
//   k6 run -e PEAK=150 --summary-export=load-testing/results/ramp.summary.json load-testing/k6/ramp.js
import { mixedJourney } from './lib/journeys.js';

const PEAK = Number(__ENV.PEAK || 150);

export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: __ENV.RAMP_UP || '2m', target: PEAK },
        { duration: __ENV.HOLD || '3m', target: PEAK },
        { duration: '1m', target: 0 },
      ],
      gracefulRampDown: '20s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    endpoint_errors: ['rate<0.01'],
    // Simple reads: p95 < 300ms.
    'http_req_duration{name:appointments_list}': ['p(95)<300', 'p(99)<600'],
    'http_req_duration{name:appointments_list_xtenant}': ['p(95)<300', 'p(99)<600'],
    'http_req_duration{name:appointments_suburbs}': ['p(95)<300'],
    'http_req_duration{name:dashboard_stats}': ['p(95)<300'],
    'http_req_duration{name:properties_list}': ['p(95)<300'],
    'http_req_duration{name:service_groups_list}': ['p(95)<300'],
    'http_req_duration{name:insp_schedule}': ['p(95)<300'],
    'http_req_duration{name:insp_offers}': ['p(95)<300'],
    'http_req_duration{name:insp_day_plan}': ['p(95)<300'],
    'http_req_duration{name:insp_earnings}': ['p(95)<300'],
    'http_req_duration{name:insp_program}': ['p(95)<300'],
    // Heavy aggregations: p95 < 500ms (matches the AM/OP acceptance bar).
    'http_req_duration{name:live_day}': ['p(95)<500'],
    'http_req_duration{name:locked_time}': ['p(95)<500'],
    'http_req_duration{name:inspector_workload}': ['p(95)<500'],
    'http_req_duration{name:analytics}': ['p(95)<500'],
    'http_req_duration{name:execution_density}': ['p(95)<500'],
  },
};

export default function () {
  mixedJourney();
}
