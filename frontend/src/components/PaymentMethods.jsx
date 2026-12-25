import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { rupee } from '../lib/format'
import { getLenis } from '../lib/scroll'
import Button from './Button'

export const PAYMENT_METHODS = [
  {
    id: 'qr',
    label: 'Shop QR',
    description: 'Scan with any UPI app',
    enabled: true,
  },
  {
    id: 'upi',
    label: 'UPI ID',
    description: "Pay to the shop's UPI",
    enabled: true,
  },
  {
    id: 'card',
    label: 'Card / Netbanking',
    description: 'Online gateway · coming soon',
    enabled: false,
  },
  {
    id: 'wallets',
    label: 'Wallets',
    description: 'Online gateway · coming soon',
    enabled: false,
  },
]

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }

  const input = document.createElement('textarea')
  input.value = value
  input.setAttribute('readonly', '')
  input.style.position = 'fixed'
  input.style.opacity = '0'
  document.body.appendChild(input)
  input.select()
  document.execCommand('copy')
  input.remove()
}

export default function PaymentMethods({
  methods = PAYMENT_METHODS,
  selected,
  onSelect,
  total,
  upiId,
  upiLink,
  shopName,
  qrImageUrl,
  qrLoading,
  qrError,
  onRetryQr,
}) {
  const [copied, setCopied] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [isMobile] = useState(() => {
    if (typeof navigator === 'undefined') return false
    const ua = navigator.userAgent || ''
    return (
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
      (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua))
    )
  })
  const closeBtnRef = useRef(null)
  const dialogRef = useRef(null)
  const amountText =
    total === null || total === undefined ? 'the final amount' : rupee(total)

  const handleCopy = async () => {
    if (!upiId) return
    try {
      await copyText(upiId)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  useEffect(() => {
    if (qrOpen && (selected !== 'qr' || !qrImageUrl)) setQrOpen(false)
  }, [qrOpen, selected, qrImageUrl])

  useEffect(() => {
    if (!qrOpen) return undefined

    const previousBodyOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    const previousActive = document.activeElement
    const lenis = getLenis()

    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    lenis?.stop()

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setQrOpen(false)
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
    const focusTimer = window.setTimeout(() => closeBtnRef.current?.focus(), 0)

    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      lenis?.start()
      if (previousActive instanceof HTMLElement) previousActive.focus?.()
    }
  }, [qrOpen])

  return (
    <>
      <div className="pay" role="radiogroup" aria-label="Payment method">
        {methods.map((method) => {
          const active = selected === method.id
          const disabled = method.enabled === false
          return (
            <button
              key={method.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-disabled={disabled || undefined}
              className={`pm ${active ? 'on' : ''}`.trim()}
              disabled={disabled}
              onClick={() => !disabled && onSelect(method.id)}
            >
              <b>{method.label}</b>
              <small>{method.description}</small>
            </button>
          )
        })}
      </div>

      {selected === 'qr' && (
        <div
          className="row"
          style={{ alignItems: 'center', marginBottom: 'var(--s3)', flexWrap: 'nowrap' }}
        >
          {qrLoading ? (
            <div className="qr" style={{ display: 'grid', placeItems: 'center', fontSize: '0.8rem' }}>
              Loading QR…
            </div>
          ) : qrImageUrl ? (
            <button
              type="button"
              className="qr-open"
              onClick={() => setQrOpen(true)}
              aria-label="Enlarge QR code"
              aria-haspopup="dialog"
              aria-expanded={qrOpen}
              title="Click to enlarge QR"
            >
              <img
                className="qr"
                src={qrImageUrl}
                alt={`UPI QR code for ${shopName || 'the shop'}`}
              />
            </button>
          ) : (
            <div className="qr" style={{ display: 'grid', placeItems: 'center', textAlign: 'center', fontSize: '0.8rem', padding: 12 }}>
              No QR uploaded
            </div>
          )}
          <div>
            <b>Scan, then pay {amountText}</b>
            {qrError ? (
              <>
                <p className="err">{qrError}</p>
                {onRetryQr && (
                  <Button variant="white" size="small" onClick={onRetryQr}>
                    Try again
                  </Button>
                )}
              </>
            ) : upiLink ? (
              <>
                <p className="mut">
                  Open any UPI app and scan this code
                  {shopName ? ` for ${shopName}` : ''}.
                </p>
                <div className="row" style={{ alignItems: 'center', marginTop: 6 }}>
                  <span className="mut" style={{ fontSize: '0.85rem' }}>
                    UPI ID: <b style={{ color: 'var(--ink)' }}>{upiId}</b>
                  </span>
                  {upiId && (
                    <Button variant="white" size="small" onClick={handleCopy}>
                      {copied ? 'Copied' : 'Copy UPI ID'}
                    </Button>
                  )}
                </div>
                {isMobile && (
                  <Button
                    variant="mint"
                    size="small"
                    href={upiLink}
                    style={{ marginTop: 8 }}
                  >
                    Pay with UPI app
                  </Button>
                )}
              </>
            ) : qrImageUrl ? (
              <>
                <p className="mut">
                  Scan this shop QR in any UPI app
                  {shopName ? ` for ${shopName}` : ''}.
                </p>
                <p className="mut" style={{ marginTop: 4 }}>
                  Enter this amount in your UPI app
                </p>
              </>
            ) : qrLoading ? (
              <p className="mut">Loading the shop QR code…</p>
            ) : (
              <p className="mut">
                This shop has not uploaded a QR code. Use the UPI ID instead.
              </p>
            )}
          </div>
        </div>
      )}

      {selected === 'upi' && (
        <div style={{ marginBottom: 'var(--s3)' }}>
          <div className="row" style={{ alignItems: 'center' }}>
            <b>{upiId || 'No UPI ID provided'}</b>
            {upiId && (
              <Button variant="white" size="small" onClick={handleCopy}>
                {copied ? 'Copied' : 'Copy UPI ID'}
              </Button>
            )}
          </div>
          <p className="mut">
            Pay exactly {amountText}, then enter the transaction ID below.
          </p>
        </div>
      )}

      {qrOpen &&
        qrImageUrl &&
        createPortal(
          <div
            className="qr-modal-overlay"
            onClick={(event) => {
              if (event.target === event.currentTarget) setQrOpen(false)
            }}
          >
            <div
              className="qr-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Shop payment QR code"
              ref={dialogRef}
            >
              <button
                type="button"
                className="qr-modal-close"
                onClick={() => setQrOpen(false)}
                aria-label="Close QR code"
                ref={closeBtnRef}
              >
                ×
              </button>
              <img
                className="qr-modal-img"
                src={qrImageUrl}
                alt={`UPI QR code for ${shopName || 'the shop'}`}
              />
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
