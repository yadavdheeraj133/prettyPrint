const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { LOADTEST_DIR, ROOT_DIR, loadEnv, dbConfig, assertTestDatabase } = require('./env');

function safeFileToRemove(baseDir, filename) {
  if (!filename || typeof filename !== 'string') return null;
  const base = path.basename(filename);
  if (base !== filename || base === '.' || base === '..') return null;
  const full = path.resolve(baseDir, base);
  if (path.dirname(full) !== path.resolve(baseDir)) return null;
  return full;
}

async function main() {
  const env = loadEnv();
  const client = new Client(dbConfig(env));
  await client.connect();

  try {
    await assertTestDatabase(client, env);
    const orders = await client.query('SELECT file_url FROM orders WHERE file_url IS NOT NULL');
    const shops = await client.query('SELECT qr_image FROM shops WHERE qr_image IS NOT NULL');

    const uploadsDir = path.join(ROOT_DIR, 'backend', 'src', 'uploads');
    const qrDir = path.join(uploadsDir, 'shop-qr');
    const files = new Set();

    for (const row of orders.rows) {
      const full = safeFileToRemove(uploadsDir, row.file_url);
      if (full) files.add(full);
    }
    for (const row of shops.rows) {
      const full = safeFileToRemove(qrDir, row.qr_image);
      if (full) files.add(full);
    }

    let removed = 0;
    for (const full of files) {
      try {
        fs.unlinkSync(full);
        removed += 1;
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }

    await client.query(
      `TRUNCATE TABLE invoices, payments, orders, price_lists, shops,
       refresh_tokens, password_reset_tokens, users RESTART IDENTITY CASCADE`
    );

    for (const name of ['seed-manifest.json', 'seed-manifest.js']) {
      const manifestPath = path.join(LOADTEST_DIR, 'results', name);
      try {
        fs.unlinkSync(manifestPath);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }

    console.log(`Test data cleared; removed ${removed} test upload file(s).`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
