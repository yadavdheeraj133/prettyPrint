const express = require('express');
const {createPriceList,getPriceList,updatePriceList,lockPriceList} = require('../controller/priceList.controller')
const {auth} = require('../middleware/auth.middleware')
const {authorizeRoles} = require('../middleware/authorizeRole.middleware')

const router = express.Router();

router.get('/:shopId',getPriceList)
router.post('/',auth,authorizeRoles("owner"),createPriceList)
router.put('/:shopId',auth,authorizeRoles("owner"),updatePriceList)
router.patch('/:shopId/lock',auth,authorizeRoles("owner"),lockPriceList)

module.exports = router     