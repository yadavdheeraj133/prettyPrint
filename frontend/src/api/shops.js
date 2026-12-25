import { request } from './client'

export const listShops = (lat, lng) => {
  const hasCoords =
    lat !== undefined &&
    lat !== null &&
    lng !== undefined &&
    lng !== null &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng))
  const query = hasCoords
    ? `?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
    : ''
  return request(`/api/shops${query}`)
}

export const nearbyShops = (lat, lng, radius = 5) =>
  request(
    `/api/shops/nearby?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(
      lng
    )}&radius=${encodeURIComponent(radius)}`
  )

export const getMyShop = () => request('/api/shops/mine')

export const updateMyShop = (payload) =>
  request('/api/shops/mine', { method: 'PATCH', body: payload })

export const listBlockedCustomers = () =>
  request('/api/shops/mine/blocked-customers')

export const blockCustomer = (customerId) =>
  request('/api/shops/mine/blocked-customers', {
    method: 'POST',
    body: { customer_id: customerId },
  })

export const unblockCustomer = (customerId) =>
  request(`/api/shops/mine/blocked-customers/${encodeURIComponent(customerId)}`, {
    method: 'DELETE',
  })
