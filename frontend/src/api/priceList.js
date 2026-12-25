import { request } from './client'

export const getPriceList = (shopId) => request(`/api/priceList/${shopId}`)

export const createPriceList = (payload) =>
  request('/api/priceList', { method: 'POST', body: payload })

export const updatePriceList = (shopId, payload) =>
  request(`/api/priceList/${shopId}`, { method: 'PUT', body: payload })

export const lockPriceList = (shopId) =>
  request(`/api/priceList/${shopId}/lock`, { method: 'PATCH' })
