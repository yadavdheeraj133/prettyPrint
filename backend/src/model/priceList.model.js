const {pool} = require('../config/db')

const createPriceList = async(shop_id,bw_per_page,color_per_page,double_side_extra,a3_per_page,db = pool)  => {
    const query = `
    INSERT INTO price_lists(shop_id,bw_per_page,color_per_page,double_side_extra,a3_per_page)
    VALUES($1,$2,$3,$4,$5)
    RETURNING * 
    `;
    
    const result = await db.query(query,[shop_id,bw_per_page,color_per_page,double_side_extra,a3_per_page])
    return result.rows[0]
}
 
const getPriceListByShop = async(shopID) => {
  const query = `
  SELECT * FROM price_lists 
  WHERE shop_id = $1
  `;

  const result = await pool.query(query,[shopID]);
  return result.rows[0];
}

const updatePriceList = async(bw_per_page,color_per_page,double_side_extra,a3_per_page,shop_id) => {
  const query = `
  UPDATE price_lists 
  SET bw_per_page = $1,
  color_per_page = $2,
  double_side_extra = $3,
  a3_per_page = $4
  WHERE shop_id = $5
  RETURNING *
  `
  const result = await pool.query(query,[bw_per_page,color_per_page,double_side_extra,a3_per_page,shop_id])
  return result.rows[0];

}

const lockPriceList = async(shopID) => {
 const query = `
 UPDATE price_lists
 SET is_locked = TRUE,
 locked_at = NOW()
 WHERE shop_id = $1
 RETURNING *
 `;

 const result = await pool.query(query,[shopID]);
 return result.rows[0];
}
module.exports = {createPriceList,getPriceListByShop,updatePriceList,lockPriceList}
