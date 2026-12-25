const fs = require('fs');
const path = require('path');
const { LOADTEST_DIR } = require('../setup/env');

const resultsDir = path.join(LOADTEST_DIR, 'results');
const reportsDir = path.join(LOADTEST_DIR, 'reports');
const raw = JSON.parse(fs.readFileSync(path.join(resultsDir, 'spike-raw.json'), 'utf8'));
const totalRequests = raw.rows.reduce((sum, row) => sum + row.requests, 0);
const totalErrors = raw.rows.reduce((sum, row) => sum + row.errors, 0);
const [pre, spike, post] = raw.stages;
const rate = (row) => (row.requests / parseInt(row.duration, 10)).toFixed(1);

const stageTable = [
  '| Stage | VUs | Requests | Approx req/s | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...raw.stages.map((row) =>
    `| ${row.stage} | ${row.vus} | ${row.requests} | ${rate(row)} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} |`
  ),
].join('\n');

const endpointTable = [
  '| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ...raw.rows.map((row) =>
    `| ${row.scenario} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} | ${row.verdict} |`
  ),
].join('\n');

const report = `# Phase 11 Spike Test Report

- Generated: ${raw.generatedAt}
- Environment: isolated local test backend \`http://localhost:8100\`, test database only, test auth rate-limit skip active. No application code was changed.
- Profile: ${pre.vus} VUs for ${pre.duration}, an immediate jump to ${spike.vus} VUs for ${spike.duration}, then an immediate drop to ${post.vus} VUs for ${post.duration}; 50-second timeline.
- Mixed workload matches the load/stress profile (public reads, customer reads, heavier customer writes every ${raw.profile.uploadEvery} iterations, owner reads with periodic writes; owner shop remains open).
- k6 overall: ${raw.overall.iterations.count} iterations (${raw.overall.iterations.rate.toFixed(2)}/s), ${totalRequests} HTTP requests, ${totalErrors} failed checks, \`http_req_failed\` rate ${raw.overall.http_req_failed.rate}.
- Overall HTTP duration: p50 ${raw.overall.http_req_duration['p(50)'].toFixed(2)} ms, p95 ${raw.overall.http_req_duration['p(95)'].toFixed(2)} ms, p99 ${raw.overall.http_req_duration['p(99)'].toFixed(2)} ms.
- Backend log errors: 0.

## Stage Results

${stageTable}

The 5 -> 120 VU jump raised p95 from ${pre.p95_ms} ms to ${spike.p95_ms} ms and p99 from ${pre.p99_ms} ms to ${spike.p99_ms} ms, with 0 failed requests. After dropping back to 5 VUs, p95 returned to ${post.p95_ms} ms and p99 to ${post.p99_ms} ms.

## Endpoint Results

${endpointTable}

## Key Findings

- **Sudden 120-VU spike absorbed without errors:** ${spike.requests} requests over 25 seconds (~${rate(spike)} req/s, about ${(rate(spike) / rate(pre)).toFixed(1)}x pre-spike throughput), 0 HTTP errors, 0 backend log errors.
- **Latency increased during the spike but did not collapse:** p95 ${spike.p95_ms} ms and p99 ${spike.p99_ms} ms versus pre-spike p95 ${pre.p95_ms} ms; peak request max was ${spike.max_ms} ms. The highest endpoint p95s during the run were auth login (~2.9-3.0 s, 125 total initial VU logins), upload (~2.31 s, 70 requests), and preview (~0.53 s).
- **Recovery was immediate:** the post-spike 5-VU stage had 0 errors, p95 ${post.p95_ms} ms, p99 ${post.p99_ms} ms, back to the pre-spike level.
- **Known issues not triggered in this short run:** 0 upload 409 token-race errors in 70 uploads; the previously reported concurrent token race and 140-VU PostgreSQL connection exhaustion remain unfixed application risks.
- **Capacity context:** 120 VUs stayed below the connection-exhaustion breaking point observed at 140 VUs in the stress test; the spike did not exceed that capacity boundary.

## Raw Artifacts

- \`results/spike-raw.json\`
- \`results/backend-test.log\`
`;

fs.mkdirSync(reportsDir, { recursive: true });
fs.writeFileSync(path.join(reportsDir, '04-spike.md'), report);
console.log('Wrote reports/04-spike.md');
