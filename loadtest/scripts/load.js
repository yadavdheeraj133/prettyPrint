import http from 'k6/http';
import { sleep } from 'k6';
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

const VUS = 30;
const DURATION = '3m';
const OWNER_EVERY = 6;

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

export const options = {
  noCookiesReset: true,
  scenarios: {
    mixed_load: {
      executor: 'constant-vus',
      vus: VUS,
      duration: DURATION,
      gracefulStop: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000', 'p(99)<2500'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(50)', 'p(95)', 'p(99)', 'count'],
};

const fixtures = manifest.fixtures;
const state = {
  role: null,
  customerId: null,
};

function getJson(name, path, expected = 200) {
  return record(name, http.get(`${API_BASE}${path}`, { headers: { Accept: 'application/json' } }), expected);
}

function postJson(name, path, payload, expected = 200) {
  return record(name, http.post(`${API_BASE}${path}`, JSON.stringify(payload), { headers: jsonHeaders() }), expected);
}

function putJson(name, path, payload, expected = 200) {
  return record(name, http.put(`${API_BASE}${path}`, JSON.stringify(payload), { headers: jsonHeaders() }), expected);
}

function patchJson(name, path, payload, expected = 200) {
  return record(name, http.patch(`${API_BASE}${path}`, JSON.stringify(payload), { headers: jsonHeaders() }), expected);
}

function loginOnce() {
  if (state.role) return;

  state.role = __VU % OWNER_EVERY === 0 ? 'owner' : 'customer';
  if (state.role === 'owner') {
    const res = login(fixtures.ownerEmail, TEST_PASSWORD);
    record('auth_login_owner', res, 200);
    return;
  }

  const res = login(fixtures.customerEmail, TEST_PASSWORD);
  record('auth_login_customer', res, 200);
  const data = parseJson(res);
  state.customerId = data && data.data ? data.data.id : null;
  if (!state.customerId) throw new Error('Loadtest customer login failed; cannot continue.');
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

  if (__ITER % 4 !== 0) return;

  const upload = record(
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

  record(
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
      transaction_id: `LT-LOAD-PAY-${__VU}-${__ITER}-${Date.now()}`,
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

  if (__ITER % 10 === 0) {
    putJson('owner_price_list_update', `/api/priceList/${fixtures.shopId}`, {
      bw_per_page: 2,
      color_per_page: 8,
      double_side_extra: 0.5,
      a3_per_page: 6,
    });
  }
  if (__ITER % 12 === 0) {
    patchJson('owner_toggle_shop_open', '/api/shops/mine', { is_open: true });
  }
  if (__ITER % 15 === 0) {
    const form = multipartField('upi_id', 'ltshop1@upi');
    record(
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

  const overall = {
    http_req_duration: data.metrics.http_req_duration ? data.metrics.http_req_duration.values : null,
    http_req_failed: data.metrics.http_req_failed ? data.metrics.http_req_failed.values : null,
    checks: data.metrics.checks ? data.metrics.checks.values : null,
    iterations: data.metrics.iterations ? data.metrics.iterations.values : null,
  };

  const payload = {
    generatedAt: new Date().toISOString(),
    test: 'load',
    profile: { vus: VUS, duration: DURATION, ownerEvery: OWNER_EVERY },
    rows,
    overall,
    rawMetrics: data.metrics,
  };

  const table = [
    'scenario | requests | p50_ms | p95_ms | p99_ms | max_ms | errors | verdict',
    ...rows.map((row) =>
      `${row.scenario} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} | ${row.verdict}`
    ),
  ].join('\n');

  return {
    'results/load-raw.json': JSON.stringify(payload, null, 2),
    stdout: `${table}\n`,
  };
}
