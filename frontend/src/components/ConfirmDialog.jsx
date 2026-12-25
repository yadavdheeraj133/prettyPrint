import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import Button from './Button'
import { getLenis } from '../lib/scroll'

export default function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'Yes, received',
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    if (!open) return undefined

    const previousBodyOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    const previousActive = document.activeElement
    const lenis = getLenis()

    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    lenis?.stop()

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (busy) return
        event.preventDefault()
        onCancel?.()
        return
      }

      if (event.key !== 'Tab') return
      const root = dialogRef.current
      if (!root) return
      const focusables = root.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
      if (!focusables.length) {
        event.preventDefault()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    const focusTimer = window.setTimeout(() => {
      const buttons = dialogRef.current?.querySelectorAll('button')
      buttons?.[buttons.length - 1]?.focus()
    }, 0)

    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      lenis?.start()
      if (previousActive instanceof HTMLElement) previousActive.focus?.()
    }
  }, [open, busy, onCancel])

  if (!open) return null

  return createPortal(
    <div
      className="qr-modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel?.()
      }}
    >
      <div
        className="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        ref={dialogRef}
        style={{ width: '100%', maxWidth: 430, margin: 0 }}
      >
        <h3 id={titleId}>{title}</h3>
        <div id={descId} style={{ marginTop: 'var(--s2)' }}>
          {children}
        </div>
        <div
          className="row"
          style={{ marginTop: 'var(--s3)', justifyContent: 'flex-end' }}
        >
          <Button
            variant="white"
            size="small"
            onClick={onCancel}
            disabled={busy}
            aria-label={cancelLabel}
          >
            {cancelLabel}
          </Button>
          <Button
            variant="mint"
            size="small"
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy}
            aria-label={confirmLabel}
          >
            {busy ? 'Please wait…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
