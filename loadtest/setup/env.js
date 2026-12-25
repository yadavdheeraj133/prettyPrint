const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const LOADTEST_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(LOADTEST_DIR, '..');
const ENV_PATH = path.join(LOADTEST_DIR, '.env.loadtest');

function loadEnv() {
  if (!fs.existsSync(ENV_PATH)) {
    throw new Error('Missing loadtest/.env.loadtest. Copy .env.loadtest.example and fill local test DB values.');
  }

  const env = dotenv.parse(fs.readFileSync(ENV_PATH));
  const host = String(env.DB_HOST || '').trim();
  const name = String(env.DB_NAME || '').trim();
  const user = String(env.DB_USER || '').trim();
  const password = String(env.DB_PASSWORD || '');

  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error('Refusing to run: DB_HOST must be localhost, 127.0.0.1, or ::1.');
  }
  if (!/^[A-Za-z0-9_]+_(loadtest|test)$/i.test(name)) {
    throw new Error('Refusing to run: DB_NAME must contain only letters/digits/underscore and end in _loadtest or _test.');
  }
  if (!user) {
    throw new Error('Refusing to run: DB_USER is missing in loadtest/.env.loadtest.');
  }
  if (!password || /replace-with/i.test(password)) {
    throw new Error('Refusing to run: fill the local test DB_PASSWORD in loadtest/.env.loadtest.');
  }
  if (!/^\d+$/.test(String(env.DB_PORT || '5432'))) {
    throw new Error('Refusing to run: DB_PORT must be numeric.');
  }

  return env;
}

function dbConfig(env, database = env.DB_NAME) {
  return {
    host: env.DB_HOST,
    port: Number(env.DB_PORT || 5432),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database,
  };
}

async function assertTestDatabase(client, env) {
  const result = await client.query('SELECT current_database() AS name');
  const actual = result.rows[0]?.name;
  if (actual !== env.DB_NAME) {
    throw new Error('Refusing to run: connected database does not match the validated test database.');
  }
}

function testConfig(env) {
  return {
    apiBase: 'http://localhost:8100',
    frontendBase: 'http://localhost:5174',
    password: env.TEST_USER_PASSWORD || 'LoadTest123',
    runEnv: {
      ...env,
      NODE_ENV: 'loadtest',
      LOADTEST_DISABLE_AUTH_RATE_LIMIT: 'true',
    },
  };
}

module.exports = { LOADTEST_DIR, ROOT_DIR, ENV_PATH, loadEnv, dbConfig, assertTestDatabase, testConfig };
