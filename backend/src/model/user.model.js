const {pool} = require('../config/db')
 
const createUser = async(name,email,password_hash,role = 'customer',db = pool) => {
    const query = `
    INSERT INTO users(name,email,password_hash,role)
    VALUES ($1,$2,$3,$4)
    RETURNING id, email, name, role, created_at 
    `;
    const result  = await db.query(query,[name,email,password_hash,role]);
    return result.rows[0];
}


const findUserByEmail = async (email) => {
    const query = `
    SELECT id,name,email,password_hash,role FROM users
    WHERE email = $1
    `
    const result = await pool.query(query,[email])
    return result.rows[0];
}


const getUserById = async (user_id) => {
    const query = `
    SELECT id, name, email, role, created_at FROM users
    WHERE id = $1
    `
    const result = await pool.query(query, [user_id])
    return result?.rows?.[0]
}

const updatePassword = async (user_id, hashedPassword) => {
    const query = `
        UPDATE users
        SET password_hash = $1
        WHERE id = $2
        RETURNING id
    `;

    const result = await pool.query(query, [hashedPassword, user_id]);

    return result.rows[0];
};

module.exports = {createUser, findUserByEmail, getUserById, updatePassword}
