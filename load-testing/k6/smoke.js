// Smoke: a handful of VUs, one pass each. Run this FIRST — it catches token /
// wiring / query-param errors cheaply before any heavy load (per the Postman
// performance-testing guidance).
//   k6 run load-testing/k6/smoke.js
import { mixedJourney } from './lib/journeys.js';

export const options = {
  vus: Number(__ENV.VUS || 3),
  iterations: Number(__ENV.ITERATIONS || 30),
  thresholds: {
    http_req_failed: ['rate<0.05'],
    endpoint_errors: ['rate<0.05'],
  },
};

export default function () {
  mixedJourney();
}
