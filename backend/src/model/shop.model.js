const {pool} = require('../config/db')

const createShop = async(owner_id, name, address, latitude, longitude, db = pool) => {
  const query = `
  INSERT INTO shops (owner_id, name, address, latitude, longitude, is_open)
  VALUES ($1,$2,$3,$4,$5,FALSE)
  RETURNING *
  `;
const result = await db.query(query,[owner_id, name, address, latitude, longitude])
return result.rows[0]
}

const createOwnerShop = async(owner_id, name, db = pool) => {
  const query = `
  INSERT INTO shops (owner_id, name, address, latitude, longitude, is_open)
  VALUES ($1,$2,'',NULL,NULL,FALSE)
  RETURNING *
  `;
  const result = await db.query(query, [owner_id, name])
  return result.rows[0]
}

const getShopByOwnerId = async(owner_id, db = pool) => {
  const query = `
  SELECT * FROM shops
  WHERE owner_id = $1
  ORDER BY created_at ASC, id ASC
  LIMIT 1
  `;
  const result = await db.query(query, [owner_id])
  return result.rows[0]
}

const getShopById = async(shop_id, db = pool) => {
  const query = `
  SELECT * FROM shops
  WHERE id = $1
  `;
  const result = await db.query(query, [shop_id])
  return result.rows[0]
}

const updateShop = async(shop_id, { name, address, latitude, longitude, is_open }, db = pool) => {
  const query = `
  UPDATE shops
  SET name = $1,
      address = $2,
      latitude = $3,
      longitude = $4,
      is_open = $5
  WHERE id = $6
  RETURNING *
  `;
  const result = await db.query(query, [name, address, latitude, longitude, is_open, shop_id])
  return result.rows[0]
}

const updateShopPayment = async(shop_id, upi_id, qr_image, db = pool) => {
  const query = `
  UPDATE shops
  SET upi_id = $1,
      qr_image = $2
  WHERE id = $3
  RETURNING *
  `;
  const result = await db.query(query, [upi_id, qr_image, shop_id])
  return result.rows[0]
}

const getShopByUpiId = async(upi_id, exclude_shop_id, db = pool) => {
  const query = `
  SELECT id, name FROM shops
  WHERE lower(upi_id) = $1
    AND id <> $2
  LIMIT 1
  `;
  const result = await db.query(query, [upi_id, exclude_shop_id])
  return result.rows[0]
}

const isCustomerBlocked = async (shop_id, customer_id, db = pool) => {
  const query = `
  SELECT 1 FROM shop_blocked_customers
  WHERE shop_id = $1 AND customer_id = $2
  `;
  const result = await db.query(query, [shop_id, customer_id])
  return result.rows.length > 0
}

const blockCustomer = async (shop_id, customer_id) => {
  const query = `
  INSERT INTO shop_blocked_customers (shop_id, customer_id)
  VALUES ($1, $2)
  ON CONFLICT (shop_id, customer_id) DO NOTHING
  RETURNING *
  `;
  const result = await pool.query(query, [shop_id, customer_id])
  return result.rows[0]
}

const unblockCustomer = async (shop_id, customer_id) => {
  const query = `
  DELETE FROM shop_blocked_customers
  WHERE shop_id = $1 AND customer_id = $2
  RETURNING *
  `;
  const result = await pool.query(query, [shop_id, customer_id])
  return result.rows[0]
}

const getBlockedCustomers = async (shop_id) => {
  const query = `
  SELECT b.customer_id, u.name
  FROM shop_blocked_customers b
  JOIN users u ON u.id = b.customer_id
  WHERE b.shop_id = $1
  ORDER BY b.created_at DESC
  `;
  const result = await pool.query(query, [shop_id])
  return result.rows
}

const getAllShops = async() => {
    const query = `
    SELECT id, name, address, latitude, longitude, is_open, upi_id, qr_image, created_at
    FROM shops 
    WHERE is_open = true
     ORDER BY created_at DESC
    `
    const result = await pool.query(query)
    return result.rows;
}

const getNearbyShops = async (lat, lng, radius) => {
    const query = `
        SELECT * FROM (
            SELECT id, name, address, latitude, longitude, is_open, upi_id, qr_image, created_at,
                (6371 * ACOS(LEAST(1,
                    COS(RADIANS($1)) * COS(RADIANS(latitude)) *
                    COS(RADIANS(longitude) - RADIANS($2)) +
                    SIN(RADIANS($1)) * SIN(RADIANS(latitude))
                ))) AS distance_km
            FROM shops
            WHERE is_open = TRUE
              AND latitude IS NOT NULL
              AND longitude IS NOT NULL
        ) AS nearby
        WHERE distance_km <= $3
        ORDER BY distance_km
    `;
    const result = await pool.query(query, [lat, lng, radius]);
    return result.rows;

  
};

module.exports = {createShop, createOwnerShop, getShopByOwnerId, getShopById, updateShop, updateShopPayment, getShopByUpiId, isCustomerBlocked, blockCustomer, unblockCustomer, getBlockedCustomers, getAllShops, getNearbyShops}
