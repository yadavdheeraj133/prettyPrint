const rateLimit = require('express-rate-limit');

const skipLoadtest = () =>
    process.env.NODE_ENV === 'loadtest' &&
    process.env.LOADTEST_DISABLE_AUTH_RATE_LIMIT === 'true';

const signUpRateLimiter = rateLimit({
    windowMs : 60*60*1000,
    limit : 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: skipLoadtest,
    message : {
        message: 'Too many signUp attempts. Please try again later.'
    }
})


const logInRateLimiter = rateLimit({
    windowMs : 15*60*1000,
    limit : 15,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: skipLoadtest,
    message : {
        message : "Too many login attemps. Please try again later"
    }
})

module.exports = {signUpRateLimiter, logInRateLimiter}