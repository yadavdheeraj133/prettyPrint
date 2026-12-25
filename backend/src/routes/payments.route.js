const express = require('express');
const {createPayment, getPayment, markPaymentReceived, undoPayment, getPaymentAudit} = require('../controller/payments.controller');
const {auth} = require('../middleware/auth.middleware')
const {authorizeRoles} = require('../middleware/authorizeRole.middleware')

const router = express.Router()

router.post('/', auth, createPayment)
router.get('/audit', auth, authorizeRoles('owner'), getPaymentAudit)
router.get('/:orderId', auth, getPayment)
router.patch('/:orderId/received', auth, authorizeRoles('owner'), markPaymentReceived)
router.patch('/:orderId/undo', auth, authorizeRoles('owner'), undoPayment)

module.exports = router
