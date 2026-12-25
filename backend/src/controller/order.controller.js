const orderModel = require('../model/order.model')
const shopModel = require('../model/shop.model')
const priceListModel = require('../model/priceList.model')
const { getPaymentByOrderId } = require('../model/payments.model')
const { isEmpty, toBoolean } = require('../utils/helpers')
const { isPaymentReady, directionsUrlFor } = require('../utils/shopSetup')
const { streamQrFile, buildUpiLink } = require('../utils/paymentQr')
const { removeFile, deleteOrderFile } = require('../utils/fileHelpers')
const ownershipModel = require('../model/ownershipCheck.model');
const { runPageCount } = require('../utils/runPageCount')
const { imageToPdf, compressPdf } = require('../utils/fileProcessor')
const { orderEmitter } = require('../events/orderEvents')
const fs = require('fs')
const path = require('path')

const parseOrderId = (value) => {
    if (!value || !Number.isInteger(Number(value)) || Number(value) <= 0) {
        return null
    }
    return Number(value)
}


const getOrderFile = async (req, res, next, { ownerOnly = false } = {}) => {
    try {
        const { orderId } = req.params
        if (!Number.isInteger(Number(orderId))) {
            res
                .status(400)
                .json({
                    success: false,
                    message: 'it is not a whole number'
                })
            return null
        }

        const order = await orderModel.getOrderById(orderId)

        if (!order) {
            res
                .status(404)
                .json({
                    success: false,
                    message: 'order not found'
                })
            return null
        }

        const isOwner = await ownershipModel.isOrderShopOwner(orderId, req.user.id)

        if (ownerOnly) {
            if (!isOwner) {
                res
                    .status(403)
                    .json({
                        success: false,
                        message: 'only the shop owner can download this file'
                    })
                return null
            }
        } else {
            const isCustomer = Number(order.customer_id) === Number(req.user.id)
            if (!isCustomer && !isOwner) {
                res
                    .status(403)
                    .json({
                        success: false,
                        message: 'order or customer is invalid'
                    })
                return null
            }
        }


        if (!order.file_url) {
            res
                .status(404)
                .json({
                    success: false,
                    message: 'file no longer available'
                })
            return null
        }

         const fullPath = path.join(__dirname, "..", "uploads", path.basename(order.file_url))

        if (!fs.existsSync(fullPath)) {
            res
                .status(404)
                .json({
                    success: false,
                    message: 'file not found in server'
                })
            return null
        }

        return { order, fullPath }

    } catch (err) {
        next(err)
    }
}

const types = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png'
}

const previewFile = async (req, res, next) => {
    try {
        const result = await getOrderFile(req, res, next)
        if (!result) {
            return null
        }

        const { order, fullPath } = result
        const ext = path.extname(order.file_url).toLowerCase()
        const contentType = types[ext]

        if (!contentType) {
           return res.status(500).json({
        success: false,
        message: 'file type is not supported'
          })
        }

        res.setHeader('content-type', contentType)
        res.setHeader('content-Disposition', 'inline')

        const stream = fs.createReadStream(fullPath)
        stream.on('error', (err) => next(err))
        stream.pipe(res)

    } catch (err) {
        next(err)
    }
}

const downloadFile = async (req, res, next) => {
    try {
        const result = await getOrderFile(req, res, next, { ownerOnly: true })
        if (!result) {
            return null
        }

        const { order, fullPath } = result;
        const ext = path.extname(order.file_url).toLowerCase()
        const contentType = types[ext]

        if (!contentType) {
         return res.status(500).json({
        success: false,
        message: 'file type is not supported'
         })
          }

        res.setHeader('content-type', contentType)
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(order.original_name)}`)
        const stream = fs.createReadStream(fullPath)
        stream.on('error', (err) => next(err))
        stream.pipe(res)


    } catch (err) {
        next(err)
    }

}

const createOrder = async (req, res, next) => {
    let processedPath;
    let outputPdfPath;

    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "file is required"
            });
        }

        const { shop_id, paper_size } = req.body;
        const file = req.file;
        const customer_id = req.user.id;

        let { is_color, is_double_sided, copies } = req.body;

        is_color = toBoolean(is_color);
        is_double_sided = toBoolean(is_double_sided);

        // Default copies = 1
        const copie = isEmpty(copies) ? 1 : copies;

        // Helper to clean up both files
        const cleanupFiles = async () => {
            await Promise.allSettled([
                removeFile(file.path),
                processedPath ? removeFile(processedPath) : Promise.resolve()
            ]);
        };

        // Required field validation
        if (isEmpty(customer_id) || isEmpty(shop_id)) {
            await cleanupFiles();

            return res.status(400).json({
                success: false,
                message: 'Required fields should not be empty'
            });
        }

        // Integer validation
        if (
            !Number.isInteger(Number(customer_id)) ||
            !Number.isInteger(Number(shop_id)) ||
            !Number.isInteger(Number(copie))
        ) {
            await cleanupFiles();

            return res.status(400).json({
                success: false,
                message: 'IDs and copies must be whole numbers'
            });
        }

        // Positive number validation
        if (
            Number(customer_id) <= 0 ||
            Number(shop_id) <= 0 ||
            Number(copie) <= 0
        ) {
            await cleanupFiles();

            return res.status(400).json({
                success: false,
                message: 'IDs and pages must be greater than 0'
            });
        }

        // Boolean validation
        if (
            typeof is_color !== 'boolean' ||
            typeof is_double_sided !== 'boolean'
        ) {
            await cleanupFiles();

            return res.status(400).json({
                success: false,
                message: 'is_color and is_double_sided must be boolean'
            });
        }

        // Paper size validation
        if (!['A4', 'A3'].includes(paper_size)) {
            await cleanupFiles();

            return res.status(400).json({
                success: false,
                message: 'paper_size must be A4 or A3'
            });
        }

        const shop = await shopModel.getShopById(Number(shop_id));

        if (!shop) {
            await cleanupFiles();

            return res.status(404).json({
                success: false,
                message: 'shop not found'
            });
        }

        if (!shop.is_open) {
            await cleanupFiles();

            return res.status(400).json({
                success: false,
                message: 'this shop is currently closed'
            });
        }

        if (!isPaymentReady(shop)) {
            await cleanupFiles();

            return res.status(400).json({
                success: false,
                message: 'this shop is not ready for payments yet'
            });
        }

        const blocked = await shopModel.isCustomerBlocked(
            Number(shop_id),
            Number(customer_id)
        );

        if (blocked) {
            await cleanupFiles();

            return res.status(403).json({
                success: false,
                message: 'This shop is not accepting your orders'
            });
        }

        // Prepare file paths
        const imagePath = file.path;

        const processedFilename =
            `${path.parse(file.filename).name}-processed.pdf`;

        outputPdfPath = path.join(
            path.dirname(file.path),
            processedFilename
        );

        // Child Process: Convert image or compress PDF
        try {
            if (file.mimetype === 'application/pdf') {
                processedPath = await compressPdf(
                    imagePath,
                    outputPdfPath
                );
            }
            else if (
                file.mimetype === 'image/jpeg' ||
                file.mimetype === 'image/png'
            ) {
                processedPath = await imageToPdf(
                    imagePath,
                    outputPdfPath
                );
            }
            else {
                await cleanupFiles();

                return res.status(400).json({
                    success: false,
                    message: 'Unsupported file type'
                });
            }

        } catch (err) {
            await cleanupFiles();

            console.log('File processing error:', err.message);

            return res.status(500).json({
                success: false,
                message: 'File processing failed'
            });
        }

        // Worker Thread: Count PDF pages
        let pages;

        try {
            pages = await runPageCount(processedPath);
        } catch (err) {
            await cleanupFiles();

            console.log("Page count error:", err.message);

            return res.status(400).json({
                success: false,
                message: "Could not read the PDF"
            });
        }

        // Get shop price list
        const priceList =
            await priceListModel.getPriceListByShop(shop_id);

        if (!priceList) {
            await cleanupFiles();

            return res.status(404).json({
                success: false,
                message: 'Price list not found for this shop'
            });
        }

        // Calculate rate per page
        let rate_per_page;

        if (paper_size === 'A3') {
            rate_per_page = Number(priceList.a3_per_page);
        } else {
            rate_per_page = is_color
                ? Number(priceList.color_per_page)
                : Number(priceList.bw_per_page);
        }

        if (is_double_sided) {
            rate_per_page += Number(priceList.double_side_extra);
        }

        // Validate database prices
        if (!Number.isFinite(rate_per_page) || rate_per_page < 0) {
            await cleanupFiles();

            return res.status(500).json({
                success: false,
                message: 'Invalid shop pricing configuration'
            });
        }

        // Calculate total price
        const total_price =
            rate_per_page * pages * Number(copie);

        // Create order
        const order = await orderModel.createOrder(
            Number(customer_id),
            Number(shop_id),
            processedFilename,
            file.originalname,
            pages,
            Number(copie),
            is_color,
            is_double_sided,
            paper_size,
            rate_per_page,
            total_price
        );

        // Delete original upload after successful order creation
        try {
          await removeFile(imagePath);
           } catch (err) {
            console.error('Could not delete original upload:', err);
              }

        return res.status(201).json({
            success: true,
            message: 'Order created successfully',
            data: order
        });

    } catch (error) {
        // Delete files if an unexpected error occurs
        if (req.file) {
            await Promise.allSettled([
                removeFile(req.file.path),
                processedPath ? removeFile(processedPath) : Promise.resolve()
            ]);
        }

        next(error);
    }
};

const listOrders = async (req, res, next) => {
    try {
        const { customer_id, shop_id, status, date, search, page, limit, offset, group, with_total } = req.query;

        if (isEmpty(customer_id) && isEmpty(shop_id)) {
            return res.status(400).json({
                success: false,
                message: 'customer_id or shop_id is required'
            });
        }

        if (!isEmpty(customer_id) && !Number.isInteger(Number(customer_id))) {
            return res.status(400).json({
                success: false,
                message: 'customer_id must be a whole number'
            });
        }

        if (!isEmpty(shop_id) && !Number.isInteger(Number(shop_id))) {
            return res.status(400).json({
                success: false,
                message: 'shop_id must be a whole number'
            });
        }

        const validStatuses = ['received', 'printing', 'ready', 'picked_up', 'cancelled'];
        if (!isEmpty(status) && !validStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'status must be received, printing, ready, picked_up or cancelled'
            });
        }

        if (!isEmpty(date) && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
            return res.status(400).json({
                success: false,
                message: 'date must be in YYYY-MM-DD format'
            });
        }

        if (!isEmpty(page) && (!Number.isInteger(Number(page)) || Number(page) < 1)) {
            return res.status(400).json({
                success: false,
                message: 'page must be a whole number greater than 0'
            });
        }

        if (!isEmpty(offset) && (!Number.isInteger(Number(offset)) || Number(offset) < 0)) {
            return res.status(400).json({
                success: false,
                message: 'offset must be a whole number'
            });
        }

        if (!isEmpty(limit) && (!Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 100)) {
            return res.status(400).json({
                success: false,
                message: 'limit must be a whole number between 1 and 100'
            });
        }

        if (!isEmpty(group) && !['active', 'finished'].includes(group)) {
            return res.status(400).json({
                success: false,
                message: 'group must be active or finished'
            });
        }

        if (!isEmpty(group) && isEmpty(customer_id)) {
            return res.status(400).json({
                success: false,
                message: 'group can only be used with customer_id'
            });
        }

        // Check customer ownership
        if (!isEmpty(customer_id) && Number(customer_id) !== Number(req.user.id)) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to view these orders'
            });
        }

        // Check shop ownership
        if (!isEmpty(shop_id)) {
            const isOwner = await ownershipModel.isShopOwner(
                Number(shop_id),
                req.user.id
            );

            if (!isOwner) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not authorized to view orders for this shop'
                });
            }
        }

        let orders;
        let grouped = null;
        if (!isEmpty(customer_id)) {
            if (group === 'active') {
                orders = await orderModel.getOrdersByCustomerGroup(Number(customer_id), 'active');
                grouped = { orders, has_more: false };
            } else if (group === 'finished') {
                const limitNumber = isEmpty(limit) ? 3 : Number(limit);
                const pageNumber = isEmpty(page) ? 1 : Number(page);
                const offsetNumber = isEmpty(offset)
                    ? (pageNumber - 1) * limitNumber
                    : Number(offset);
                const rows = await orderModel.getOrdersByCustomerGroup(
                    Number(customer_id),
                    'finished',
                    { limit: limitNumber + 1, offset: offsetNumber }
                );
                grouped = {
                    orders: rows.slice(0, limitNumber),
                    has_more: rows.length > limitNumber
                };
            } else {
                orders = await orderModel.getOrdersByCustomer(Number(customer_id), status);
            }
        } else {
            const pageNumber = isEmpty(page) ? 1 : Number(page);
            const limitNumber = isEmpty(limit) ? null : Number(limit);
            const filters = {
                status,
                date,
                search,
                limit: limitNumber,
                offset: limitNumber ? (pageNumber - 1) * limitNumber : 0
            };
            orders = await orderModel.getOrdersByShop(Number(shop_id), filters);
            if (with_total === 'true' || with_total === '1') {
                const total = await orderModel.countOrdersByShop(Number(shop_id), filters);
                orders = { orders, total };
            }
        }

        return res.status(200).json({
            success: true,
            data: grouped || orders
        });
    } catch (err) {
        next(err);
    }
};

const getOrderSummary = async (req, res, next) => {
    try {
        const { shop_id } = req.query;

        if (isEmpty(shop_id) || !Number.isInteger(Number(shop_id)) || Number(shop_id) <= 0) {
            return res.status(400).json({
                success: false,
                message: 'shop_id must be a whole number'
            });
        }

        const isOwner = await ownershipModel.isShopOwner(Number(shop_id), req.user.id);
        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to view orders for this shop'
            });
        }

        const summary = await orderModel.getShopSummary(Number(shop_id));

        return res.status(200).json({
            success: true,
            data: {
                orders_today: Number(summary.orders_today) || 0,
                earnings_today: Number(summary.earnings_today) || 0,
                unpaid_orders: Number(summary.unpaid_orders) || 0,
                confirmed_payments: Number(summary.confirmed_payments) || 0,
                confirmed_amount: Number(summary.confirmed_amount ?? summary.earnings_today) || 0
            }
        });
    } catch (err) {
        next(err);
    }
};

const listWaitingOrders = async (req, res, next) => {
    try {
        const { shop_id } = req.query;

        if (isEmpty(shop_id) || !Number.isInteger(Number(shop_id)) || Number(shop_id) <= 0) {
            return res.status(400).json({
                success: false,
                message: 'shop_id must be a whole number'
            });
        }

        const isOwner = await ownershipModel.isShopOwner(Number(shop_id), req.user.id);
        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to view orders for this shop'
            });
        }

        const rows = await orderModel.getWaitingOrdersByShop(Number(shop_id));
        const data = rows.map((row) => {
            const recentUnpaid = Number(row.recent_unpaid_orders) || 0;
            return {
                ...row,
                recent_unpaid_orders: recentUnpaid,
                has_unpaid_warning: recentUnpaid >= 2,
                customer_blocked: Boolean(row.customer_blocked)
            };
        });

        return res.status(200).json({
            success: true,
            data
        });
    } catch (err) {
        next(err);
    }
};

const allowedNext = {
    received: ['printing', 'cancelled'],
    printing: ['ready', 'cancelled'],
    ready: ['picked_up'],
    picked_up: [],
    cancelled: []
};

const updateStatus = async (req, res, next) => {
    try {
        const { orderId } = req.params;
        const { status } = req.body;

        if (!Number.isInteger(Number(orderId))) {
            return res.status(400).json({
                success: false,
                message: 'order id must be a whole number'
            });
        }

        const validStatuses = ['received', 'printing', 'ready', 'picked_up', 'cancelled'];
        if (isEmpty(status) || !validStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'status must be received, printing, ready, picked_up or cancelled'
            });
        }

        const order = await orderModel.getOrderById(orderId);
        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'order not found'
            });
        }

        const isOwner = await ownershipModel.isOrderShopOwner(
            Number(orderId),
            req.user.id
        );

        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to update this order'
            });
        }

        if (!allowedNext[order.status].includes(status)) {
            return res.status(409).json({
                success: false,
                message: `cannot change status from ${order.status} to ${status}`
            });
        }

        if (order.status === 'received' && status === 'printing') {
            const payment = await getPaymentByOrderId(orderId);
            if (!payment || payment.payment_status !== 'paid') {
                return res.status(409).json({
                    success: false,
                    message: 'payment must be received before printing starts'
                });
            }
        }

        const updatedOrder = await orderModel.updateOrderStatus(orderId, status);


        orderEmitter.emit("orderStatusUpdated", {
            order_id: updatedOrder.id,
            customer_id: updatedOrder.customer_id,
            shop_id: updatedOrder.shop_id,
            status: updatedOrder.status
        });

        if (status === 'ready' || status === 'cancelled') {
           try {
        if (order.file_url) {
            await deleteOrderFile(order.file_url)
            await orderModel.clearOrderFile(orderId)
        }
           } catch (err) {
        console.error('File cleanup failed:', err)
         }
            }

        return res.status(200).json({
            success: true,
            message: 'order status updated successfully',
            data: updatedOrder
        });




    } catch (err) {
        next(err);
    }
};

const parseHideOrderIds = (value) => {
    if (!Array.isArray(value) || value.length === 0) {
        return null;
    }

    const ids = [];

    for (const item of value) {
        if (
            (typeof item !== 'number' && typeof item !== 'string') ||
            String(item).trim() === ''
        ) {
            return null;
        }

        const id = Number(item);
        if (!Number.isInteger(id) || id <= 0) {
            return null;
        }

        ids.push(id);
    }

    return [...new Set(ids)];
};

const hideSelectedOrders = async (req, res, next) => {
    try {
        const orderIds = parseHideOrderIds(req.body?.order_ids);

        if (!orderIds) {
            return res.status(400).json({
                success: false,
                message: 'order_ids must be a non-empty list of whole numbers'
            });
        }

        const hidden = await orderModel.hideCustomerOrders(req.user.id, orderIds);

        if (hidden.length !== orderIds.length) {
            return res.status(400).json({
                success: false,
                message: 'Only finished orders belonging to you can be cleared'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Orders cleared',
            data: {
                hidden_count: hidden.length,
                order_ids: hidden.map((order) => order.id)
            }
        });
    } catch (err) {
        next(err);
    }
};

const hideFinishedOrders = async (req, res, next) => {
    try {
        const hidden = await orderModel.hideFinishedCustomerOrders(req.user.id);

        return res.status(200).json({
            success: true,
            message: 'Finished orders cleared',
            data: {
                hidden_count: hidden.length,
                order_ids: hidden.map((order) => order.id)
            }
        });
    } catch (err) {
        next(err);
    }
};

const hideSelectedShopOrders = async (req, res, next) => {
    try {
        const orderIds = parseHideOrderIds(req.body?.order_ids);

        if (!orderIds) {
            return res.status(400).json({
                success: false,
                message: 'order_ids must be a non-empty list of whole numbers'
            });
        }

        const found = await orderModel.getOrderByIds(orderIds);
        if (found.length !== orderIds.length) {
            return res.status(404).json({
                success: false,
                message: 'order not found'
            });
        }

        for (const order of found) {
            const isOwner = await ownershipModel.isOrderShopOwner(order.id, req.user.id);
            if (!isOwner) {
                return res.status(403).json({
                    success: false,
                    message: 'You are not authorized to hide orders for this shop'
                });
            }
        }

        if (found.some((order) => !['picked_up', 'cancelled'].includes(order.status))) {
            return res.status(400).json({
                success: false,
                message: 'Only finished orders belonging to your shop can be cleared'
            });
        }

        const hidden = await orderModel.hideShopOrders(req.user.id, orderIds);

        if (hidden.length !== orderIds.length) {
            return res.status(400).json({
                success: false,
                message: 'Only finished orders belonging to your shop can be cleared'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Orders cleared',
            data: {
                hidden_count: hidden.length,
                order_ids: hidden.map((order) => order.id)
            }
        });
    } catch (err) {
        next(err);
    }
};

const hideFinishedShopOrders = async (req, res, next) => {
    try {
        const hidden = await orderModel.hideFinishedShopOrders(req.user.id);

        return res.status(200).json({
            success: true,
            message: 'Finished orders cleared',
            data: {
                hidden_count: hidden.length,
                order_ids: hidden.map((order) => order.id)
            }
        });
    } catch (err) {
        next(err);
    }
};

const getPaymentInfo = async (req, res, next) => {
    try {
        const orderId = parseOrderId(req.params.orderId);

        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'order id must be a whole number'
            });
        }

        const order = await orderModel.getOrderById(orderId);

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'order not found'
            });
        }

        if (Number(order.customer_id) !== Number(req.user.id)) {
            return res.status(403).json({
                success: false,
                message: 'you are not authorized to view payment info for this order'
            });
        }

        if (order.status === 'cancelled') {
            return res.status(409).json({
                success: false,
                message: 'order is cancelled'
            });
        }

        const payment = await getPaymentByOrderId(orderId);

        if (payment && payment.payment_status === 'paid') {
            return res.status(409).json({
                success: false,
                message: 'order is already paid'
            });
        }

        const shop = await shopModel.getShopById(order.shop_id);

        if (!shop) {
            return res.status(404).json({
                success: false,
                message: 'shop not found'
            });
        }

        return res.status(200).json({
            success: true,
            data: {
                order_id: order.id,
                shop_id: shop.id,
                shop_name: shop.name,
                token_number: order.token_number,
                amount: order.total_price,
                upi_id: shop.upi_id || null,
                qr_url: shop.qr_image ? `/api/order/${order.id}/payment-info/qr` : null,
                upi_link: buildUpiLink({
                    upiId: shop.upi_id,
                    shopName: shop.name,
                    amount: order.total_price,
                    orderId: order.id
                }),
                shop_address: shop.address || null,
                shop_latitude: shop.latitude ?? null,
                shop_longitude: shop.longitude ?? null,
                directions_url: directionsUrlFor(shop),
                payment_ready: isPaymentReady(shop)
            }
        });
    } catch (err) {
        next(err);
    }
};

const getPaymentInfoQr = async (req, res, next) => {
    try {
        const orderId = parseOrderId(req.params.orderId);

        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'order id must be a whole number'
            });
        }

        const order = await orderModel.getOrderById(orderId);

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'order not found'
            });
        }

        const isCustomer = Number(order.customer_id) === Number(req.user.id);

        if (isCustomer) {
            if (order.status === 'cancelled') {
                return res.status(409).json({
                    success: false,
                    message: 'order is cancelled'
                });
            }

            const payment = await getPaymentByOrderId(orderId);

            if (payment && payment.payment_status === 'paid') {
                return res.status(409).json({
                    success: false,
                    message: 'order is already paid'
                });
            }
        } else {
            const isOwner = await ownershipModel.isOrderShopOwner(orderId, req.user.id);

            if (!isOwner) {
                return res.status(403).json({
                    success: false,
                    message: 'you are not authorized to view this QR code'
                });
            }
        }

        const shop = await shopModel.getShopById(order.shop_id);

        if (!shop || !shop.qr_image) {
            return res.status(404).json({
                success: false,
                message: 'no QR code available for this shop'
            });
        }

        return streamQrFile(shop.qr_image, res, next);
    } catch (err) {
        next(err);
    }
};

module.exports = { createOrder, listOrders, getOrderSummary, listWaitingOrders, updateStatus, previewFile, downloadFile, getPaymentInfo, getPaymentInfoQr, hideSelectedOrders, hideFinishedOrders, hideSelectedShopOrders, hideFinishedShopOrders };


