const express = require('express');
const {createShop,listShops,getNearbyShops,getMyShop,updateMyShop,updateMyShopPayment,getMyShopQr,getBlockedCustomers,blockShopCustomer,unblockShopCustomer} = require('../controller/shop.controller')
const {auth} = require('../middleware/auth.middleware')
const {authorizeRoles} = require('../middleware/authorizeRole.middleware')
const {qrUpload} = require('../middleware/qrUpload.middleware')

const router = express.Router();

router.get('/mine/payment/qr',auth,authorizeRoles("owner"),getMyShopQr)
router.put('/mine/payment',auth,authorizeRoles("owner"),qrUpload.single('qr'),updateMyShopPayment)
router.get('/mine/blocked-customers',auth,authorizeRoles("owner"),getBlockedCustomers)
router.post('/mine/blocked-customers',auth,authorizeRoles("owner"),blockShopCustomer)
router.delete('/mine/blocked-customers/:customerId',auth,authorizeRoles("owner"),unblockShopCustomer)
router.get('/mine',auth,authorizeRoles("owner"),getMyShop)
router.patch('/mine',auth,authorizeRoles("owner"),updateMyShop)
router.get('/',listShops)
router.post('/',auth,authorizeRoles("admin"),createShop)
router.get('/nearby',getNearbyShops)

module.exports = router;
