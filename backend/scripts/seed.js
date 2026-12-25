const path = require('path')
const dotenv = require('dotenv')
const bcrypt = require('bcrypt')
const { Pool } = require('pg')

dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const pool = new Pool({
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
})

const SEED_USERS = [
  { name: 'Demo Admin', email: 'admin@prettyprint.test', password: 'Admin@12345', role: 'admin' },
  { name: 'Demo Owner', email: 'owner@prettyprint.test', password: 'Owner@12345', role: 'owner' },
  { name: 'Demo Customer', email: 'customer@prettyprint.test', password: 'Customer@12345', role: 'customer' },
]

async function ensureSchema(db) {
  const required = ['users', 'shops', 'price_lists']
  const result = await db.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1)`,
    [required]
  )
  const found = new Set(result.rows.map((row) => row.table_name))
  const missing = required.filter((name) => !found.has(name))

  if (missing.length) {
    throw new Error(
      `Missing tables: ${missing.join(', ')}. Load backend/src/config/schema.sql first.`
    )
  }
}

async function upsertUser(db, user) {
  const passwordHash = await bcrypt.hash(user.password, 10)
  const existing = await db.query(
    'SELECT id FROM users WHERE email = $1',
    [user.email]
  )

  if (existing.rows[0]) {
    const updated = await db.query(
      `UPDATE users
       SET name = $2, role = $3, password_hash = $4
       WHERE id = $1
       RETURNING id, name, email, role`,
      [existing.rows[0].id, user.name, user.role, passwordHash]
    )
    return updated.rows[0]
  }

  const created = await db.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, email, role`,
    [user.name, user.email, passwordHash, user.role]
  )
  return created.rows[0]
}

async function main() {
  const client = await pool.connect()

  try {
    await ensureSchema(client)
    await client.query('BEGIN')

    for (const user of SEED_USERS) {
      const saved = await upsertUser(client, user)
      console.log(`user: ${saved.role.padEnd(8)} ${saved.email} (id ${saved.id}) password: ${user.password}`)
    }

    await client.query('COMMIT')
    console.log('Seed complete.')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

main()
  .catch((err) => {
    console.error('Seed failed:', err.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end()
  })
