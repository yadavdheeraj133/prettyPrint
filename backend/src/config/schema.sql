-- Reset (development only; this removes old data)
-- DROP TABLE IF EXISTS orders, price_lists, shops, users CASCADE;
-- DROP TYPE IF EXISTS order_status, user_role;

-- Types
CREATE TYPE user_role AS ENUM ('customer', 'owner', 'admin');
CREATE TYPE order_status AS ENUM ('received', 'printing', 'ready', 'picked_up', 'cancelled');

-- Users
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'customer',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);


-- Shops (latitude and longitude are used to find nearby shops)
CREATE TABLE shops (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  name VARCHAR(120) NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  latitude NUMERIC(9,6) CHECK (latitude BETWEEN -90 AND 90),
  longitude NUMERIC(9,6) CHECK (longitude BETWEEN -180 AND 180),
  is_open BOOLEAN NOT NULL DEFAULT FALSE,
  upi_id TEXT,
  qr_image TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Price lists (one per shop)
CREATE TABLE price_lists (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER UNIQUE NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  bw_per_page NUMERIC(6,2) NOT NULL CHECK (bw_per_page > 0),
  color_per_page NUMERIC(6,2) NOT NULL CHECK (color_per_page > 0),
  double_side_extra NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (double_side_extra >= 0),
  a3_per_page NUMERIC(6,2) NOT NULL CHECK (a3_per_page > 0),
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  locked_at TIMESTAMP
);

-- Orders
CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  token_number INTEGER,
  token_date DATE NOT NULL DEFAULT CURRENT_DATE,
  file_url TEXT,
  original_name TEXT,
  pages INTEGER NOT NULL CHECK (pages > 0),
  copies INTEGER NOT NULL DEFAULT 1 CHECK (copies > 0),
  is_color BOOLEAN NOT NULL DEFAULT FALSE,
  is_double_sided BOOLEAN NOT NULL DEFAULT FALSE,
  paper_size VARCHAR(5) NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4', 'A3')),
  rate_per_page NUMERIC(6,2) NOT NULL,
  total_price NUMERIC(10,2) NOT NULL,
  status order_status NOT NULL DEFAULT 'received',
  hidden_by_customer BOOLEAN NOT NULL DEFAULT FALSE,
  hidden_by_shop BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (shop_id, token_date, token_number)
);

CREATE TABLE payments (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(30) NOT NULL,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded')),
    transaction_id VARCHAR(255) UNIQUE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE invoices (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    payment_id INTEGER UNIQUE REFERENCES payments(id) ON DELETE SET NULL,
    invoice_number VARCHAR(50) UNIQUE NOT NULL,
    subtotal NUMERIC(10,2) NOT NULL CHECK (subtotal >= 0),
    total_amount NUMERIC(10,2) NOT NULL CHECK (total_amount >= 0),
    issued_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE refresh_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  revoked_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE payment_audit (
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

CREATE TABLE shop_blocked_customers (
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (shop_id, customer_id)
);


CREATE TABLE password_reset_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_orders_shop_status ON orders (shop_id, status);
CREATE INDEX idx_orders_customer ON orders (customer_id);
CREATE INDEX idx_shops_location ON shops (latitude, longitude);
CREATE UNIQUE INDEX shops_upi_id_lower_unique ON shops (lower(upi_id)) WHERE upi_id IS NOT NULL;
CREATE UNIQUE INDEX payments_transaction_id_normalized_unique ON payments (upper(regexp_replace(transaction_id, '\s+', '', 'g'))) WHERE transaction_id IS NOT NULL;
CREATE INDEX idx_payment_audit_shop_created ON payment_audit (shop_id, created_at DESC);
CREATE INDEX idx_payment_audit_order ON payment_audit (order_id);
CREATE INDEX idx_shop_blocked_customers_customer ON shop_blocked_customers (customer_id);

-- Check tables:
-- psql -U postgres -h localhost -d prettyprint -c "\dt"