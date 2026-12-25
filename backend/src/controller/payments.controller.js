const { getPayments, getPaymentByOrderId, getPaymentByOrderIdForUpdate, getPaymentByTransactionId, markPaymentReceived: markPaymentReceivedInDb, markPaymentPending } = require('../model/payments.model')
const { getOrderById, getOrderByIdForUpdate, assignTokenNumber, clearOrderToken } = require('../model/order.model')
const { generateInvoices, getInvoiceByOrderId, deleteInvoiceByOrderId } = require('../model/invoice.model')
const ownershipModel = require('../model/ownershipCheck.model')
const { withTransaction } = require('../utils/transaction')
const { orderEmitter } = require('../events/orderEvents')
const { createPaymentAudit, getPaymentAuditByShop } = require('../model/paymentAudit.model')

const TRANSACTION_ID_PATTERN = /^[A-Z0-9]{12,35}$/
const USED_TRANSACTION_MESSAGE = 'This transaction ID was already used'
const TOKEN_CONFLICT_CONSTRAINT = 'orders_shop_id_token_date_token_number_key'
const TOKEN_RETRY_ATTEMPTS = 3

const normalizeTransactionId = (value) =>
  value.trim().toUpperCase().replace(/\s+/g, '')

const conflictError = (message) => {
  const err = new Error(message)
  err.status = 409
  return err
}

const parseOrderId = (value) => {
  if (!value || !Number.isInteger(Number(value)) || Number(value) <= 0) {
    return null
  }
  return Number(value)
}

const createPayment = async (req, res, next) => {
  try {
    const { order_id, payment_method, transaction_id } = req.body
    let userId = req.user.id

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
    const amount = getOrderId.total_price;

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

    if (
      typeof transaction_id !== 'string' ||
      transaction_id.trim().length === 0
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message: "transaction ID is required",
        })
    }

    const normalizedTransactionId = normalizeTransactionId(transaction_id)

    if (!TRANSACTION_ID_PATTERN.test(normalizedTransactionId)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "transaction ID must be 12 to 35 letters or numbers",
        })
    }

    const allowedMethods = ["qr", "upi"]

     if (!allowedMethods.includes(payment_method)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "invalid payment methods. valid payment methods are QR and upi ",
        })
    }

    const payment_status = "pending";

    for (let attempt = 1; attempt <= TOKEN_RETRY_ATTEMPTS; attempt += 1) {
      try {
        const result = await withTransaction(async (db) => {
          const lockedOrder = await getOrderByIdForUpdate(order_id, db)

          if (!lockedOrder) {
            throw conflictError("order not found")
          }

          if (lockedOrder.status === 'cancelled') {
            throw conflictError("order is cancelled")
          }

          const usedTransaction = await getPaymentByTransactionId(normalizedTransactionId, db)

          if (usedTransaction) {
            throw conflictError(USED_TRANSACTION_MESSAGE)
          }

          const existingPayment = await getPaymentByOrderId(order_id, db)

          if (existingPayment) {
            throw conflictError("payment already exists for this order")
          }

          const createdPayment = await getPayments(
            order_id,
            amount,
            payment_method,
            payment_status,
            normalizedTransactionId,
            db
          )

          return { payment: createdPayment, order: lockedOrder }
        })

        if (result.order) {
          orderEmitter.emit("orderStatusUpdated", {
            order_id: result.order.id,
            customer_id: result.order.customer_id,
            shop_id: result.order.shop_id,
            status: result.order.status,
            token_number: result.order.token_number ?? null,
            payment_status: payment_status
          })
        }

        return res
          .status(201)
          .json({
            success: true,
            message: "payment created successfully",
            data: result.payment
          })
      } catch (err) {
        const tokenConflict = err.code === '23505' && err.constraint === TOKEN_CONFLICT_CONSTRAINT

        if (tokenConflict && attempt < TOKEN_RETRY_ATTEMPTS) {
          continue
        }

        if (
          err.code === '23505' &&
          (err.constraint === 'payments_transaction_id_normalized_unique' ||
            err.constraint === 'payments_transaction_id_key')
        ) {
          return res
            .status(409)
            .json({
              success: false,
              message: USED_TRANSACTION_MESSAGE,
            })
        }

        if (err.code === '23505' && err.constraint === 'payments_order_id_key') {
          return res
            .status(409)
            .json({
              success: false,
              message: "payment already exists for this order",
            })
        }

        throw err
      }
    }

  } catch (err) {
    next(err)
  }
}

const getPayment = async (req, res, next) => {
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
    const isShopOwner = await ownershipModel.isOrderShopOwner(orderId, req.user.id)

    if (!isCustomer && !isShopOwner) {
      return res.status(403).json({
        success: false,
        message: 'you are not authorized to view this payment'
      })
    }

    const payment = await getPaymentByOrderId(orderId)

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: 'payment not found for this order'
      })
    }

    return res.status(200).json({
      success: true,
      data: payment
    })
  } catch (err) {
    next(err)
  }
}

const markPaymentReceived = async (req, res, next) => {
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

    const isOwner = await ownershipModel.isOrderShopOwner(orderId, req.user.id)

    if (!isOwner) {
      return res.status(403).json({
        success: false,
        message: 'you are not authorized to update this payment'
      })
    }

    if (order.status === 'cancelled') {
      return res.status(409).json({
        success: false,
        message: 'order is cancelled'
      })
    }

    const payment = await getPaymentByOrderId(orderId)

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: 'payment not found for this order'
      })
    }

    if (payment.payment_status === 'paid') {
      return res.status(409).json({
        success: false,
        message: 'payment is already marked received'
      })
    }

    if (payment.payment_status !== 'pending') {
      return res.status(409).json({
        success: false,
        message: `payment status is ${payment.payment_status}`
      })
    }

    const result = await withTransaction(async (db) => {
      const lockedOrder = await getOrderByIdForUpdate(orderId, db)

      if (!lockedOrder) {
        const err = new Error('order not found')
        err.status = 404
        throw err
      }

      if (lockedOrder.status === 'cancelled') {
        throw conflictError('order is cancelled')
      }

      if (lockedOrder.status !== 'received') {
        throw conflictError('payment can only be confirmed before printing starts')
      }

      const lockedPayment = await getPaymentByOrderIdForUpdate(orderId, db)

      if (!lockedPayment) {
        const err = new Error('payment not found for this order')
        err.status = 404
        throw err
      }

      if (lockedPayment.payment_status === 'paid') {
        throw conflictError('payment is already marked received')
      }

      if (lockedPayment.payment_status !== 'pending') {
        throw conflictError(`payment status is ${lockedPayment.payment_status}`)
      }

      const paidPayment = await markPaymentReceivedInDb(orderId, db)
      const tokenizedOrder = await assignTokenNumber(orderId, lockedOrder.shop_id, db)
      const tokenNumber =
        tokenizedOrder?.token_number ??
        lockedOrder.token_number ??
        null

      const existingInvoice = await getInvoiceByOrderId(orderId, db)

      if (!existingInvoice) {
        await generateInvoices(
          orderId,
          paidPayment.id,
          `INV-${Date.now()}`,
          lockedOrder.total_price,
          lockedOrder.total_price,
          db
        )
      }

      await createPaymentAudit({
        order_id: orderId,
        shop_id: lockedOrder.shop_id,
        user_id: req.user.id,
        action: 'confirmed',
        transaction_id: paidPayment.transaction_id ?? lockedPayment.transaction_id,
        amount: paidPayment.amount ?? lockedPayment.amount ?? lockedOrder.total_price,
        token_number: tokenNumber
      }, db)

      return {
        paidPayment,
        order: lockedOrder,
        tokenNumber
      }
    })

    orderEmitter.emit("orderStatusUpdated", {
      order_id: Number(orderId),
      customer_id: result.order.customer_id ?? order.customer_id,
      shop_id: result.order.shop_id ?? order.shop_id,
      status: 'received',
      token_number: result.tokenNumber,
      payment_status: 'paid'
    })

    return res.status(200).json({
      success: true,
      message: 'payment marked received successfully',
      data: {
        ...result.paidPayment,
        token_number: result.tokenNumber
      }
    })
  } catch (err) {
    next(err)
  }
}

const undoPayment = async (req, res, next) => {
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

    const isOwner = await ownershipModel.isOrderShopOwner(orderId, req.user.id)

    if (!isOwner) {
      return res.status(403).json({
        success: false,
        message: 'you are not authorized to update this payment'
      })
    }

    const result = await withTransaction(async (db) => {
      const lockedOrder = await getOrderByIdForUpdate(orderId, db)

      if (!lockedOrder) {
        const err = new Error('order not found')
        err.status = 404
        throw err
      }

      if (lockedOrder.status !== 'received') {
        throw conflictError('undo is only possible before printing starts')
      }

      const lockedPayment = await getPaymentByOrderIdForUpdate(orderId, db)

      if (!lockedPayment) {
        const err = new Error('payment not found for this order')
        err.status = 404
        throw err
      }

      if (lockedPayment.payment_status !== 'paid') {
        throw conflictError('payment is not confirmed')
      }

      if (!lockedPayment.undo_allowed) {
        throw conflictError('undo window has expired')
      }

      const tokenNumber = lockedOrder.token_number ?? null
      const pendingPayment = await markPaymentPending(orderId, db)

      await clearOrderToken(orderId, db)
      await deleteInvoiceByOrderId(orderId, db)

      await createPaymentAudit({
        order_id: orderId,
        shop_id: lockedOrder.shop_id,
        user_id: req.user.id,
        action: 'undone',
        transaction_id: lockedPayment.transaction_id,
        amount: lockedPayment.amount ?? lockedOrder.total_price,
        token_number: tokenNumber
      }, db)

      return {
        pendingPayment: pendingPayment || {
          ...lockedPayment,
          payment_status: 'pending'
        },
        order: lockedOrder
      }
    })

    orderEmitter.emit("orderStatusUpdated", {
      order_id: Number(orderId),
      customer_id: result.order.customer_id ?? order.customer_id,
      shop_id: result.order.shop_id ?? order.shop_id,
      status: 'received',
      token_number: null,
      payment_status: 'pending'
    })

    return res.status(200).json({
      success: true,
      message: 'payment confirmation undone',
      data: {
        ...result.pendingPayment,
        token_number: null
      }
    })
  } catch (err) {
    next(err)
  }
}

const getPaymentAudit = async (req, res, next) => {
  try {
    const { shop_id, limit } = req.query

    if (!shop_id || !Number.isInteger(Number(shop_id)) || Number(shop_id) <= 0) {
      return res.status(400).json({
        success: false,
        message: 'shop_id must be a whole number'
      })
    }

    const isOwner = await ownershipModel.isShopOwner(Number(shop_id), req.user.id)

    if (!isOwner) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to view orders for this shop'
      })
    }

    const parsedLimit = Number(limit)
    const safeLimit =
      Number.isInteger(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, 100)
        : 50

    const rows = await getPaymentAuditByShop(Number(shop_id), safeLimit)

    return res.status(200).json({
      success: true,
      data: rows
    })
  } catch (err) {
    next(err)
  }
}

module.exports = { createPayment, getPayment, markPaymentReceived, undoPayment, getPaymentAudit }
