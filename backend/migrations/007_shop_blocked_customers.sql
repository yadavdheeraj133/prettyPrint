CREATE TABLE IF NOT EXISTS shop_blocked_customers (
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (shop_id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_shop_blocked_customers_customer
  ON shop_blocked_customers (customer_id);
