const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { LOADTEST_DIR, loadEnv, testConfig } = require('../setup/env');

const API_BASE = 'http://localhost:8100';
const FRONTEND_BASE = 'http://localhost:5174';

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheDir)) {
    const entries = fs.readdirSync(cacheDir).filter((name) => /^chromium-\d+$/.test(name)).sort().reverse();
    for (const entry of entries) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const candidate = path.join(cacheDir, entry, rel);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function fetchCookie(email, password) {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Lighthouse login failed (${res.status})`);
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  return setCookies.map((value) => String(value).split(';')[0]).filter(Boolean).join('; ');
}

async function checkServer() {
  const health = await fetch(`${API_BASE}/api/health`);
  if (!health.ok) throw new Error('Test backend is not running on 8100; run start-local.js first.');
  const front = await fetch(`${FRONTEND_BASE}/`);
  if (!front.ok) throw new Error('Test frontend is not running on 5174; run start-local.js first.');
}

function runLighthouse({ id, page, url, preset, cookie, chromePath }) {
  const outDir = path.join(LOADTEST_DIR, 'results', 'lighthouse');
  fs.mkdirSync(outDir, { recursive: true });
  const outputPath = path.join(outDir, `${id}-${preset}.json`);
  const args = [
    '--yes',
    'lighthouse',
    url,
    `--output=json`,
    `--output-path=${outputPath}`,
    '--quiet',
    '--only-categories=performance,accessibility,best-practices',
    '--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage --disable-gpu',
  ];
  if (preset === 'desktop') args.push('--preset=desktop');
  if (cookie) {
    args.push(`--extra-headers=${JSON.stringify({ Cookie: cookie })}`);
  }

  const res = spawnSync('npx', args, {
    cwd: LOADTEST_DIR,
    env: { ...process.env, CHROME_PATH: chromePath },
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    timeout: 180000,
  });

  if (res.error) throw res.error;
  if (res.status !== 0 || !fs.existsSync(outputPath)) {
    const detail = `${res.stderr || ''}\n${res.stdout || ''}`.trim().split('\n').slice(-6).join('\n');
    throw new Error(`Lighthouse failed for ${id} (${preset}): ${detail}`);
  }

  const lhr = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
  const categories = {};
  for (const [key, category] of Object.entries(lhr.categories || {})) {
    categories[key] = typeof category.score === 'number' ? Math.round(category.score * 100) : null;
  }
  const resourceSummary = (lhr.audits?.['resource-summary']?.details?.items || []).map((item) => ({
    resourceType: item.resourceType,
    requestCount: item.requestCount,
    transferSize: item.transferSize,
    resourceSize: item.resourceSize,
  }));
  const network = (lhr.audits?.['network-requests']?.details?.items || [])
    .map((item) => ({
      url: item.url,
      resourceType: item.resourceType,
      transferSize: item.transferSize || 0,
      resourceSize: item.resourceSize || 0,
      statusCode: item.statusCode,
    }))
    .sort((a, b) => b.transferSize - a.transferSize)
    .slice(0, 8);

  return {
    id,
    page,
    preset,
    url,
    scores: categories,
    audits: {
      fcpMs: lhr.audits?.['first-contentful-paint']?.numericValue ?? null,
      lcpMs: lhr.audits?.['largest-contentful-paint']?.numericValue ?? null,
      tbtMs: lhr.audits?.['total-blocking-time']?.numericValue ?? null,
      cls: lhr.audits?.['cumulative-layout-shift']?.numericValue ?? null,
      speedIndexMs: lhr.audits?.['speed-index']?.numericValue ?? null,
    },
    resourceSummary,
    biggestAssets: network,
    reportPath: `results/lighthouse/${id}-${preset}.json`,
  };
}

async function main() {
  const env = loadEnv();
  const config = testConfig(env);
  const chromePath = findChrome();
  if (!chromePath) throw new Error('No Chrome/Chromium binary found for Lighthouse. Set CHROME_PATH.');
  await checkServer();

  const cookies = {
    public: '',
    customer: await fetchCookie('lt-customer-1@example.test', config.password),
    owner: await fetchCookie('lt-owner-1@example.test', config.password),
  };

  const pages = [
    { id: 'landing', page: 'Landing', route: '/#/', auth: 'public' },
    { id: 'shops', page: 'Shops', route: '/#/shops', auth: 'public' },
    { id: 'order', page: 'Order', route: '/#/order', auth: 'customer' },
    { id: 'my-orders', page: 'My orders', route: '/#/orders', auth: 'customer' },
    { id: 'owner-board', page: 'Owner board', route: '/#/owner', auth: 'owner' },
  ];

  const runs = [];
  for (const preset of ['desktop', 'mobile']) {
    for (const item of pages) {
      const run = runLighthouse({
        id: item.id,
        page: item.page,
        url: `${FRONTEND_BASE}${item.route}`,
        preset,
        cookie: cookies[item.auth],
        chromePath,
      });
      runs.push(run);
      console.log(`${preset} ${item.page}: perf=${run.scores.performance} a11y=${run.scores.accessibility} bp=${run.scores['best-practices']}`);
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    frontendBase: FRONTEND_BASE,
    runs,
  };
  fs.writeFileSync(
    path.join(LOADTEST_DIR, 'results', 'lighthouse-summary.json'),
    `${JSON.stringify(summary, null, 2)}\n`
  );
  console.log('Lighthouse summary saved to results/lighthouse-summary.json');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
