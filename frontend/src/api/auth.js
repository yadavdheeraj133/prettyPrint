import { request } from './client'

export const signup = (payload) =>
  request('/api/auth', { method: 'POST', body: payload })

export const login = (payload) =>
  request('/api/auth/login', { method: 'POST', body: payload })

export const me = () => request('/api/auth/me')

export const logout = () => request('/api/auth/logout', { method: 'POST' })

export const refresh = () => request('/api/auth/refresh', { method: 'POST' })

export const forgotPassword = (email) =>
  request('/api/auth/forgot-password', { method: 'POST', body: { email } })

export const resetPassword = (token, newPassword) =>
  request('/api/auth/reset-password', {
    method: 'POST',
    body: { token, newPassword },
  })
