const {pool}  = require('../config/db')

const getPayments = async(order_id,amount,payment_method,payment_status,transaction_id,db = pool) => {
const query = `
INSERT INTO payments (order_id,amount,payment_method,payment_status,transaction_id)
VALUES($1,$2,$3,$4,$5)
RETURNING *
` 
const result = await db.query(query,[order_id,amount,payment_method,payment_status,transaction_id])
return result.rows[0]
}


const getPaymentByOrderId = async (order_id, db = pool) => {
    const query = `
    SELECT * FROM payments
    WHERE order_id = $1
    `
    const result = await db.query(query,[order_id])
    return result.rows[0]

}
const getPaymentByOrderIdForUpdate = async (order_id, db = pool) => {
    const query = `
    SELECT *,
           (updated_at > NOW() - INTERVAL '2 minutes') AS undo_allowed
    FROM payments
    WHERE order_id = $1
    FOR UPDATE
    `
    const result = await db.query(query, [order_id])
    return result.rows[0]
}
const getPaymentByTransactionId = async (transaction_id, db = pool) => {
    const query = `
    SELECT * FROM payments
    WHERE upper(regexp_replace(transaction_id, '\\s+', '', 'g')) = $1
    LIMIT 1
    `
    const result = await db.query(query, [transaction_id])
    return result.rows[0]
}
const markPaymentReceived = async (order_id, db = pool) => {
    const query = `
    UPDATE payments
    SET payment_status = 'paid',
        updated_at = NOW()
    WHERE order_id = $1
    RETURNING *
    `
    const result = await db.query(query, [order_id])
    return result.rows[0]
}

const markPaymentPending = async (order_id, db = pool) => {
    const query = `
    UPDATE payments
    SET payment_status = 'pending',
        updated_at = NOW()
    WHERE order_id = $1
    RETURNING *
    `
    const result = await db.query(query, [order_id])
    return result.rows[0]
}

module.exports = {getPayments, getPaymentByOrderId, getPaymentByOrderIdForUpdate, getPaymentByTransactionId, markPaymentReceived, markPaymentPending}