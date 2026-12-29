import { check, sleep } from 'k6';
import { b64encode } from 'k6/encoding';
import http from 'k6/http';
import { Trend } from 'k6/metrics';

const BASE = `${__ENV.BASE_URL}/api/v1`;
const RATE = Number(__ENV.RATE || 100);
const DURATION = __ENV.DURATION || '30s';
const USERS = 50;
// From asking for a report to reading its result: API, outbox, relay, broker and worker.
const reportTime = new Trend('report_time', true);
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

// Arrival rates stay fixed when the API slows down, so queueing shows up in the results.
const scenario = (exec, rate, maxVUs) => ({
  executor: 'constant-arrival-rate',
  exec,
  rate: Math.max(1, Math.round(rate)),
  timeUnit: '1s',
  duration: DURATION,
  preAllocatedVUs: Math.min(20, maxVUs),
  maxVUs,
});

export const options = {
  scenarios: {
    read: scenario('read', RATE * 0.8, 200),
    write: scenario('write', RATE * 0.2, 100),
    // Password hashing is slow on purpose, so logins get their own small rate.
    report: scenario('report', RATE * 0.05, 50),
    session: scenario('session', RATE * 0.02, 20),
  },
  thresholds: {
    checks: ['rate>0.99'],
    dropped_iterations: ['rate<1'],
    'http_req_duration{kind:read}': ['p(95)<100', 'p(99)<250'],
    'http_req_duration{kind:write}': ['p(95)<150', 'p(99)<300'],
    'http_req_duration{kind:session}': ['p(95)<500'],
    report_time: ['p(95)<3000'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function call(method, path, { body, token, status, name, kind, headers = {} }) {
  const response = http.request(method, `${BASE}${path}`, body ? JSON.stringify(body) : null, {
    headers: {
      ...(body && { 'content-type': 'application/json' }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...headers,
    },
    tags: { name, kind },
  });
  check(response, { [`${name} returns ${status}`]: (r) => r.status === status });
  return response;
}

const login = (user, kind) =>
  call('POST', '/auth/login', {
    body: { email: `load-${user}@example.com`, password: __ENV.LOAD_PASSWORD },
    status: 200,
    name: 'login',
    kind,
  });

/** Signs in the users with the most tasks. */
export function setup() {
  return Array.from({ length: USERS }, (_, i) => login(i + 1, 'setup').json('accessToken'));
}

export function read(tokens) {
  const token = pick(tokens);
  const list = (query, name) =>
    call('GET', `/tasks${query}`, { token, status: 200, name, kind: 'read' });

  const first = list('', 'list');
  list(`?limit=100&status=${pick(['pending', 'in_progress', 'completed'])}`, 'list by status');
  const past = new Date(Date.now() - Math.random() * YEAR_MS).toISOString();
  const cursor = b64encode(`${past}|00000000-0000-4000-8000-000000000000`, 'rawurl');
  list(`?cursor=${cursor}`, 'list deep page');

  const id = first.status === 200 && first.json('items.0.id');
  // 404 is possible: a writer may delete the newest task in between.
  if (id) {
    const response = http.get(`${BASE}/tasks/${id}`, {
      headers: { authorization: `Bearer ${token}` },
      tags: { name: 'get', kind: 'read' },
    });
    check(response, { 'get returns 200 or 404': (r) => r.status === 200 || r.status === 404 });
  }
}

export function write(tokens) {
  const token = pick(tokens);
  const send = (method, path, status, name, body, headers) =>
    call(method, path, { body, token, status, name, kind: 'write', headers });

  const key = { 'idempotency-key': `${__VU}-${__ITER}-${Date.now()}` };
  const created = send('POST', '/tasks', 201, 'create', { title: 'Load test' }, key);
  if (created.status !== 201) return;
  const path = `/tasks/${created.json('id')}`;
  send('POST', '/tasks', 200, 'create again', { title: 'Load test' }, key);
  send('PATCH', path, 200, 'edit', { version: 1, title: 'Edited' });
  send('PATCH', `${path}/status`, 200, 'change status', { version: 2, status: 'completed' });
  send('DELETE', path, 204, 'delete');
}

export function report(tokens) {
  const token = pick(tokens);
  const started = Date.now();
  const { id } = call('POST', '/reports', {
    token,
    status: 202,
    name: 'report',
    kind: 'write',
  }).json();
  let status = 'pending';
  while (status === 'pending' && Date.now() - started < 10_000) {
    sleep(0.2);
    status = call('GET', `/reports/${id}`, {
      token,
      status: 200,
      name: 'report result',
      kind: 'read',
    }).json('status');
  }
  check(status, { 'report is completed': (value) => value === 'completed' });
  reportTime.add(Date.now() - started);
}

export function session() {
  login(1 + Math.floor(Math.random() * 2000), 'session');
  call('POST', '/auth/refresh', { status: 200, name: 'refresh', kind: 'session' });
  call('POST', '/auth/logout', { status: 204, name: 'logout', kind: 'session' });
}
