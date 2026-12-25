const {pool} = require("../config/db")

const isShopOwner = async(shopId,userId) => {
    const query = `
    SELECT * FROM shops
    WHERE id = $1
    AND owner_id = $2
    `
    const result = await pool.query(query,[shopId,userId])
    return result.rows.length>0
}

const getShopOwner = async(shopId) => {
    const query = `
    SELECT owner_id FROM shops
    WHERE id = $1
    `
    const result = await pool.query(query,[shopId])
    return result.rows[0]?.owner_id;
}

const isOrderCustomer = async(orderId,userId) => {
    const query = `
    SELECT customer_id FROM orders
    WHERE id = $1
    `
   const result = await pool.query(query,[orderId])
   return result.rows[0]?.customer_id === userId;
}

const isOrderShopOwner = async(orderId,userId) => {
    const query = `
    SELECT shops.owner_id FROM orders
    JOIN shops ON orders.shop_id = shops.id
    WHERE orders.id = $1
    `
    const result = await pool.query(query,[orderId])
    return result.rows[0]?.owner_id === userId
}

module.exports = {isShopOwner,getShopOwner,isOrderCustomer,isOrderShopOwner}