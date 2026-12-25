const {pool} = require('../config/db')

const createResetToken = async(user_id,token_hash,expires_at) => {
    const query = `
     INSERT INTO password_reset_tokens (user_id,token_hash,expires_at)
     VALUES($1,$2,$3)
     RETURNING *
    `
    const result = await pool.query(query,[user_id,token_hash,expires_at])
    return result.rows[0]
}

const getResetToken = async(token_hash) => {
 const query = `
 SELECT * FROM password_reset_tokens
 WHERE token_hash = $1
 `
 const result = await pool.query(query,[token_hash])
 return result.rows[0]
}


const markTokenAsUsed = async(token_hash) => {
const query = `
UPDATE password_reset_tokens
SET used_at = now()
WHERE token_hash = $1
AND used_at IS NULL
RETURNING *
`
const result = await pool.query(query,[token_hash]);
return result.rows[0];
}


const invalidateUserTokens = async(user_id) => {
const query = `
UPDATE password_reset_tokens
SET used_at = now()
WHERE user_id = $1
AND used_at IS NULL
RETURNING *
`
const result = await pool.query(query, [user_id]);
return result.rows;

}

module.exports = {createResetToken, getResetToken, markTokenAsUsed, invalidateUserTokens}
