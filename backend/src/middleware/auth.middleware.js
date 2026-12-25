const jwt = require('jsonwebtoken')

const auth = (req,res,next) => {
 const token = req.cookies?.accessToken;

if (!token) {
    return res
    .status(401)
    .json({
        success: false,
        message: 'please login'
    })
}

let decoded;

try {
     decoded = jwt.verify(token,process.env.ACCESS_TOKEN_SECRET)

} catch (err) {
    console.log('error message',err.message)
    return res
    .status(401)
    .json({
        success:false,
        message : 'invalid or expired token'
    })
}

 req.user = {
    id: decoded.id, role:decoded.role
}

next()
} 

module.exports = {auth}