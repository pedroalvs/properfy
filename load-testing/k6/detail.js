// Detail + deep-pagination + search journey (CL_ADMIN, own tenant). Detail reads
// (GET /:id) are usually heavier than the list (joins + enrichment), and deep
// offset pages / text search have their own cost — none exercised by the mixed run.
//   docker run ... -e BASE_URL=http://lb:80 -e PEAK=20 grafana/k6 run /ltest/k6/detail.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const tokens = JSON.parse(open('../tokens.json'));
const BASE = __ENV.BASE_URL || 'http://localhost:8080';
const cl = tokens.subjects.filter((s) => s.role === 'CL_ADMIN');
const PEAK = Number(__ENV.PEAK || 20);

export const serverErrors = new Rate('detail_server_errors'); // 5xx only

export const options = {
  scenarios: {
    detail: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: __ENV.RAMP_UP || '20s', target: PEAK },
        { duration: __ENV.HOLD || '100s', target: PEAK },
        { duration: '10s', target: 0 },
      ],
    },
  },
  thresholds: {
    'http_req_duration{name:appt_detail}': ['p(95)<400'],
    'http_req_duration{name:prop_detail}': ['p(95)<400'],
    'http_req_duration{name:appts_deep_page}': ['p(95)<500'],
    'http_req_duration{name:appts_search}': ['p(95)<500'],
    detail_server_errors: ['rate<0.01'],
  },
};

function firstIds(body) {
  try {
    const j = JSON.parse(body);
    const arr = j.data || j.items || j.results || (Array.isArray(j) ? j : []);
    return arr.map((x) => x && x.id).filter(Boolean);
  } catch { return []; }
}

export default function () {
  const sub = cl[Math.floor(Math.random() * cl.length)];
  const h = { Authorization: `Bearer ${sub.token}` };

  const list = http.get(`${BASE}/v1/appointments?page=1&pageSize=25`, { headers: h, tags: { name: 'appts_list' } });
  serverErrors.add(list.status >= 500, { name: 'appts_list' });
  const aids = firstIds(list.body);
  if (aids.length) {
    const d = http.get(`${BASE}/v1/appointments/${aids[0]}`, { headers: h, tags: { name: 'appt_detail' } });
    serverErrors.add(d.status >= 500, { name: 'appt_detail' });
    check(d, { 'appt detail 200': () => d.status === 200 });
  }

  const plist = http.get(`${BASE}/v1/properties?page=1&pageSize=25`, { headers: h, tags: { name: 'props_list' } });
  serverErrors.add(plist.status >= 500, { name: 'props_list' });
  const pids = firstIds(plist.body);
  if (pids.length) {
    const pd = http.get(`${BASE}/v1/properties/${pids[0]}`, { headers: h, tags: { name: 'prop_detail' } });
    serverErrors.add(pd.status >= 500, { name: 'prop_detail' });
    check(pd, { 'prop detail 200': () => pd.status === 200 });
  }

  // Deep offset page (each CL tenant has ~750 appts → page 12 × 50 ≈ offset 600).
  const deep = http.get(`${BASE}/v1/appointments?page=12&pageSize=50`, { headers: h, tags: { name: 'appts_deep_page' } });
  serverErrors.add(deep.status >= 500, { name: 'appts_deep_page' });
  check(deep, { 'deep page ok': () => deep.status === 200 });

  // Text search filter.
  const search = http.get(`${BASE}/v1/appointments?page=1&pageSize=25&search=LT`, { headers: h, tags: { name: 'appts_search' } });
  serverErrors.add(search.status >= 500, { name: 'appts_search' });

  sleep(Math.random() * 0.5 + 0.3);
}
