// Login burst — measures the bcrypt (cost 10) CPU cost on the login hot path and
// surfaces the per-IP 30/min anti-brute-force ceiling on POST /v1/auth/login.
// Seeded CL users (no 2FA) with the shared load-test password.
//   docker run ... -e BASE_URL=http://lb:80 grafana/k6 run /ltest/k6/auth.js
import http from 'k6/http';
import { check } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const emails = JSON.parse(open('../creds-emails.json'));
const BASE = __ENV.BASE_URL || 'http://localhost:8080';
const PASSWORD = __ENV.LOADTEST_PASSWORD || 'LoadTest@1234';

export const loginLatency = new Trend('login_latency', true);
export const capped429 = new Rate('login_capped_429'); // designed anti-brute-force cap
export const loginErrors = new Rate('login_errors');   // real failures (401/5xx)

export const options = {
  scenarios: {
    auth: { executor: 'constant-vus', vus: Number(__ENV.VUS || 10), duration: __ENV.DURATION || '60s' },
  },
  thresholds: {
    'login_latency{status:200}': ['p(95)<1500'], // one bcrypt login on a 1-vCPU box
    login_errors: ['rate<0.01'],
  },
};

export default function () {
  const email = emails[Math.floor(Math.random() * emails.length)];
  const res = http.post(
    `${BASE}/v1/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'login' } },
  );
  loginLatency.add(res.timings.duration, { status: String(res.status) });
  capped429.add(res.status === 429);
  // 200 = success, 429 = designed per-IP cap; anything else (401/5xx) is a real error.
  loginErrors.add(res.status !== 200 && res.status !== 429);
  check(res, { 'login ok or capped': () => res.status === 200 || res.status === 429 });
}
