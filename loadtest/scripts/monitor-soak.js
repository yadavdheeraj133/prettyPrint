const fs = require('fs');
const path = require('path');
const os = require('os');
const { Client } = require('pg');
const { LOADTEST_DIR, loadEnv, dbConfig, assertTestDatabase } = require('../setup/env');

const args = Object.fromEntries(
  process.argv.slice(2)
    .filter((arg) => arg.startsWith('--') && arg.includes('='))
    .map((arg) => arg.slice(2).split('='))
);
const intervalMs = Number(args.interval || 5000);
const maxDurationMs = Number(args['max-duration'] || 330000);
const resultsDir = path.join(LOADTEST_DIR, 'results');
const pidFile = path.join(resultsDir, 'local-pids.json');
const stopFile = path.join(resultsDir, 'soak-monitor.stop');
const outputFile = path.join(resultsDir, 'soak-monitor.json');
const backendLog = path.join(resultsDir, 'backend-test.log');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readChildren(pid) {
  try {
    const value = fs.readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim();
    return value ? value.split(/\s+/).map(Number).filter((child) => Number.isInteger(child) && child > 0) : [];
  } catch {
    return [];
  }
}

function readRssKb(pid) {
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = status.match(/^VmRSS:\s+(\d+)\s+kB$/m);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

function readTree(pid) {
  const pids = [pid, ...readChildren(pid)];
  const workers = [];
  let totalRssKb = 0;
  for (const current of pids) {
    const rss = readRssKb(current);
    if (!rss) continue;
    totalRssKb += rss;
    if (current !== pid) workers.push(rss);
  }
  return {
    processCount: workers.length + 1,
    workerCount: workers.length,
    totalRssMb: Number((totalRssKb / 1024).toFixed(1)),
    workerRssMb: {
      min: workers.length ? Number((Math.min(...workers) / 1024).toFixed(1)) : 0,
      max: workers.length ? Number((Math.max(...workers) / 1024).toFixed(1)) : 0,
    },
  };
}

function summarizeValues(values) {
  if (!values.length) return null;
  return {
    first: values[0],
    min: Math.min(...values),
    max: Math.max(...values),
    last: values[values.length - 1],
    delta: Number((values[values.length - 1] - values[0]).toFixed(2)),
  };
}

async function main() {
  const env = loadEnv();
  const primary = JSON.parse(fs.readFileSync(pidFile, 'utf8')).backend;
  const db = new Client(dbConfig(env));
  await db.connect();
  await assertTestDatabase(db, env);

  const maxConnectionsResult = await db.query("SHOW max_connections");
  const maxConnections = Number(maxConnectionsResult.rows[0].max_connections);
  const samples = [];
  const startedAt = Date.now();
  let monitorError = null;

  const collect = async () => {
    const elapsedMs = Date.now() - startedAt;
    const tree = readTree(primary);
    let dbStats = { total: null, active: null, idle: null };
    try {
      const query = await db.query(`
        SELECT
          count(*)::int AS total,
          count(*) FILTER (WHERE state = 'active')::int AS active,
          count(*) FILTER (WHERE state = 'idle')::int AS idle
        FROM pg_stat_activity
        WHERE datname = current_database()
      `);
      dbStats = query.rows[0];
    } catch (err) {
      monitorError = err.message;
    }
    const sample = {
      elapsedSeconds: Number((elapsedMs / 1000).toFixed(1)),
      timestamp: new Date().toISOString(),
      backend: tree,
      db: {
        ...dbStats,
        maxConnections,
      },
      hostFreeMemMb: Number((os.freemem() / 1024 / 1024).toFixed(1)),
      backendLogBytes: fs.existsSync(backendLog) ? fs.statSync(backendLog).size : 0,
    };
    samples.push(sample);
    return sample;
  };

  try {
    while (!fs.existsSync(stopFile) && Date.now() - startedAt < maxDurationMs) {
      await collect();
      await sleep(intervalMs);
    }
    await collect();
  } finally {
    try { await db.end(); } catch {}
  }

  const rssValues = samples.map((sample) => sample.backend.totalRssMb);
  const workerValues = samples.map((sample) => sample.backend.workerCount);
  const dbTotalValues = samples.map((sample) => sample.db.total).filter((value) => typeof value === 'number');
  const dbActiveValues = samples.map((sample) => sample.db.active).filter((value) => typeof value === 'number');
  const freeMemValues = samples.map((sample) => sample.hostFreeMemMb);
  const output = {
    generatedAt: new Date().toISOString(),
    backendPrimaryPid: primary,
    intervalMs,
    maxDurationMs,
    actualDurationSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
    sampleCount: samples.length,
    monitorError,
    summary: {
      backendRssMb: summarizeValues(rssValues),
      backendWorkerCount: summarizeValues(workerValues),
      dbConnections: summarizeValues(dbTotalValues),
      dbActiveConnections: summarizeValues(dbActiveValues),
      dbMaxConnections: maxConnections,
      hostFreeMemMb: summarizeValues(freeMemValues),
    },
    samples,
  };

  fs.writeFileSync(outputFile, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`Soak monitor saved ${samples.length} samples to results/soak-monitor.json`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
