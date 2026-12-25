const { pool } = require('../config/db');

const createPaymentAudit = async ({
  order_id,
  shop_id,
  user_id,
  action,
  transaction_id,
  amount,
  token_number
}, db = pool) => {
  const query = `
    INSERT INTO payment_audit
      (order_id, shop_id, user_id, action, transaction_id, amount, token_number)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING *
  `;
  const result = await db.query(query, [
    order_id,
    shop_id,
    user_id,
    action,
    transaction_id ?? null,
    amount,
    token_number ?? null
  ]);
  return result.rows[0];
};

const getPaymentAuditByShop = async (shop_id, limit = 50) => {
  const query = `
    SELECT a.*, u.name AS user_name
    FROM payment_audit a
    LEFT JOIN users u ON u.id = a.user_id
    WHERE a.shop_id = $1
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT $2
  `;
  const result = await pool.query(query, [shop_id, limit]);
  return result.rows;
};

module.exports = { createPaymentAudit, getPaymentAuditByShop };
