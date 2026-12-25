const fs = require('fs');
const path = require('path');
const { LOADTEST_DIR } = require('../setup/env');

const resultsDir = path.join(LOADTEST_DIR, 'results');
const reportsDir = path.join(LOADTEST_DIR, 'reports');
const raw = JSON.parse(fs.readFileSync(path.join(resultsDir, 'load-raw.json'), 'utf8'));
const failedRows = raw.rows.filter((row) => row.errors > 0);
const totalRequests = raw.rows.reduce((sum, row) => sum + row.requests, 0);
const totalErrors = raw.rows.reduce((sum, row) => sum + row.errors, 0);
const pct = (part, whole) => `${((part / whole) * 100).toFixed(3)}%`;

const table = [
  '| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ...raw.rows.map((row) =>
    `| ${row.scenario} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} | ${row.verdict} |`
  ),
].join('\n');

const report = `# Phase 11 Load Test Report

- Generated: ${raw.generatedAt}
- Profile: ${raw.profile.vus} constant VUs for ${raw.profile.duration}; 1 owner-oriented VU per ${raw.profile.ownerEvery} VUs and the remaining customer VUs.
- Environment: isolated local test backend \`http://localhost:8100\`, test database only, test-only auth rate-limit skip active.
- Workload: public reads on every iteration; customer reads on every customer iteration; upload + preview + payment every 4th customer iteration; owner reads every owner iteration with periodic price-list, shop-open, and payment-setup writes.
- k6 overall: ${raw.overall.iterations.count} iterations (${raw.overall.iterations.rate.toFixed(2)}/s), ${totalRequests} HTTP requests, ${raw.overall.http_req_failed.rate < 0.01 ? 'failed rate below 1% threshold' : 'failed rate above threshold'} (\`http_req_failed\` rate ${raw.overall.http_req_failed.rate.toFixed(6)}).
- Overall HTTP duration: p50 ${raw.overall.http_req_duration['p(50)'].toFixed(2)} ms, p95 ${raw.overall.http_req_duration['p(95)'].toFixed(2)} ms, p99 ${raw.overall.http_req_duration['p(99)'].toFixed(2)} ms, max ${raw.overall.http_req_duration.max.toFixed(2)} ms.
- Checks: ${raw.overall.checks.passes} passed, ${raw.overall.checks.fails} failed (${pct(raw.overall.checks.fails, raw.overall.checks.passes + raw.overall.checks.fails)} failure).

## Endpoint Results

${table}

Overall thresholds passed, but \`customer_order_upload\` is marked fail at the endpoint level because ${totalErrors} of its requests returned HTTP 409.

## Key Findings

- **Concurrent order creation race (real app issue):** ${failedRows.length ? failedRows.map((row) => `${row.errors} upload request(s) returned 409 \`record already exists\``).join('; ') : 'no errors'} during concurrent uploads. The test backend log shows the exact constraint: \`orders_shop_id_token_date_token_number_key\` (\`UNIQUE (shop_id, token_date, token_number)\`). \`orderModel.createOrder\` computes \`MAX(token_number) + 1\` inside the INSERT without serialization, so simultaneous orders for the same shop can choose the same token number. No application code was changed.
- **Upload latency is the main bottleneck:** \`customer_order_upload\` p50 ${raw.rows.find((r) => r.scenario === 'customer_order_upload').p50_ms} ms, p95 ${raw.rows.find((r) => r.scenario === 'customer_order_upload').p95_ms} ms, p99 ${raw.rows.find((r) => r.scenario === 'customer_order_upload').p99_ms} ms (baseline p95 was 398.01 ms). Preview and payment calls after upload were fast (p95 ~74-137 ms), so the timeout/CPU cost is in order upload/processing.
- All non-upload endpoint p95 latencies were below 140 ms; the highest are \`owner_orders_all\` (~128 ms), \`customer_orders_active\` (~111 ms), and \`owner_orders_status_filter\` (~108 ms).
- Once-per-VU login calls (30 total) took p95 ~830-891 ms; this is low-volume startup cost, not a sustained steady-state result.
- Overall request failure rate stayed below the 1% threshold because uploads are every 4th customer iteration, but the upload endpoint itself had a ${pct(totalErrors, raw.rows.find((r) => r.scenario === 'customer_order_upload').requests)} error rate.

## Raw Artifacts

- \`results/load-raw.json\`
- \`results/backend-test.log\`
`;

fs.mkdirSync(reportsDir, { recursive: true });
fs.writeFileSync(path.join(reportsDir, '02-load.md'), report);
console.log('Wrote reports/02-load.md');
