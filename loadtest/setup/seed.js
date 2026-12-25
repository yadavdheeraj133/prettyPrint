const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const { Client } = require('pg');
const { LOADTEST_DIR, loadEnv, dbConfig, assertTestDatabase } = require('./env');

const env = loadEnv();
const big = process.argv.includes('--big');
const envInt = (key, fallback) => {
  const n = Number(env[key]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const ownerCount = big ? 200 : Math.max(envInt('SEED_OWNERS', 5), envInt('SEED_SHOPS', 5));
const shopCount = big ? 200 : envInt('SEED_SHOPS', 5);
const customerCount = big ? 500 : envInt('SEED_CUSTOMERS', 100);
const generalOrdersPerShop = big ? 50 : envInt('SEED_ORDERS_PER_SHOP', 40);
const passwordHashRounds = 10;

async function insertUser(client, name, email, passwordHash, role) {
  const result = await client.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [name, email, passwordHash, role]
  );
  return result.rows[0].id;
}

async function insertOrder(client, shopId, customerId, tokenNumber, status, paymentMode) {
  const orderResult = await client.query(
    `INSERT INTO orders
      (customer_id, shop_id, token_number, file_url, original_name, pages, copies,
       is_color, is_double_sided, paper_size, rate_per_page, total_price, status)
     VALUES ($1, $2, $3, NULL, $4, 1, 1, FALSE, FALSE, 'A4', 10.00, 10.00, $5)
     RETURNING id`,
    [customerId, shopId, tokenNumber, `lt-order-${shopId}-${tokenNumber}.pdf`, status]
  );
  const orderId = orderResult.rows[0].id;

  if (paymentMode === 'none') return orderId;

  const paymentStatus = paymentMode === 'paid' ? 'paid' : 'pending';
  const method = tokenNumber % 2 === 0 ? 'qr' : 'upi';
  const paymentResult = await client.query(
    `INSERT INTO payments
      (order_id, amount, payment_method, payment_status, transaction_id)
     VALUES ($1, 10.00, $2, $3, $4)
     RETURNING id`,
    [orderId, method, paymentStatus, `LT-TXN-${orderId}`]
  );
  const paymentId = paymentResult.rows[0].id;

  if (paymentStatus === 'paid') {
    await client.query(
      `INSERT INTO invoices
        (order_id, payment_id, invoice_number, subtotal, total_amount)
       VALUES ($1, $2, $3, 10.00, 10.00)`,
      [orderId, paymentId, `LT-INV-${orderId}`]
    );
  }

  return orderId;
}

async function main() {
  const client = new Client(dbConfig(env));
  await client.connect();

  try {
    await assertTestDatabase(client, env);
    const password = env.TEST_USER_PASSWORD || 'LoadTest123';
    const passwordHash = await bcrypt.hash(password, passwordHashRounds);

    await client.query('BEGIN');
    await client.query(
      `TRUNCATE TABLE invoices, payments, orders, price_lists, shops,
       refresh_tokens, password_reset_tokens, users RESTART IDENTITY CASCADE`
    );

    await insertUser(client, 'LoadTest Admin', 'lt-admin@example.test', passwordHash, 'admin');

    const ownerIds = [];
    for (let i = 1; i <= ownerCount; i += 1) {
      ownerIds.push(
        await insertUser(
          client,
          `LT Owner ${i}`,
          `lt-owner-${i}@example.test`,
          passwordHash,
          'owner'
        )
      );
    }

    const customerIds = [];
    for (let i = 1; i <= customerCount; i += 1) {
      customerIds.push(
        await insertUser(
          client,
          `LT Customer ${i}`,
          `lt-customer-${i}@example.test`,
          passwordHash,
          'customer'
        )
      );
    }

    const shopIds = [];
    for (let i = 1; i <= shopCount; i += 1) {
      const shopResult = await client.query(
        `INSERT INTO shops
          (owner_id, name, address, latitude, longitude, is_open, upi_id)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6)
         RETURNING id`,
        [
          ownerIds[i - 1],
          `LT Shop ${i}`,
          `Loadtest Address ${i}, Bengaluru`,
          12.97 + (i - 1) * 0.002,
          77.59 + (i - 1) * 0.002,
          `ltshop${i}@upi`,
        ]
      );
      const shopId = shopResult.rows[0].id;
      shopIds.push(shopId);
      await client.query(
        `INSERT INTO price_lists
          (shop_id, bw_per_page, color_per_page, double_side_extra, a3_per_page)
         VALUES ($1, 2, 8, 0.5, 6)`,
        [shopId]
      );
    }

    const firstShopId = shopIds[0];
    const firstCustomerId = customerIds[0];
    const fixtures = {
      shopId: firstShopId,
      ownerEmail: 'lt-owner-1@example.test',
      customerEmail: 'lt-customer-1@example.test',
      noPaymentOrderIds: [],
      pendingPaymentOrderIds: [],
      paidReceivedOrderIds: [],
      paidPrintingOrderIds: [],
      paidReadyOrderIds: [],
      finishedOrderIds: [],
    };

    let token = 1;
    const fixturePools = [
      ['noPaymentOrderIds', 'received', 'none'],
      ['pendingPaymentOrderIds', 'received', 'pending'],
      ['paidReceivedOrderIds', 'received', 'paid'],
      ['paidPrintingOrderIds', 'printing', 'paid'],
      ['paidReadyOrderIds', 'ready', 'paid'],
      ['finishedOrderIds', 'picked_up', 'paid'],
    ];

    for (const [poolName, status, paymentMode] of fixturePools) {
      for (let i = 0; i < 30; i += 1) {
        fixtures[poolName].push(
          await insertOrder(client, firstShopId, firstCustomerId, token, status, paymentMode)
        );
        token += 1;
      }
    }

    const statusCycle = ['received', 'printing', 'ready', 'picked_up', 'cancelled'];
    let generatedOrders = 0;
    for (const shopId of shopIds) {
      let shopToken = shopId === firstShopId ? token : 1;
      for (let i = 0; i < generalOrdersPerShop; i += 1) {
        const status = statusCycle[(i + shopId) % statusCycle.length];
        let paymentMode = 'none';
        if (status === 'received') paymentMode = i % 2 === 0 ? 'pending' : 'none';
        else if (status === 'cancelled') paymentMode = 'none';
        else paymentMode = 'paid';
        const customerId = customerIds[(generatedOrders + i) % customerIds.length];
        await insertOrder(client, shopId, customerId, shopToken, status, paymentMode);
        shopToken += 1;
        generatedOrders += 1;
      }
    }

    await client.query('COMMIT');

    const manifest = {
      seededAt: new Date().toISOString(),
      mode: big ? 'big' : 'default',
      counts: {
        users: 1 + ownerCount + customerCount,
        owners: ownerCount,
        customers: customerCount,
        shops: shopCount,
        orders: fixturePools.length * 30 + generatedOrders,
      },
      fixtures: {
        ...fixtures,
        invoiceOrderId: fixtures.finishedOrderIds[0],
        pendingPaymentOrderId: fixtures.pendingPaymentOrderIds[0],
      },
    };

    const resultsDir = path.join(LOADTEST_DIR, 'results');
    fs.mkdirSync(resultsDir, { recursive: true });
    fs.writeFileSync(
      path.join(resultsDir, 'seed-manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`
    );
    fs.writeFileSync(
      path.join(resultsDir, 'seed-manifest.js'),
      `export const manifest = ${JSON.stringify(manifest, null, 2)};\n`
    );

    console.log(
      `Seeded ${manifest.counts.users} users, ${manifest.counts.shops} shops, ${manifest.counts.orders} orders (${manifest.mode}).`
    );
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
