import http from 'k6/http';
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
  signup,
} from './k6-lib.js';

const RUN_N = 30;

const ENDPOINTS = [
  'public_health',
  'public_shops',
  'public_nearby',
  'public_price_list',
  'auth_signup',
  'auth_login_customer',
  'customer_me',
  'customer_order_create_upload',
  'customer_payment_info',
  'customer_payment_create',
  'customer_payment_get',
  'customer_orders_active',
  'customer_orders_finished_page',
  'customer_preview',
  'customer_invoice_get',
  'auth_login_owner',
  'owner_my_shop',
  'owner_orders_all',
  'owner_orders_status_filter',
  'owner_summary',
  'owner_mark_payment_received',
  'owner_status_printing',
  'owner_status_ready',
  'owner_status_picked_up',
  'owner_price_list_update',
  'owner_toggle_shop_open',
  'owner_payment_setup',
];

const manifest = JSON.parse(open(`${LOADTEST_DIR}/results/seed-manifest.json`));
const TINY_PDF = open(`${LOADTEST_DIR}/data/tiny.pdf`, 'b');
const { latency, requests, errors, record } = createRecorder(ENDPOINTS);

export const options = {
  vus: 1,
  iterations: 1,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(50)', 'p(95)', 'p(99)', 'count'],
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

export default function () {
  const fixtures = manifest.fixtures;

  for (let i = 0; i < RUN_N; i += 1) getJson('public_health', '/api/health');

  let shopId = fixtures.shopId;
  for (let i = 0; i < RUN_N; i += 1) {
    const res = http.get(`${API_BASE}/api/shops`, { headers: { Accept: 'application/json' } });
    record('public_shops', res, 200);
    if (i === 0) {
      const data = parseJson(res);
      if (data && Array.isArray(data.data) && data.data[0]) shopId = data.data[0].id;
    }
  }
  for (let i = 0; i < RUN_N; i += 1) {
    getJson('public_nearby', '/api/shops/nearby?lat=12.97&lng=77.59&radius=5');
  }
  for (let i = 0; i < RUN_N; i += 1) getJson('public_price_list', `/api/priceList/${shopId}`);

  for (let i = 0; i < RUN_N; i += 1) {
    const email = `lt-baseline-signup-${Date.now()}-${i}@example.test`;
    record('auth_signup', signup('LT Baseline Signup', email, TEST_PASSWORD, 'customer'), 201);
  }

  let customerId = null;
  for (let i = 0; i < RUN_N; i += 1) {
    const res = login('lt-customer-1@example.test', TEST_PASSWORD);
    record('auth_login_customer', res, 200);
    if (!customerId) {
      const data = parseJson(res);
      customerId = data && data.data ? data.data.id : null;
    }
  }
  if (!customerId) throw new Error('Customer login failed; cannot continue baseline.');

  for (let i = 0; i < RUN_N; i += 1) getJson('customer_me', '/api/auth/me');

  let uploadedOrderId = null;
  for (let i = 0; i < RUN_N; i += 1) {
    const res = http.post(
      `${API_BASE}/api/order`,
      {
        file: http.file(TINY_PDF, 'tiny.pdf', 'application/pdf'),
        shop_id: String(shopId),
        paper_size: 'A4',
        is_color: 'false',
        is_double_sided: 'false',
        copies: '1',
      },
      { headers: { Accept: 'application/json' } }
    );
    record('customer_order_create_upload', res, 201);
    if (!uploadedOrderId) {
      const data = parseJson(res);
      uploadedOrderId = data && data.data ? data.data.id : null;
    }
  }
  if (!uploadedOrderId) throw new Error('Baseline order upload failed; cannot test preview.');

  for (let i = 0; i < RUN_N; i += 1) {
    getJson('customer_payment_info', `/api/order/${fixtures.pendingPaymentOrderId}/payment-info`);
  }

  for (let i = 0; i < RUN_N; i += 1) {
    postJson(
      'customer_payment_create',
      '/api/payment',
      {
        order_id: fixtures.noPaymentOrderIds[i],
        payment_method: 'upi',
        transaction_id: `LT-BASE-PAY-${i}-${Date.now()}`,
      },
      201
    );
  }

  for (let i = 0; i < RUN_N; i += 1) {
    getJson('customer_payment_get', `/api/payment/${fixtures.pendingPaymentOrderId}`);
  }

  for (let i = 0; i < RUN_N; i += 1) {
    getJson('customer_orders_active', `/api/order?customer_id=${customerId}&group=active`);
  }
  for (let i = 0; i < RUN_N; i += 1) {
    getJson('customer_orders_finished_page', `/api/order?customer_id=${customerId}&group=finished&limit=3&offset=0`);
  }

  for (let i = 0; i < RUN_N; i += 1) {
    record(
      'customer_preview',
      http.get(`${API_BASE}/api/order/${uploadedOrderId}/preview`, {
        headers: { Accept: '*/*' },
      }),
      200
    );
  }

  for (let i = 0; i < RUN_N; i += 1) {
    getJson('customer_invoice_get', `/api/invoice/${fixtures.invoiceOrderId}`);
  }

  for (let i = 0; i < RUN_N; i += 1) {
    record('auth_login_owner', login('lt-owner-1@example.test', TEST_PASSWORD), 200);
  }

  for (let i = 0; i < RUN_N; i += 1) getJson('owner_my_shop', '/api/shops/mine');
  for (let i = 0; i < RUN_N; i += 1) getJson('owner_orders_all', `/api/order?shop_id=${shopId}`);
  for (let i = 0; i < RUN_N; i += 1) getJson('owner_orders_status_filter', `/api/order?shop_id=${shopId}&status=received`);
  for (let i = 0; i < RUN_N; i += 1) getJson('owner_summary', `/api/order/summary?shop_id=${shopId}`);

  for (let i = 0; i < RUN_N; i += 1) {
    record(
      'owner_mark_payment_received',
      http.patch(`${API_BASE}/api/payment/${fixtures.pendingPaymentOrderIds[i]}/received`, null, {
        headers: { Accept: 'application/json' },
      }),
      200
    );
  }

  for (let i = 0; i < RUN_N; i += 1) {
    patchJson('owner_status_printing', `/api/order/${fixtures.paidReceivedOrderIds[i]}/status`, { status: 'printing' });
  }
  for (let i = 0; i < RUN_N; i += 1) {
    patchJson('owner_status_ready', `/api/order/${fixtures.paidPrintingOrderIds[i]}/status`, { status: 'ready' });
  }
  for (let i = 0; i < RUN_N; i += 1) {
    patchJson('owner_status_picked_up', `/api/order/${fixtures.paidReadyOrderIds[i]}/status`, { status: 'picked_up' });
  }

  for (let i = 0; i < RUN_N; i += 1) {
    putJson('owner_price_list_update', `/api/priceList/${shopId}`, {
      bw_per_page: 2 + (i % 2) * 0.5,
      color_per_page: 8,
      double_side_extra: 0.5,
      a3_per_page: 6,
    });
  }

  for (let i = 0; i < RUN_N; i += 1) {
    patchJson('owner_toggle_shop_open', '/api/shops/mine', { is_open: i % 2 === 1 });
  }

  for (let i = 0; i < RUN_N; i += 1) {
    const form = multipartField('upi_id', `ltshop1@upi`);
    record(
      'owner_payment_setup',
      http.put(`${API_BASE}/api/shops/mine/payment`, form.body, { headers: form.headers }),
      200
    );
  }
}

export function handleSummary(data) {
  const rows = ENDPOINTS.map((name) => {
    const key = safeName(name);
    const trend = (data.metrics[`lat_${key}`] && data.metrics[`lat_${key}`].values) || {};
    const reqCount = data.metrics[`req_${key}`];
    const errCount = data.metrics[`err_${key}`];
    const requests = reqCount && reqCount.values ? reqCount.values.count : 0;
    const errors = errCount && errCount.values ? errCount.values.count : 0;
    return {
      scenario: name,
      users: 1,
      requests: requests || 0,
      p50_ms: round(trend.med !== undefined ? trend.med : trend['p(50)']),
      p95_ms: round(trend['p(95)']),
      p99_ms: round(trend['p(99)']),
      max_ms: round(trend.max),
      avg_ms: round(trend.avg),
      errors: errors || 0,
      verdict: (errors || 0) === 0 ? 'pass' : 'fail',
    };
  });

  const payload = {
    generatedAt: new Date().toISOString(),
    test: 'baseline',
    runRequestsPerEndpoint: RUN_N,
    rows,
    rawMetrics: data.metrics,
  };

  const table = [
    'scenario | users | requests | p50_ms | p95_ms | p99_ms | max_ms | errors | verdict',
    ...rows.map((row) =>
      `${row.scenario} | ${row.users} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} | ${row.verdict}`
    ),
  ].join('\n');

  return {
    'results/baseline-raw.json': JSON.stringify(payload, null, 2),
    stdout: `${table}\n`,
  };
}
