const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { LOADTEST_DIR, ROOT_DIR, loadEnv, testConfig } = require('../setup/env');

const API_BASE = 'http://localhost:8100';
const FRONTEND_BASE = 'http://localhost:5174';
const PID_FILE = path.join(LOADTEST_DIR, 'results', 'local-pids.json');

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(600);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function request(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.setTimeout(2500, () => req.destroy(new Error('request timeout')));
  });
}

async function waitFor(name, url, predicate, timeoutMs = 25000) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await request(url);
      if (predicate(res)) return res;
      lastError = new Error(`${name} returned ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw lastError || new Error(`${name} did not start`);
}

function stopGroup(pid) {
  if (!pid) return;
  try { process.kill(-pid, 'SIGTERM'); } catch {}
  try { process.kill(pid, 'SIGTERM'); } catch {}
}

async function main() {
  if (fs.existsSync(PID_FILE)) {
    throw new Error('Local loadtest processes already recorded. Run stop-local.js first.');
  }
  if (await isPortOpen(8100)) throw new Error('Port 8100 is already in use. Refusing to touch it.');
  if (await isPortOpen(5174)) throw new Error('Port 5174 is already in use. Refusing to touch it.');

  const env = loadEnv();
  const config = testConfig(env);
  const resultsDir = path.join(LOADTEST_DIR, 'results');
  fs.mkdirSync(resultsDir, { recursive: true });

  const backendLog = fs.openSync(path.join(resultsDir, 'backend-test.log'), 'w');
  const backend = spawn(process.execPath, [path.join(ROOT_DIR, 'backend', 'index.js')], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      ...config.runEnv,
      PORT: '8100',
      FRONTEND_URL: FRONTEND_BASE,
      NODE_ENV: 'loadtest',
      LOADTEST_DISABLE_AUTH_RATE_LIMIT: 'true',
    },
    detached: true,
    stdio: ['ignore', backendLog, backendLog],
  });

  let frontend = null;
  const pids = { backend: backend.pid, frontend: null };

  try {
    backend.unref();
    await waitFor('test backend health', `${API_BASE}/api/health`, (res) => res.status === 200);
    const shops = await waitFor('test database check', `${API_BASE}/api/shops`, (res) => {
      if (res.status !== 200) return false;
      try {
        const data = JSON.parse(res.body);
        return Array.isArray(data.data) &&
          data.data.length > 0 &&
          data.data.every((shop) => typeof shop.name === 'string' && shop.name.startsWith('LT Shop '));
      } catch {
        return false;
      }
    });

    const frontendLog = fs.openSync(path.join(resultsDir, 'frontend-test.log'), 'w');
    const distDir = path.join(resultsDir, 'frontend-dist');
    const build = require('child_process').spawnSync(
      process.execPath,
      [
        path.join(ROOT_DIR, 'frontend', 'node_modules', 'vite', 'bin', 'vite.js'),
        'build',
        '--outDir',
        distDir,
        '--emptyOutDir',
      ],
      {
        cwd: path.join(ROOT_DIR, 'frontend'),
        env: {
          ...process.env,
          ...config.runEnv,
          VITE_API_URL: API_BASE,
        },
        stdio: ['ignore', frontendLog, frontendLog],
      }
    );
    if (build.status !== 0) {
      throw new Error('Test frontend build failed; see results/frontend-test.log.');
    }

    frontend = spawn(
      process.execPath,
      [path.join(LOADTEST_DIR, 'scripts', 'serve-static.js'), distDir, '5174'],
      {
        cwd: LOADTEST_DIR,
        env: process.env,
        detached: true,
        stdio: ['ignore', frontendLog, frontendLog],
      }
    );
    frontend.unref();
    pids.frontend = frontend.pid;

    await waitFor('test frontend', FRONTEND_BASE, (res) => res.status === 200 && res.body.includes('<div id="root">'));

    fs.writeFileSync(PID_FILE, `${JSON.stringify(pids, null, 2)}\n`);
    console.log(`Isolated loadtest app started: API ${API_BASE}, frontend ${FRONTEND_BASE}.`);
    console.log(`Test shops verified: ${JSON.parse(shops.body).data.length}.`);
  } catch (err) {
    stopGroup(pids.frontend);
    stopGroup(pids.backend);
    throw err;
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
