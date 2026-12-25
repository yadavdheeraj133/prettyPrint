const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { ROOT_DIR, loadEnv, dbConfig, assertTestDatabase } = require('./env');

async function main() {
  const reset = process.argv.includes('--reset');
  const env = loadEnv();
  const database = `"${env.DB_NAME}"`;

  const admin = new Client(dbConfig(env, 'postgres'));
  await admin.connect();
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [env.DB_NAME]);
    if (exists.rowCount && !reset) {
      throw new Error('Test database already exists. Use --reset to recreate it, or setup/cleanup.js to clear data.');
    }
    if (exists.rowCount && reset) {
      await admin.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
        [env.DB_NAME]
      );
      await admin.query(`DROP DATABASE IF EXISTS ${database}`);
    }
    await admin.query(`CREATE DATABASE ${database}`);
  } finally {
    await admin.end();
  }

  const client = new Client(dbConfig(env));
  await client.connect();
  try {
    await assertTestDatabase(client, env);
    const schemaPath = path.join(ROOT_DIR, 'backend', 'src', 'config', 'schema.sql');
    await client.query(fs.readFileSync(schemaPath, 'utf8'));

    const migrationsDir = path.join(ROOT_DIR, 'backend', 'migrations');
    const migrations = fs.readdirSync(migrationsDir).filter((file) => file.endsWith('.sql')).sort();
    for (const file of migrations) {
      await client.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }

    console.log(`Test database created from schema + ${migrations.length} migrations (${env.DB_NAME}).`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
