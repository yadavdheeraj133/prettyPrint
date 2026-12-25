import { request } from './client'

export const getInvoice = (orderId) => request(`/api/invoice/${orderId}`)
