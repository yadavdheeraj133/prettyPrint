export const BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(
  /\/$/,
  ''
)

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message || 'Something went wrong')
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

let refreshPromise = null

async function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = fetch(`${BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => null)
          throw new ApiError(data?.message || 'Session expired', res.status, data)
        }
        return true
      })
      .finally(() => {
        refreshPromise = null
      })
  }
  return refreshPromise
}

function isFormData(value) {
  return typeof FormData !== 'undefined' && value instanceof FormData
}

async function parseBody(res) {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/**
 * Fetch wrapper. Always sends cookies, retries once after refreshing a 401.
 * Resolves with `body.data` when present, otherwise the parsed body.
 */
export async function request(path, options = {}, allowRetry = true) {
  const headers = new Headers(options.headers || {})
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')

  let body = options.body
  if (body && !isFormData(body) && typeof body !== 'string') {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(body)
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    credentials: 'include',
    ...options,
    headers,
    body,
  })

  const data = await parseBody(res)

  if (res.status === 401 && allowRetry && !path.includes('/api/auth/refresh')) {
    try {
      await refreshSession()
    } catch {
      window.dispatchEvent(new CustomEvent('pp:unauthorized'))
      throw new ApiError(
        data?.message || 'Please log in again',
        401,
        data
      )
    }
    return request(path, options, false)
  }

  if (!res.ok) {
    throw new ApiError(
      data?.message || `Request failed (${res.status})`,
      res.status,
      data
    )
  }

  return data?.data !== undefined ? data.data : data
}

export function fileUrl(path) {
  return `${BASE_URL}${path}`
}
