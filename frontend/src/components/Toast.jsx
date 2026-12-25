import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

const ToastContext = createContext(null)

export function ToastProvider({ children }) {
  const [current, setCurrent] = useState(null)
  const timer = useRef(null)

  const showToast = useCallback((message) => {
    if (!message) return
    if (timer.current) clearTimeout(timer.current)
    setCurrent({ message, id: Date.now() })
    timer.current = setTimeout(() => setCurrent(null), 3000)
  }, [])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  const value = useMemo(() => showToast, [showToast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {current && (
        <div className="toast" role="status" aria-live="polite" key={current.id}>
          {current.message}
        </div>
      )}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
