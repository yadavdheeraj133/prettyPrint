const { pool } = require('../config/db');

const createOrder = async (customer_id, shop_id, file_url, original_name, pages, copies, is_color, is_double_sided, paper_size, rate_per_page, total_price) => {
    const query = `
        INSERT INTO orders (customer_id, shop_id, file_url, original_name, pages, copies, is_color, is_double_sided, paper_size, rate_per_page, total_price)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING *
    `;
    const values = [customer_id, shop_id, file_url, original_name, pages, copies, is_color, is_double_sided, paper_size, rate_per_page, total_price];
    const result = await pool.query(query, values);
    return result.rows[0];
};

const assignTokenNumber = async (order_id, shop_id, db = pool) => {
    await db.query(
        "SELECT pg_advisory_xact_lock($1, (CURRENT_DATE - DATE '2000-01-01')::int)",
        [shop_id]
    );
    const query = `
        UPDATE orders
        SET token_number = GREATEST(
                COALESCE((
                    SELECT MAX(token_number)
                    FROM orders
                    WHERE shop_id = $2 AND token_date = CURRENT_DATE
                ), 0),
                COALESCE((
                    SELECT MAX(token_number)
                    FROM payment_audit
                    WHERE shop_id = $2
                      AND created_at::date = CURRENT_DATE
                ), 0)
            ) + 1,
            token_date = CURRENT_DATE
        WHERE id = $1 AND token_number IS NULL
        RETURNING *
    `;
    const result = await db.query(query, [order_id, shop_id]);
    return result.rows[0];
};

const getOrdersByCustomer  = async (customer_id, status) => {
    let query;
    let values;

    if (status) {
        query = `
        SELECT * FROM orders 
        WHERE customer_id = $1 AND status = $2 AND hidden_by_customer = FALSE
        ORDER BY created_at DESC, id DESC
        `
        values = [customer_id, status];
    } else {
        query = `
        SELECT * FROM orders 
        WHERE customer_id = $1 AND hidden_by_customer = FALSE
        ORDER BY created_at DESC, id DESC
        `
        values = [customer_id];
    }

    const result = await pool.query(query, values)
    return result.rows;
}

const getOrdersByCustomerGroup = async (customer_id, group, options = {}) => {
    const statuses = group === 'active'
        ? "'received', 'printing', 'ready'"
        : "'picked_up', 'cancelled'";
    const values = [customer_id];
    let query = `
        SELECT * FROM orders
        WHERE customer_id = $1
          AND hidden_by_customer = FALSE
          AND status IN (${statuses})
        ORDER BY created_at DESC, id DESC
    `;

    if (options.limit !== undefined && options.limit !== null) {
        values.push(options.limit);
        query += ` LIMIT $${values.length}`;
        if (options.offset !== undefined && options.offset !== null) {
            values.push(options.offset);
            query += ` OFFSET $${values.length}`;
        }
    }

    const result = await pool.query(query, values);
    return result.rows;
}

const hideCustomerOrders = async (customer_id, order_ids) => {
    const query = `
        UPDATE orders
        SET hidden_by_customer = TRUE
        WHERE customer_id = $1
          AND id = ANY($2::int[])
          AND status IN ('picked_up', 'cancelled')
          AND (
              SELECT COUNT(*) FROM orders
              WHERE customer_id = $1 AND id = ANY($2::int[])
          ) = $3
          AND (
              SELECT COUNT(*) FROM orders
              WHERE customer_id = $1 AND id = ANY($2::int[])
                AND status IN ('picked_up', 'cancelled')
          ) = $3
        RETURNING id
    `;
    const result = await pool.query(query, [customer_id, order_ids, order_ids.length]);
    return result.rows;
}

const hideFinishedCustomerOrders = async (customer_id) => {
    const query = `
        UPDATE orders
        SET hidden_by_customer = TRUE
        WHERE customer_id = $1
          AND hidden_by_customer = FALSE
          AND status IN ('picked_up', 'cancelled')
        RETURNING id
    `;
    const result = await pool.query(query, [customer_id]);
    return result.rows;
}

const buildShopOrdersFilter = (shop_id, filters = {}) => {
    const options = typeof filters === 'string' ? { status: filters } : (filters || {});
    const values = [shop_id];
    let where = 'shop_id = $1 AND token_number IS NOT NULL';

    if (options.status) {
        values.push(options.status);
        where += ` AND status = $${values.length}`;
    }

    if (options.date) {
        values.push(options.date);
        where += ` AND created_at::date = $${values.length}`;
    }

    if (options.search) {
        const term = String(options.search).trim().replace(/^#/, '');
        values.push(`%${term}%`);
        where += ` AND CAST(token_number AS TEXT) ILIKE $${values.length}`;
    }

    return { values, where };
};

const getOrdersByShop = async (shop_id, filters = {}) => {
    const options = typeof filters === 'string' ? { status: filters } : (filters || {});
    const { values, where } = buildShopOrdersFilter(shop_id, options);

    let query = `
        SELECT * FROM (
            SELECT * FROM orders
            WHERE ${where}
            ORDER BY created_at DESC, id DESC
        ) visible_orders
        WHERE hidden_by_shop = FALSE
        ORDER BY created_at DESC, id DESC
    `;

        if (options.limit) {
            values.push(options.limit);
            query += ` LIMIT $${values.length}`;
            if (options.offset !== undefined && options.offset !== null) {
                values.push(options.offset);
                query += ` OFFSET $${values.length}`;
            }
        }

    const result = await pool.query(query, values);
    return result.rows;
};

const countOrdersByShop = async (shop_id, filters = {}) => {
    const { values, where } = buildShopOrdersFilter(shop_id, filters);
    const query = `
        SELECT COUNT(*)::int AS total
        FROM orders
        WHERE ${where}
          AND hidden_by_shop = FALSE
    `;
    const result = await pool.query(query, values);
    return Number(result.rows[0]?.total) || 0;
};

const getOrderByIds = async (order_ids) => {
    const query = `
        SELECT id, shop_id, status
        FROM orders
        WHERE id = ANY($1::int[])
    `;
    const result = await pool.query(query, [order_ids]);
    return result.rows;
};

const hideShopOrders = async (owner_id, order_ids) => {
    const query = `
        UPDATE orders o
        SET hidden_by_shop = TRUE
        FROM shops s
        WHERE o.shop_id = s.id
          AND s.owner_id = $1
          AND o.id = ANY($2::int[])
          AND o.status IN ('picked_up', 'cancelled')
          AND (
              SELECT COUNT(*) FROM orders
              WHERE shop_id = s.id AND id = ANY($2::int[])
          ) = $3
          AND (
              SELECT COUNT(*) FROM orders
              WHERE shop_id = s.id AND id = ANY($2::int[])
                AND status IN ('picked_up', 'cancelled')
          ) = $3
        RETURNING o.id
    `;
    const result = await pool.query(query, [owner_id, order_ids, order_ids.length]);
    return result.rows;
};

const hideFinishedShopOrders = async (owner_id) => {
    const query = `
        UPDATE orders o
        SET hidden_by_shop = TRUE
        FROM shops s
        WHERE o.shop_id = s.id
          AND s.owner_id = $1
          AND o.hidden_by_shop = FALSE
          AND o.status IN ('picked_up', 'cancelled')
        RETURNING o.id
    `;
    const result = await pool.query(query, [owner_id]);
    return result.rows;
};

const getShopSummary = async (shop_id) => {
    const query = `
        WITH confirmed AS (
            SELECT COUNT(*)::int AS count,
                   COALESCE(SUM(p.amount), 0) AS amount
            FROM payments p
            JOIN orders o ON o.id = p.order_id
            WHERE o.shop_id = $1
              AND p.payment_status = 'paid'
              AND (p.updated_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date
                  = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
        )
        SELECT
            (SELECT COUNT(*)
             FROM orders
             WHERE shop_id = $1
               AND (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date
                   = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
               AND token_number IS NOT NULL) AS orders_today,
            (SELECT amount FROM confirmed) AS earnings_today,
            (SELECT count FROM confirmed) AS confirmed_payments,
            (SELECT amount FROM confirmed) AS confirmed_amount,
            (SELECT COUNT(*)
             FROM orders o
             LEFT JOIN payments p ON p.order_id = o.id
             WHERE o.shop_id = $1
               AND o.token_number IS NOT NULL
               AND o.status <> 'cancelled'
               AND (p.payment_status IS NULL OR p.payment_status <> 'paid')) AS unpaid_orders
    `;
    const result = await pool.query(query, [shop_id]);
    return result.rows[0] || {};
};

const getWaitingOrdersByShop = async (shop_id) => {
    const query = `
        SELECT o.*,
               p.id AS payment_id,
               p.amount AS payment_amount,
               p.payment_method,
               p.payment_status,
               p.transaction_id,
               p.created_at AS payment_submitted_at,
               (SELECT COUNT(*)
                FROM orders o2
                LEFT JOIN payments p2 ON p2.order_id = o2.id
                WHERE o2.shop_id = o.shop_id
                  AND o2.customer_id = o.customer_id
                  AND o2.status = 'cancelled'
                  AND o2.created_at > NOW() - INTERVAL '30 days'
                  AND (p2.payment_status IS NULL OR p2.payment_status <> 'paid')
               ) AS recent_unpaid_orders,
               EXISTS (
                   SELECT 1 FROM shop_blocked_customers b
                   WHERE b.shop_id = o.shop_id
                     AND b.customer_id = o.customer_id
               ) AS customer_blocked
        FROM orders o
        JOIN payments p ON p.order_id = o.id
        WHERE o.shop_id = $1
          AND o.status = 'received'
          AND o.token_number IS NULL
          AND p.payment_status = 'pending'
        ORDER BY p.created_at ASC, o.id ASC
    `;
    const result = await pool.query(query, [shop_id]);
    return result.rows;
};

const getOrderById = async (order_id) => {
    const result = await pool.query('SELECT * FROM orders WHERE id = $1', [order_id]);
    return result.rows[0];
};

const getOrderByIdForUpdate = async (order_id, db = pool) => {
    const result = await db.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [order_id]);
    return result.rows[0];
};

const updateOrderStatus = async (order_id, status) => {
    const query = `
        UPDATE orders
        SET status = $1
        WHERE id = $2
        RETURNING *
    `;
    const result = await pool.query(query, [status, order_id]);
    return result.rows[0];
};

const clearOrderFile = async (order_id) => {
const query = `
UPDATE orders
SET file_url = NULL
WHERE id = $1
RETURNING *
`
const result = await pool.query(query,[order_id])
return result.rows[0]
}

const clearOrderToken = async (order_id, db = pool) => {
    const query = `
        UPDATE orders
        SET token_number = NULL
        WHERE id = $1
        RETURNING *
    `;
    const result = await db.query(query, [order_id]);
    return result.rows[0];
}

const cancelStaleUnpaidOrders = async () => {
    const query = `
        UPDATE orders o
        SET status = 'cancelled'
        WHERE o.id IN (
            SELECT o2.id
            FROM orders o2
            LEFT JOIN payments p ON p.order_id = o2.id
            WHERE o2.status IN ('received', 'printing')
              AND o2.created_at < NOW() - INTERVAL '30 minutes'
              AND (p.payment_status IS NULL OR p.payment_status <> 'paid')
        )
        RETURNING o.id, o.customer_id, o.shop_id, o.file_url
    `;
    const result = await pool.query(query);
    return result.rows;
};

module.exports = { createOrder, assignTokenNumber, getOrdersByCustomer, getOrdersByCustomerGroup, getOrdersByShop, countOrdersByShop, getShopSummary, getWaitingOrdersByShop, getOrderById, getOrderByIdForUpdate, getOrderByIds, updateOrderStatus, clearOrderFile, clearOrderToken, cancelStaleUnpaidOrders, hideCustomerOrders, hideFinishedCustomerOrders, hideShopOrders, hideFinishedShopOrders };
