const fs = require('fs');
const path = require('path');
const { LOADTEST_DIR } = require('../setup/env');

const resultsDir = path.join(LOADTEST_DIR, 'results');
const reportsDir = path.join(LOADTEST_DIR, 'reports');
const raw = JSON.parse(fs.readFileSync(path.join(resultsDir, 'stress-raw.json'), 'utf8'));
const backendLog = fs.existsSync(path.join(resultsDir, 'backend-test.log'))
  ? fs.readFileSync(path.join(resultsDir, 'backend-test.log'), 'utf8')
  : '';
const countLog = (needle) => backendLog.split(needle).length - 1;

const totalRequests = raw.rows.reduce((sum, row) => sum + row.requests, 0);
const totalErrors = raw.rows.reduce((sum, row) => sum + row.errors, 0);
const peak = raw.stages[raw.stages.length - 1];
const peakErrorRate = ((peak.errors / peak.requests) * 100).toFixed(2);
const tooManyClients = countLog('sorry, too many clients already');
const reservedSlots = countLog('remaining connection slots are reserved for roles with the SUPERUSER attribute');
const tokenRace = countLog('duplicate key value violates unique constraint "orders_shop_id_token_date_token_number_key"');

const stageTable = [
  '| Stage | VUs | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...raw.stages.map((row) =>
    `| ${row.stage} | ${row.vus} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} |`
  ),
].join('\n');

const endpointTable = [
  '| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ...raw.rows.map((row) =>
    `| ${row.scenario} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} | ${row.verdict} |`
  ),
].join('\n');

const report = `# Phase 11 Stress Test Report

- Generated: ${raw.generatedAt}
- Environment: isolated local test backend \`http://localhost:8100\`, test database only, test auth rate-limit skip active. No application code was changed.
- Profile: sequential 20-second plateaus at 10, 30, 60, 100, and ${raw.profile.maxVus} VUs, with 5-second gaps; ${raw.profile.totalTimelineSeconds}s timeline (${raw.profile.totalActiveDurationSeconds}s active). Customer VUs upload/pay every ${raw.profile.uploadEvery} iterations (staggered); owner VUs are 1 in ${raw.profile.ownerEvery}. Owner shop toggle only sets \`is_open=true\`.
- k6 overall: ${raw.overall.iterations.count} iterations (${raw.overall.iterations.rate.toFixed(2)}/s), ${totalRequests} HTTP requests, ${totalErrors} failed checks (${((totalErrors / totalRequests) * 100).toFixed(3)}%).
- Overall HTTP duration: p50 ${raw.overall.http_req_duration['p(50)'].toFixed(2)} ms, p95 ${raw.overall.http_req_duration['p(95)'].toFixed(2)} ms, p99 ${raw.overall.http_req_duration['p(99)'].toFixed(2)} ms, max ${raw.overall.http_req_duration.max.toFixed(2)} ms.
- Overall thresholds were intentionally loose for stress and passed; the breaking behavior is in the stage-level errors below.

## Stage Results

${stageTable}

The system stayed error-free through 100 VUs. At ${peak.vus} VUs, ${peak.errors} requests failed (${peakErrorRate}% of stage requests), with p95 rising to ${peak.p95_ms} ms and p99 to ${peak.p99_ms} ms.

## Endpoint Results

${endpointTable}

## Key Findings

- **Breaking point between 100 and 140 VUs — PostgreSQL connection exhaustion:** at 140 VUs the backend returned HTTP 500s including on lightweight read endpoints. Backend error log breakdown: ${tooManyClients} \`sorry, too many clients already\` and ${reservedSlots} \`remaining connection slots are reserved for roles with the SUPERUSER attribute\` errors.
- **Likely source:** \`backend/index.js\` forks one worker per CPU (12 workers here), and each worker creates a \`pg.Pool\` with the library default \`max=10\`; that permits up to 120 pooled connections while PostgreSQL \`max_connections\` is 100 (plus other clients). Under the 140-VU ramp the pools expanded enough to exhaust the server connection slots. No code was changed.
- **Concurrent token race reproduced:** ${tokenRace} upload request(s) also failed with the previously identified \`orders_shop_id_token_date_token_number_key\` 409 error.
- **Latency degrades before failure:** p95 was ${raw.stages[0].p95_ms} ms at 10 VUs, ${raw.stages[2].p95_ms} ms at 60 VUs, ${raw.stages[3].p95_ms} ms at 100 VUs, and ${peak.p95_ms} ms at 140 VUs; all 305 errors occurred in the 140-VU stage.
- **Upload cost remains high:** \`customer_order_upload\` p95 ${raw.rows.find((row) => row.scenario === 'customer_order_upload').p95_ms} ms across stress; login calls p95 ~1.2 s for the 140 initial VU logins.

## Raw Artifacts

- \`results/stress-raw.json\`
- \`results/backend-test.log\`
`;

fs.mkdirSync(reportsDir, { recursive: true });
fs.writeFileSync(path.join(reportsDir, '03-stress.md'), report);
console.log('Wrote reports/03-stress.md');
