const fs = require('fs');
const path = require('path');
const { LOADTEST_DIR } = require('../setup/env');

const PID_FILE = path.join(LOADTEST_DIR, 'results', 'local-pids.json');

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function terminate(pid) {
  if (!pid) return;
  try { process.kill(-pid, 'SIGTERM'); } catch {}
  try { process.kill(pid, 'SIGTERM'); } catch {}
}

async function main() {
  if (!fs.existsSync(PID_FILE)) {
    console.log('No local loadtest processes recorded.');
    return;
  }
  const pids = JSON.parse(fs.readFileSync(PID_FILE, 'utf8'));
  terminate(pids.frontend);
  terminate(pids.backend);

  const started = Date.now();
  while (Date.now() - started < 5000) {
    if (!alive(pids.frontend) && !alive(pids.backend)) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  for (const pid of [pids.frontend, pids.backend]) {
    if (pid && alive(pid)) {
      try { process.kill(-pid, 'SIGKILL'); } catch {}
      try { process.kill(pid, 'SIGKILL'); } catch {}
    }
  }

  fs.unlinkSync(PID_FILE);
  console.log('Local loadtest backend and frontend stopped.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
