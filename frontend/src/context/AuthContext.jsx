import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import * as authApi from '../api/auth'

const AuthContext = createContext(null)
const STORAGE_KEY = 'pp_user'

function readStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function saveStored(user) {
  try {
    if (user) localStorage.setItem(STORAGE_KEY, JSON.stringify(user))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore storage failures
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    const stored = readStored()

    const onUnauthorized = () => {
      setUser(null)
      saveStored(null)
    }
    window.addEventListener('pp:unauthorized', onUnauthorized)

    ;(async () => {
      try {
        const data = await authApi.me()
        if (!alive) return
        const sameUser = stored && Number(stored.id) === Number(data.id)
        const merged = {
          id: data.id,
          role: data.role,
          name: data.name || (sameUser ? stored.name : '') || 'You',
          email: data.email || (sameUser ? stored.email : '') || '',
        }
        setUser(merged)
        saveStored(merged)
      } catch {
        if (!alive) return
        setUser(null)
        saveStored(null)
      } finally {
        if (alive) setLoading(false)
      }
    })()

    return () => {
      alive = false
      window.removeEventListener('pp:unauthorized', onUnauthorized)
    }
  }, [])

  const login = useCallback(async (email, password) => {
    const data = await authApi.login({ email, password })
    const nextUser = {
      id: data.id,
      name: data.name,
      email: data.email,
      role: data.role,
    }
    saveStored(nextUser)
    setUser(nextUser)
    return nextUser
  }, [])

  const signup = useCallback(
    async ({ name, email, password, role }) => {
      await authApi.signup({ name, email, password, role })
      return login(email, password)
    },
    [login]
  )

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } catch {
      // clear local session even if the server is unreachable
    } finally {
      saveStored(null)
      setUser(null)
    }
  }, [])

  const value = useMemo(
    () => ({ user, loading, login, signup, logout }),
    [user, loading, login, signup, logout]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
