const express = require('express')
const {signup,login,refreshAccessToken,getMe,logout,forgotPassword, resetPassword} =  require('../controller/auth.controller')
const {auth} = require('../middleware/auth.middleware')
const {signUpRateLimiter,logInRateLimiter} = require('../middleware/rateLimiter.middleware')

const router = express.Router()

router.post('/',signUpRateLimiter,signup)
router.post('/login',logInRateLimiter,login)
router.get('/me',auth,getMe)
router.post('/logout',auth,logout)
router.post('/refresh', refreshAccessToken);
router.post('/forgot-password',forgotPassword)
router.post('/reset-password', resetPassword);


module.exports = router 