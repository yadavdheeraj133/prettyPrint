import { ApiError, request, fileUrl } from './client'

export const createPayment = (payload) =>
  request('/api/payment', { method: 'POST', body: payload })

export const getPayment = (orderId) => request(`/api/payment/${orderId}`)

export const markPaymentReceived = (orderId) =>
  request(`/api/payment/${orderId}/received`, { method: 'PATCH' })

export const undoPayment = (orderId) =>
  request(`/api/payment/${orderId}/undo`, { method: 'PATCH' })

export const getPaymentAudit = (shopId, limit = 50) =>
  request(
    `/api/payment/audit?shop_id=${encodeURIComponent(shopId)}&limit=${encodeURIComponent(limit)}`
  )

export const updatePaymentSetup = (formData) =>
  request('/api/shops/mine/payment', { method: 'PUT', body: formData })

export const getPaymentInfo = (orderId) =>
  request(`/api/order/${orderId}/payment-info`)

async function fetchQrBlob(path, fallbackMessage) {
  const res = await fetch(fileUrl(path), {
    credentials: 'include',
    headers: { Accept: 'image/*' },
  })

  if (!res.ok) {
    let message = ''
    try {
      const data = await res.json()
      message = data?.message || ''
    } catch {
      message = ''
    }
    throw new ApiError(message || fallbackMessage, res.status)
  }

  return res.blob()
}

export const fetchPaymentQr = (orderId) =>
  fetchQrBlob(
    `/api/order/${orderId}/payment-info/qr`,
    'Could not load the shop QR code.'
  )

export const fetchMyShopQr = () =>
  fetchQrBlob('/api/shops/mine/payment/qr', 'Could not load your QR code.')
