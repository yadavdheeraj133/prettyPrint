CREATE TABLE IF NOT EXISTS payment_audit (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  action VARCHAR(20) NOT NULL CHECK (action IN ('confirmed', 'undone')),
  transaction_id VARCHAR(255),
  amount NUMERIC(10,2) NOT NULL,
  token_number INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_audit_shop_created
  ON payment_audit (shop_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_audit_order
  ON payment_audit (order_id);
