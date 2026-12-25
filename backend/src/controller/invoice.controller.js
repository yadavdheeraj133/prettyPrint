const { generateInvoices, getInvoiceByOrderId } = require('../model/invoice.model')
const { getOrderById } = require('../model/order.model')
const { getPaymentByOrderId } = require('../model/payments.model')
const ownershipModel = require('../model/ownershipCheck.model')

const parseOrderId = (value) => {
    if (!value || !Number.isInteger(Number(value)) || Number(value) <= 0) {
        return null
    }
    return Number(value)
}

const createInvoices = async (req, res, next) => {
    try {
        const { order_id} = req.body;
        const userId = req.user.id;

        if (!order_id) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "order ID is missing",
                })
        }

        if (!Number.isInteger(Number(order_id))) {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "order is not a number",
                })
        }

        const getOrderId = await getOrderById(order_id)

        if (!getOrderId) {
            return res
                .status(404)
                .json({
                    success: false,
                    message: "order not found",
                })
        }

        const customer_id = getOrderId.customer_id;

        if (Number(customer_id) !== Number(userId)) {
            return res
                .status(403)
                .json({
                    success: false,
                    message: "you are not authorize to access this order",
                })
        }

        if (getOrderId.status === 'cancelled') {
            return res
                .status(409)
                .json({
                    success: false,
                    message: "order is cancelled",
                })
        }

        const existingPayment = await getPaymentByOrderId(order_id)

        if (!existingPayment) {
            return res
                .status(404)
                .json({
                    success: false,
                    message: "payment not found for this order",
                })
        }

        const payment_status = existingPayment.payment_status

        if (payment_status !== "paid") {
            return res
                .status(400)
                .json({
                    success: false,
                    message: "payment is not paid",
                })
        }

        const existingInvoice = await getInvoiceByOrderId(order_id);

        if (existingInvoice) {
            return res.status(409).json({
                success: false,
                message: "invoice already exists for this order",
            });
        }

        const payment_id = existingPayment.id
        const invoice_number = `INV-${Date.now()}`;
        const subtotal = getOrderId.total_price;
        const total_amount = getOrderId.total_price;
        
        const result = await generateInvoices(order_id, payment_id, invoice_number, subtotal, total_amount)

        return res
            .status(201)
            .json({
                success: true,
                message: "invoice created successfully",
                data: result
            })

    } catch (err) {
        next(err)
    }
}


const getInvoice = async (req, res, next) => {
    try {
        const orderId = parseOrderId(req.params.orderId)

        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'order id must be a whole number'
            })
        }

        const order = await getOrderById(orderId)

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'order not found'
            })
        }

        const isCustomer = Number(order.customer_id) === Number(req.user.id)
        const isOwner = await ownershipModel.isOrderShopOwner(orderId, req.user.id)

        if (!isCustomer && !isOwner) {
            return res.status(403).json({
                success: false,
                message: 'you are not authorized to view this invoice'
            })
        }

        if (order.status === 'cancelled') {
            return res.status(404).json({
                success: false,
                message: 'invoice is not available for this order'
            })
        }

        const payment = await getPaymentByOrderId(orderId)

        if (!payment || payment.payment_status !== 'paid') {
            return res.status(404).json({
                success: false,
                message: 'invoice is not available for this order'
            })
        }

        const invoice = await getInvoiceByOrderId(orderId)

        if (!invoice) {
            return res.status(404).json({
                success: false,
                message: 'invoice is not available for this order'
            })
        }

        return res.status(200).json({
            success: true,
            data: {
                ...invoice,
                payment_method: payment.payment_method,
                transaction_id: payment.transaction_id
            }
        })
    } catch (err) {
        next(err)
    }
}

module.exports = { createInvoices, getInvoice }
