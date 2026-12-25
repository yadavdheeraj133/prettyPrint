import http from 'k6/http';
import { sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import {
  API_BASE,
  LOADTEST_DIR,
  TEST_PASSWORD,
  createRecorder,
  jsonHeaders,
  login,
  multipartField,
  parseJson,
  round,
  safeName,
} from './k6-lib.js';

const VUS = 20;
const DURATION = '5m';
const OWNER_EVERY = 6;
const UPLOAD_EVERY = 10;
const BUCKET_MS = 30000;
const BUCKET_COUNT = 11;
const SOAK_STARTED_MS = Date.now();

const ENDPOINTS = [
  'public_shops',
  'public_nearby',
  'public_price_list',
  'auth_login_customer',
  'auth_login_owner',
  'customer_me',
  'customer_orders_active',
  'customer_orders_finished',
  'customer_order_upload',
  'customer_preview',
  'customer_payment_info',
  'customer_payment_create',
  'customer_payment_get',
  'customer_invoice',
  'owner_my_shop',
  'owner_orders_all',
  'owner_orders_status_filter',
  'owner_summary',
  'owner_price_list_update',
  'owner_toggle_shop_open',
  'owner_payment_setup',
];

const manifest = JSON.parse(open(`${LOADTEST_DIR}/results/seed-manifest.json`));
const TINY_PDF = open(`${LOADTEST_DIR}/data/tiny.pdf`, 'b');
const { latency, requests, errors, record } = createRecorder(ENDPOINTS);
const fixtures = manifest.fixtures;

const bucketLatency = [];
const bucketRequests = [];
const bucketErrors = [];
for (let i = 0; i < BUCKET_COUNT; i += 1) {
  bucketLatency.push(new Trend(`soak_b${i}_latency`, true));
  bucketRequests.push(new Counter(`soak_b${i}_requests`));
  bucketErrors.push(new Counter(`soak_b${i}_errors`));
}

export const options = {
  noCookiesReset: true,
  vus: VUS,
  duration: DURATION,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000', 'p(99)<2500'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(50)', 'p(95)', 'p(99)', 'count'],
};

const state = {
  role: null,
  customerId: null,
};

function currentBucket() {
  const elapsed = Date.now() - SOAK_STARTED_MS;
  return Math.max(0, Math.min(BUCKET_COUNT - 1, Math.floor(elapsed / BUCKET_MS)));
}

function rec(name, res, expected = 200) {
  const out = record(name, res, expected);
  const bucket = currentBucket();
  const duration = res && res.timings ? Number(res.timings.duration) : 0;
  bucketLatency[bucket].add(duration);
  bucketRequests[bucket].add(1);
  if (!res || res.status !== expected) bucketErrors[bucket].add(1);
  return out;
}

function getJson(name, path, expected = 200) {
  return rec(name, http.get(`${API_BASE}${path}`, { headers: { Accept: 'application/json' } }), expected);
}

function postJson(name, path, payload, expected = 200) {
  return rec(name, http.post(`${API_BASE}${path}`, JSON.stringify(payload), { headers: jsonHeaders() }), expected);
}

function putJson(name, path, payload, expected = 200) {
  return rec(name, http.put(`${API_BASE}${path}`, JSON.stringify(payload), { headers: jsonHeaders() }), expected);
}

function patchJson(name, path, payload, expected = 200) {
  return rec(name, http.patch(`${API_BASE}${path}`, JSON.stringify(payload), { headers: jsonHeaders() }), expected);
}

function loginOnce() {
  if (state.role) return;
  state.role = __VU % OWNER_EVERY === 0 ? 'owner' : 'customer';

  if (state.role === 'owner') {
    const res = login(fixtures.ownerEmail, TEST_PASSWORD);
    rec('auth_login_owner', res, 200);
    return;
  }

  const res = login(fixtures.customerEmail, TEST_PASSWORD);
  rec('auth_login_customer', res, 200);
  const data = parseJson(res);
  state.customerId = data && data.data ? data.data.id : null;
  if (!state.customerId) throw new Error('Soak customer login failed; cannot continue.');
}

function browsePublic() {
  getJson('public_shops', '/api/shops');
  getJson('public_nearby', '/api/shops/nearby?lat=12.97&lng=77.59&radius=5');
  getJson('public_price_list', `/api/priceList/${fixtures.shopId}`);
}

function customerFlow() {
  getJson('customer_me', '/api/auth/me');
  getJson('customer_orders_active', `/api/order?customer_id=${state.customerId}&group=active`);
  getJson('customer_orders_finished', `/api/order?customer_id=${state.customerId}&group=finished&limit=3&offset=0`);
  getJson('customer_payment_info', `/api/order/${fixtures.pendingPaymentOrderId}/payment-info`);
  getJson('customer_payment_get', `/api/payment/${fixtures.pendingPaymentOrderId}`);
  getJson('customer_invoice', `/api/invoice/${fixtures.invoiceOrderId}`);

  if ((__ITER + __VU) % UPLOAD_EVERY !== 0) return;

  const upload = rec(
    'customer_order_upload',
    http.post(
      `${API_BASE}/api/order`,
      {
        file: http.file(TINY_PDF, 'tiny.pdf', 'application/pdf'),
        shop_id: String(fixtures.shopId),
        paper_size: 'A4',
        is_color: 'false',
        is_double_sided: 'false',
        copies: '1',
      },
      { headers: { Accept: 'application/json' } }
    ),
    201
  );
  const uploaded = parseJson(upload);
  const orderId = uploaded && uploaded.data ? uploaded.data.id : null;
  if (!orderId) return;

  rec(
    'customer_preview',
    http.get(`${API_BASE}/api/order/${orderId}/preview`, { headers: { Accept: '*/*' } }),
    200
  );
  getJson('customer_payment_info', `/api/order/${orderId}/payment-info`);
  postJson(
    'customer_payment_create',
    '/api/payment',
    {
      order_id: orderId,
      payment_method: 'upi',
      transaction_id: `LT-SOAK-PAY-${__VU}-${__ITER}-${Date.now()}`,
    },
    201
  );
  getJson('customer_payment_get', `/api/payment/${orderId}`);
}

function ownerFlow() {
  getJson('owner_my_shop', '/api/shops/mine');
  getJson('owner_orders_all', `/api/order?shop_id=${fixtures.shopId}`);
  getJson('owner_orders_status_filter', `/api/order?shop_id=${fixtures.shopId}&status=received`);
  getJson('owner_summary', `/api/order/summary?shop_id=${fixtures.shopId}`);

  if ((__ITER + __VU) % 20 === 0) {
    putJson('owner_price_list_update', `/api/priceList/${fixtures.shopId}`, {
      bw_per_page: 2,
      color_per_page: 8,
      double_side_extra: 0.5,
      a3_per_page: 6,
    });
  }
  if ((__ITER + __VU) % 30 === 0) {
    patchJson('owner_toggle_shop_open', '/api/shops/mine', { is_open: true });
  }
  if ((__ITER + __VU) % 40 === 0) {
    const form = multipartField('upi_id', 'ltshop1@upi');
    rec(
      'owner_payment_setup',
      http.put(`${API_BASE}/api/shops/mine/payment`, form.body, { headers: form.headers }),
      200
    );
  }
}

export default function () {
  loginOnce();
  browsePublic();
  if (state.role === 'owner') ownerFlow();
  else customerFlow();
  sleep(0.4 + Math.random() * 0.5);
}

export function handleSummary(data) {
  const rows = ENDPOINTS.map((name) => {
    const key = safeName(name);
    const trend = (data.metrics[`lat_${key}`] && data.metrics[`lat_${key}`].values) || {};
    const reqCount = data.metrics[`req_${key}`];
    const errCount = data.metrics[`err_${key}`];
    const requestTotal = reqCount && reqCount.values ? reqCount.values.count : 0;
    const errorTotal = errCount && errCount.values ? errCount.values.count : 0;
    return {
      scenario: name,
      requests: requestTotal || 0,
      p50_ms: round(trend.med !== undefined ? trend.med : trend['p(50)']),
      p95_ms: round(trend['p(95)']),
      p99_ms: round(trend['p(99)']),
      max_ms: round(trend.max),
      avg_ms: round(trend.avg),
      errors: errorTotal || 0,
      verdict: (errorTotal || 0) === 0 ? 'pass' : 'fail',
    };
  });

  const buckets = [];
  for (let i = 0; i < BUCKET_COUNT; i += 1) {
    const reqMetric = data.metrics[`soak_b${i}_requests`];
    const errMetric = data.metrics[`soak_b${i}_errors`];
    const trend = (data.metrics[`soak_b${i}_latency`] && data.metrics[`soak_b${i}_latency`].values) || {};
    const requestTotal = reqMetric && reqMetric.values ? reqMetric.values.count : 0;
    if (!requestTotal) continue;
    const errorTotal = errMetric && errMetric.values ? errMetric.values.count : 0;
    buckets.push({
      bucket: i,
      startSeconds: i * (BUCKET_MS / 1000),
      endSeconds: (i + 1) * (BUCKET_MS / 1000),
      requests: requestTotal,
      errors: errorTotal,
      p50_ms: round(trend.med !== undefined ? trend.med : trend['p(50)']),
      p95_ms: round(trend['p(95)']),
      p99_ms: round(trend['p(99)']),
      max_ms: round(trend.max),
      avg_ms: round(trend.avg),
    });
  }

  const overall = {
    http_req_duration: data.metrics.http_req_duration ? data.metrics.http_req_duration.values : null,
    http_req_failed: data.metrics.http_req_failed ? data.metrics.http_req_failed.values : null,
    checks: data.metrics.checks ? data.metrics.checks.values : null,
    iterations: data.metrics.iterations ? data.metrics.iterations.values : null,
  };

  const payload = {
    generatedAt: new Date().toISOString(),
    test: 'soak',
    profile: {
      vus: VUS,
      duration: DURATION,
      bucketSeconds: BUCKET_MS / 1000,
      ownerEvery: OWNER_EVERY,
      uploadEvery: UPLOAD_EVERY,
    },
    buckets,
    rows,
    overall,
    rawMetrics: data.metrics,
  };

  const bucketTable = [
    'bucket | window_s | requests | p50_ms | p95_ms | p99_ms | max_ms | errors',
    ...buckets.map((row) =>
      `${row.bucket} | ${row.startSeconds}-${row.endSeconds} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors}`
    ),
  ].join('\n');

  const endpointTable = [
    'scenario | requests | p50_ms | p95_ms | p99_ms | max_ms | errors | verdict',
    ...rows.map((row) =>
      `${row.scenario} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} | ${row.verdict}`
    ),
  ].join('\n');

  return {
    'results/soak-raw.json': JSON.stringify(payload, null, 2),
    stdout: `${bucketTable}\n\n${endpointTable}\n`,
  };
}
