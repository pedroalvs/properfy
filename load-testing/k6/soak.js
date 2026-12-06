// Soak: steady moderate load held for a while, to surface slow leaks — memory
// growth, connection-pool exhaustion, latency drift. Watch GET /metrics
// (process.memoryRss / http.activeRequests) alongside this run; k6 cannot read
// server memory.
//   k6 run -e VUS=40 -e DURATION=20m load-testing/k6/soak.js
import { mixedJourney } from './lib/journeys.js';

export const options = {
  scenarios: {
    soak: {
      executor: 'constant-vus',
      vus: Number(__ENV.VUS || 40),
      duration: __ENV.DURATION || '20m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    endpoint_errors: ['rate<0.01'],
    // Latency must stay flat for the whole soak, not just on average.
    'http_req_duration{name:live_day}': ['p(95)<500'],
    'http_req_duration{name:appointments_list_xtenant}': ['p(95)<300'],
  },
};

export default function () {
  mixedJourney();
}
