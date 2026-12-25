const {pool}  = require('../config/db')


const generateInvoices = async (order_id,payment_id,invoice_number,subtotal,total_amount, db = pool) => {
    const query = `
    INSERT INTO invoices (order_id,payment_id,invoice_number,subtotal,total_amount)
    VALUES($1,$2,$3,$4,$5)
    RETURNING *
    `
    const result = await db.query(query,[order_id,payment_id,invoice_number,subtotal,total_amount])
    return result.rows[0]
}

const getInvoiceByOrderId = async (order_id, db = pool) => {
    const query = `
    SELECT * FROM invoices
    WHERE order_id = $1
    `
    const result = await db.query(query,[order_id])
    return result.rows[0]

}

const deleteInvoiceByOrderId = async (order_id, db = pool) => {
    const query = `
    DELETE FROM invoices
    WHERE order_id = $1
    RETURNING *
    `
    const result = await db.query(query, [order_id])
    return result.rows[0]
}

module.exports = {generateInvoices,getInvoiceByOrderId,deleteInvoiceByOrderId}