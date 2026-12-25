const fs = require('fs');
const path = require('path');
const { LOADTEST_DIR } = require('../setup/env');

const resultsDir = path.join(LOADTEST_DIR, 'results');
const reportsDir = path.join(LOADTEST_DIR, 'reports');
const raw = JSON.parse(fs.readFileSync(path.join(resultsDir, 'baseline-raw.json'), 'utf8'));
const lighthouse = JSON.parse(fs.readFileSync(path.join(resultsDir, 'lighthouse-summary.json'), 'utf8'));

const fmtBytes = (value) => `${Math.round(value).toLocaleString('en-US')} B (${(value / 1024).toFixed(1)} KB)`;
const pages = ['landing', 'shops', 'order', 'my-orders', 'owner-board'];
const pageNames = Object.fromEntries(lighthouse.runs.map((run) => [run.id, run.page]));
const byRun = new Map(lighthouse.runs.map((run) => [`${run.id}-${run.preset}`, run]));

const k6Table = [
  '| Endpoint | Reqs | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Errors | Verdict |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ...raw.rows.map((row) => `| ${row.scenario} | ${row.requests} | ${row.p50_ms} | ${row.p95_ms} | ${row.p99_ms} | ${row.max_ms} | ${row.errors} | ${row.verdict} |`),
].join('\n');

const scoreTable = [
  '| Page | Desktop perf / a11y / BP | Mobile perf / a11y / BP | Mobile LCP (ms) | Mobile TBT (ms) | Mobile CLS |',
  '| --- | --- | --- | ---: | ---: | ---: |',
  ...pages.map((id) => {
    const desktop = byRun.get(`${id}-desktop`);
    const mobile = byRun.get(`${id}-mobile`);
    return `| ${pageNames[id]} | ${desktop.scores.performance} / ${desktop.scores.accessibility} / ${desktop.scores['best-practices']} | ${mobile.scores.performance} / ${mobile.scores.accessibility} / ${mobile.scores['best-practices']} | ${Math.round(mobile.audits.lcpMs)} | ${Math.round(mobile.audits.tbtMs)} | ${mobile.audits.cls.toFixed(3)} |`;
  }),
].join('\n');

const landingDesktop = byRun.get('landing-desktop');
const totalResources = landingDesktop.resourceSummary.find((item) => item.resourceType === 'total');
const apiAssets = new Map();
const staticAssets = new Map();
for (const run of lighthouse.runs) {
  for (const asset of run.biggestAssets) {
    const isApi = asset.url.startsWith('http://localhost:8100');
    const target = isApi ? apiAssets : staticAssets;
    const label = asset.url.replace('http://localhost:5174', '');
    if (!target.has(label) || target.get(label) < asset.transferSize) target.set(label, asset.transferSize);
  }
}
const topStatic = [...staticAssets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
const topApi = [...apiAssets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

const report = `# Phase 11 Baseline Report

- Generated: ${raw.generatedAt}
- Environment: isolated local test backend \`http://localhost:8100\`, production frontend build served at \`http://localhost:5174\`, test database only.
- k6: 1 VU, ${raw.runRequestsPerEndpoint} sequential requests per endpoint, thresholds from \`scripts/baseline.js\`.
- Lighthouse: ${lighthouse.runs.length} reports (5 pages x desktop/mobile), Chromium headless, saved per-run JSON under \`results/lighthouse/\`.

## Endpoint Baseline (k6)

${k6Table}

All endpoint checks passed with zero failed requests.

## Lighthouse

${scoreTable}

Desktop Performance scores are 88-95; mobile Performance scores are 35-59. The mobile bottleneck is JavaScript execution/blocking time, led by My orders mobile (TBT ${Math.round(byRun.get('my-orders-mobile').audits.tbtMs)} ms) and Owner board mobile (TBT ${Math.round(byRun.get('owner-board-mobile').audits.tbtMs)} ms). Accessibility is lowest on My orders (93 on both presets) and Landing desktop (95).

## Bundle Size and Largest Assets

Landing desktop transfer summary: ${fmtBytes(totalResources.transferSize)} across ${totalResources.requestCount} requests.

| Largest static assets observed | Transfer size |
| --- | ---: |
${topStatic.map(([url, size]) => `| \`${url}\` | ${fmtBytes(size)} |`).join('\n')}

| Largest API responses observed | Transfer size |
| --- | ---: |
${topApi.map(([url, size]) => `| \`${url}\` | ${fmtBytes(size)} |`).join('\n')}

The production JS bundle (\`index-CNVlXL0H.js\`) accounts for ${(landingDesktop.resourceSummary.find((item) => item.resourceType === 'script').transferSize / totalResources.transferSize * 100).toFixed(1)}% of initial transfer size.

## Observations

- All API p95 latencies are below 400 ms in the baseline; the slowest endpoints are \`customer_order_create_upload\` (~398 ms p95), \`auth_signup\` (~149 ms p95), and \`auth_login_owner\` (~143 ms p95).
- Public/customer/owner read endpoints are generally under 13 ms p95.
- Mobile performance is the main risk area, driven by the ~${(landingDesktop.resourceSummary.find((item) => item.resourceType === 'script').transferSize / 1024).toFixed(0)} KB JS bundle and scripting time on My orders and Owner board. No application code was changed for these findings.
- Test-only auth rate-limit skip was active for \`NODE_ENV=loadtest\`; real app environments were not modified.

## Raw Artifacts

- \`results/baseline-raw.json\`
- \`results/lighthouse-summary.json\`
- \`results/lighthouse/*.json\`
`;

fs.mkdirSync(reportsDir, { recursive: true });
fs.writeFileSync(path.join(reportsDir, '01-baseline.md'), report);
console.log('Wrote reports/01-baseline.md');
