const orderModel = require('../model/order.model')
const { deleteOrderFile } = require('./fileHelpers')
const { orderEmitter } = require('../events/orderEvents')

const cancelStaleUnpaidOrders = async () => {
  const staleOrders = await orderModel.cancelStaleUnpaidOrders()

  for (const order of staleOrders) {
    if (order.file_url) {
      try {
        await deleteOrderFile(order.file_url)
        await orderModel.clearOrderFile(order.id)
      } catch (err) {
        console.error('Unpaid order file cleanup failed:', err)
      }
    }

    orderEmitter.emit('orderStatusUpdated', {
      order_id: order.id,
      customer_id: order.customer_id,
      shop_id: order.shop_id,
      status: 'cancelled',
    })
  }

  return staleOrders
}

const startUnpaidOrderCleanup = (intervalMs = 60 * 1000) => {
  const run = () => {
    cancelStaleUnpaidOrders().catch((err) => {
      console.error('Unpaid order cleanup failed:', err)
    })
  }

  run()
  const timer = setInterval(run, intervalMs)
  if (typeof timer.unref === 'function') timer.unref()
  return timer
}

module.exports = { cancelStaleUnpaidOrders, startUnpaidOrderCleanup }
