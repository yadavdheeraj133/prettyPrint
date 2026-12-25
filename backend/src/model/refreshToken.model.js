const { pool } = require('../config/db')

const createRefreshToken = async (user_id, token_hash, expires_at) => {
  const query = `
  INSERT INTO refresh_tokens (user_id,token_hash,expires_at)
  VALUES($1,$2,$3)
  RETURNING *
`
  const result = await pool.query(query, [user_id, token_hash, expires_at]);
  return result.rows[0]
}


const getHashedToken = async (token_hash) => {
  const query = `
  SELECT * FROM refresh_tokens
  WHERE token_hash = $1
  `
  const result = await pool.query(query, [token_hash])
  return result.rows[0]
}


const revokeRefreshToken = async (token_hash) => {
  const query = `
        UPDATE refresh_tokens
        SET revoked_at = NOW()
        WHERE token_hash = $1
        AND revoked_at IS NULL
        RETURNING *
    `;
  const result = await pool.query(query, [token_hash]);
  return result.rows[0];
};

module.exports = {
  createRefreshToken,
  getHashedToken,
  revokeRefreshToken
};