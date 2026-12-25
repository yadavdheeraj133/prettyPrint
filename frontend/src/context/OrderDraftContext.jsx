import { createContext, useCallback, useContext, useMemo, useState } from 'react'

const EMPTY_DRAFT = {
  file: null,
  fileName: '',
  fileSize: 0,
  pages: null,
  copies: 1,
  color: false,
  dbl: false,
  size: 'A4',
  shopId: null,
  step: 1,
  direction: 'next',
  lastOrder: null,
  createdOrder: null,
}

const OrderDraftContext = createContext(null)

export function OrderDraftProvider({ children }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT)

  const patch = useCallback((changes) => {
    setDraft((prev) => ({ ...prev, ...changes }))
  }, [])

  const setFile = useCallback((file, pages) => {
    setDraft((prev) => ({
      ...prev,
      file,
      fileName: file ? file.name : '',
      fileSize: file ? file.size : 0,
      pages: pages ?? null,
    }))
  }, [])

  const setStep = useCallback((nextStep) => {
    setDraft((prev) => ({
      ...prev,
      direction: nextStep >= prev.step ? 'next' : 'prev',
      step: nextStep,
    }))
  }, [])

  const reset = useCallback(() => {
    setDraft({ ...EMPTY_DRAFT })
  }, [])

  const value = useMemo(
    () => ({ draft, patch, setFile, setStep, reset }),
    [draft, patch, setFile, setStep, reset]
  )

  return (
    <OrderDraftContext.Provider value={value}>{children}</OrderDraftContext.Provider>
  )
}

export function useOrderDraft() {
  const ctx = useContext(OrderDraftContext)
  if (!ctx) throw new Error('useOrderDraft must be used inside OrderDraftProvider')
  return ctx
}
