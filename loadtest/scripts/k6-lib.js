import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

export const API_BASE = __ENV.BASE_URL || 'http://localhost:8100';
export const TEST_PASSWORD = __ENV.TEST_PASSWORD || '';
export const LOADTEST_DIR = __ENV.LOADTEST_DIR || '.';

export function safeName(name) {
  return String(name).replace(/[^a-zA-Z0-9_]/g, '_');
}

export function jsonHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extra,
  };
}

export function parseJson(res) {
  try {
    return JSON.parse(res.body);
  } catch {
    return null;
  }
}

export function createRecorder(names) {
  const latency = {};
  const requests = {};
  const errors = {};
  for (const name of names) {
    const safe = safeName(name);
    latency[name] = new Trend(`lat_${safe}`, true);
    requests[name] = new Counter(`req_${safe}`);
    errors[name] = new Counter(`err_${safe}`);
  }

  const record = (name, res, expected = 200) => {
    const duration = res && res.timings ? Number(res.timings.duration) : 0;
    latency[name].add(duration);
    requests[name].add(1);
    const ok = Boolean(res) && res.status === expected;
    if (!ok) {
      errors[name].add(1);
      const status = res ? res.status : 'network-error';
      const body = res && res.body ? String(res.body).slice(0, 180).replace(/\s+/g, ' ') : '';
      console.log(`FAIL ${name}: status=${status} expected=${expected} body=${body}`);
    }
    check(res, { [`${name} status ${expected}`]: (r) => r.status === expected });
    return res;
  };

  return { latency, requests, errors, record };
}

export function login(email, password) {
  return http.post(
    `${API_BASE}/api/auth/login`,
    JSON.stringify({ email, password }),
    { headers: jsonHeaders() }
  );
}

export function signup(name, email, password, role = 'customer') {
  return http.post(
    `${API_BASE}/api/auth`,
    JSON.stringify({ name, email, password, role }),
    { headers: jsonHeaders() }
  );
}

export function multipartField(fieldName, value) {
  const boundary = `----pploadtest${Date.now()}${Math.floor(Math.random() * 1e9)}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${fieldName}"\r\n\r\n` +
    `${value}\r\n` +
    `--${boundary}--\r\n`;
  return {
    body,
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      Accept: 'application/json',
    },
  };
}

export function round(value, digits = 2) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) return null;
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
}
