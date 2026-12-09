// Spike: a sudden surge to 1.5× peak and back, to see how the API handles a
// burst (connection-pool saturation, 429s, 5xx, recovery time).
//   k6 run -e PEAK=150 load-testing/k6/spike.js
import { mixedJourney } from './lib/journeys.js';

const PEAK = Number(__ENV.PEAK || 150);
const SPIKE = Number(__ENV.SPIKE || Math.round(PEAK * 1.5));

export const options = {
  scenarios: {
    spike: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: Math.round(PEAK * 0.2) }, // warm baseline
        { duration: '20s', target: SPIKE }, // sudden surge
        { duration: '1m', target: SPIKE }, // sustain the burst
        { duration: '30s', target: Math.round(PEAK * 0.2) }, // recovery
        { duration: '20s', target: 0 },
      ],
      gracefulRampDown: '15s',
    },
  },
  thresholds: {
    // Looser than ramp — a spike is expected to stress limits; we want to SEE
    // the degradation, not fail the run before it is observed.
    http_req_failed: ['rate<0.05'],
    'http_req_duration{name:live_day}': ['p(95)<1500'],
    'http_req_duration{name:execution_density}': ['p(95)<1500'],
  },
};

export default function () {
  mixedJourney();
}
