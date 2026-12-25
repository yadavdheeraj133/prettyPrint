const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { LOADTEST_DIR, loadEnv, testConfig } = require('../setup/env');

function findK6() {
  const local = path.join(LOADTEST_DIR, 'tools', 'k6');
  if (fs.existsSync(local) && fs.statSync(local).mode & 0o111) return local;
  return process.env.K6_BIN || 'k6';
}

function main() {
  const scriptArg = process.argv[2];
  if (!scriptArg || scriptArg === '--help' || scriptArg === '-h') {
    console.log('Usage: node scripts/run-k6.js <script-in-scripts-folder> [extra k6 args]');
    console.log('Example: node scripts/run-k6.js baseline.js');
    return;
  }

  const env = loadEnv();
  const config = testConfig(env);
  const scriptPath = path.resolve(LOADTEST_DIR, 'scripts', scriptArg);
  if (!fs.existsSync(scriptPath)) throw new Error(`k6 script not found: ${scriptPath}`);

  const k6 = findK6();
  const check = spawnSync(k6, ['version'], { encoding: 'utf8' });
  if (check.error && check.error.code === 'ENOENT') {
    throw new Error(
      'k6 is still not installed on PATH and loadtest/tools/k6 is missing. On Fedora: sudo dnf install https://dl.k6.io/rpm/repo.rpm && sudo dnf install k6'
    );
  }
  if (check.status !== 0) {
    throw new Error('k6 is present but failed to run. Check the k6 installation.');
  }

  const extraArgs = process.argv.slice(3);
  const result = spawnSync(
    k6,
    ['run', scriptPath, ...extraArgs],
    {
      cwd: LOADTEST_DIR,
      env: {
        ...process.env,
        BASE_URL: 'http://localhost:8100',
        LOADTEST_DIR,
        TEST_PASSWORD: config.password,
      },
      stdio: 'inherit',
    }
  );
  if (result.error) throw result.error;
  process.exit(result.status === null ? 1 : result.status);
}

try {
  main();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
