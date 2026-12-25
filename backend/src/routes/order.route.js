const express = require("express")
const {createOrder,listOrders,getOrderSummary,listWaitingOrders,updateStatus,previewFile,downloadFile,getPaymentInfo,getPaymentInfoQr,hideSelectedOrders,hideFinishedOrders,hideSelectedShopOrders,hideFinishedShopOrders} = require('../controller/order.controller')
const {auth} = require('../middleware/auth.middleware')
const {authorizeRoles} = require('../middleware/authorizeRole.middleware')
const {upload}  = require('../middleware/upload.middleware')

const router = express.Router();

router.post('/',auth,authorizeRoles("customer"),upload.single("file"),createOrder)
router.get('/summary',auth,authorizeRoles("owner"),getOrderSummary)
router.get('/waiting',auth,authorizeRoles("owner"),listWaitingOrders)
router.get('/:orderId/payment-info', auth, getPaymentInfo)
router.get('/:orderId/payment-info/qr', auth, getPaymentInfoQr)
router.get('/:orderId/preview', auth, previewFile)
router.get('/:orderId/download', auth, downloadFile)
router.get('/',auth,authorizeRoles("customer","owner","admin"),listOrders)
router.patch('/hide',auth,authorizeRoles("customer"), hideSelectedOrders);
router.patch('/hide-finished',auth,authorizeRoles("customer"), hideFinishedOrders);
router.patch('/shop/hide',auth,authorizeRoles("owner"), hideSelectedShopOrders);
router.patch('/shop/hide-finished',auth,authorizeRoles("owner"), hideFinishedShopOrders);
router.patch('/:orderId/status',auth,authorizeRoles("owner"), updateStatus);

module.exports = router;
