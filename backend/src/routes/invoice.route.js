const express = require('express');
const {createInvoices, getInvoice} = require('../controller/invoice.controller');
const {auth} = require('../middleware/auth.middleware')

const router = express.Router();

router.post('/',auth,createInvoices)
router.get('/:orderId',auth,getInvoice)

module.exports = router