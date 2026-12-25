import { ApiError, request, fileUrl } from './client'

export const createOrder = (formData) =>
  request('/api/order', { method: 'POST', body: formData })

export const listOrders = ({ customer_id, shop_id, status, date, search, page, limit, offset, group, with_total } = {}) => {
  const params = new URLSearchParams()
  if (customer_id !== undefined) params.set('customer_id', customer_id)
  if (shop_id !== undefined) params.set('shop_id', shop_id)
  if (status) params.set('status', status)
  if (date) params.set('date', date)
  if (search) params.set('search', search)
  if (page) params.set('page', page)
  if (limit) params.set('limit', limit)
  if (offset !== undefined) params.set('offset', offset)
  if (group) params.set('group', group)
  if (with_total) params.set('with_total', 'true')
  const qs = params.toString()
  return request(`/api/order${qs ? `?${qs}` : ''}`)
}

export const hideSelectedOrders = (orderIds) =>
  request('/api/order/hide', {
    method: 'PATCH',
    body: { order_ids: orderIds },
  })

export const hideFinishedOrders = () =>
  request('/api/order/hide-finished', { method: 'PATCH' })

export const hideSelectedShopOrders = (orderIds) =>
  request('/api/order/shop/hide', {
    method: 'PATCH',
    body: { order_ids: orderIds },
  })

export const hideFinishedShopOrders = () =>
  request('/api/order/shop/hide-finished', { method: 'PATCH' })

export const getOrderSummary = (shopId) =>
  request(`/api/order/summary?shop_id=${encodeURIComponent(shopId)}`)

export const listWaitingOrders = (shopId) =>
  request(`/api/order/waiting?shop_id=${encodeURIComponent(shopId)}`)

export const updateOrderStatus = (orderId, status) =>
  request(`/api/order/${orderId}/status`, {
    method: 'PATCH',
    body: { status },
  })

export const previewUrl = (orderId) => fileUrl(`/api/order/${orderId}/preview`)

export const downloadUrl = (orderId) =>
  fileUrl(`/api/order/${orderId}/download`)

export async function fetchOrderFile(orderId, mode = 'preview') {
  const res = await fetch(fileUrl(`/api/order/${orderId}/${mode}`), {
    credentials: 'include',
    headers: { Accept: '*/*' },
  })

  if (!res.ok) {
    let message = ''
    try {
      const data = await res.json()
      message = data?.message || ''
    } catch {
      message = ''
    }
    throw new ApiError(
      message ||
        (res.status === 404
          ? 'This file was deleted after the order was processed.'
          : `Could not load the file (${res.status})`),
      res.status
    )
  }

  return res.blob()
}
