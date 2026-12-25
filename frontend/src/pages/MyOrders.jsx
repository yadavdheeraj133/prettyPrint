import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getInvoice } from '../api/invoices'
import { fetchOrderFile, hideFinishedOrders, hideSelectedOrders, listOrders } from '../api/orders'
import { getPayment } from '../api/payments'
import { listShops } from '../api/shops'
import Button from '../components/Button'
import Chip from '../components/Chip'
import EmptyState from '../components/EmptyState'
import { OrderCardSkeleton } from '../components/Skeleton'
import StatusTrack from '../components/StatusTrack'
import { useToast } from '../components/Toast'
import { useAuth } from '../context/AuthContext'
import { useSocket } from '../hooks/useSocket'
import { formatDate, rupee, statusLabel } from '../lib/format'

const pdfSafe = (value) =>
  String(value ?? '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')

const invoiceMoney = (value) => `INR ${Number(value || 0).toFixed(2)}`

const FINISHED_PAGE_SIZE = 3
const isFinishedStatus = (status) => status === 'picked_up' || status === 'cancelled'

async function buildInvoicePdf(order, invoice, shop) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const ink = rgb(0.09, 0.08, 0.18)
  const muted = rgb(0.36, 0.35, 0.47)
  const margin = 56
  const right = page.getWidth() - margin
  const draw = (value, options = {}) =>
    page.drawText(pdfSafe(value), {
      x: options.x ?? margin,
      y: options.y,
      size: options.size ?? 11,
      font: options.bold ? bold : font,
      color: options.color ?? ink,
    })

  draw('PrettyPrint', { y: 786, size: 26, bold: true })
  draw('Print order invoice', { y: 765, size: 11, color: muted })
  draw(invoice.invoice_number, { x: right - 150, y: 786, size: 14, bold: true })
  draw(`Issued ${formatDate(invoice.issued_at)}`, {
    x: right - 150,
    y: 765,
    size: 10,
    color: muted,
  })
  page.drawLine({
    start: { x: margin, y: 744 },
    end: { x: right, y: 744 },
    thickness: 2,
    color: ink,
  })

  const rows = [
    ['Order', `#${order.token_number ?? order.id}`],
    ['Shop', shop],
    ['Document', order.original_name || 'Document'],
    ['Pages', order.pages ?? '-'],
    ['Copies', order.copies ?? '-'],
    ['Paper', order.paper_size || '-'],
    [
      'Print',
      `${order.is_color ? 'Colour' : 'B/W'} · ${
        order.is_double_sided ? 'Double-sided' : 'Single-sided'
      }`,
    ],
    [
      'Payment method',
      invoice.payment_method ? String(invoice.payment_method).toUpperCase() : '-',
    ],
    ['Transaction ID', invoice.transaction_id || '-'],
  ]

  let y = 706
  rows.forEach(([label, value]) => {
    draw(label, { y, size: 10, color: muted })
    draw(value, { x: 170, y, size: 11 })
    y -= 26
  })

  y -= 8
  page.drawLine({
    start: { x: 330, y },
    end: { x: right, y },
    thickness: 2,
    color: ink,
  })
  y -= 26
  draw('Subtotal', { x: 330, y, size: 11, color: muted })
  draw(invoiceMoney(invoice.subtotal), { x: right - 90, y, size: 11 })
  y -= 28
  draw('Total', { x: 330, y, size: 14, bold: true })
  draw(invoiceMoney(invoice.total_amount), { x: right - 110, y, size: 14, bold: true })

  doc.setTitle(`Invoice ${invoice.invoice_number}`)
  doc.setAuthor('PrettyPrint')
  return doc.save()
}

async function loadPaymentMap(orders) {
  const entries = await Promise.all(
    orders.map(async (order) => {
      try {
        return [String(order.id), await getPayment(order.id)]
      } catch {
        return [String(order.id), null]
      }
    })
  )
  return Object.fromEntries(entries)
}

export default function MyOrders() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const toast = useToast()
  const { socket } = useSocket(Boolean(user))

  const [orders, setOrders] = useState([])
  const [shopMap, setShopMap] = useState({})
  const [payments, setPayments] = useState({})
  const [invoices, setInvoices] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [fileBusy, setFileBusy] = useState(null)
  const [invoiceBusy, setInvoiceBusy] = useState(null)
  const [finishedHasMore, setFinishedHasMore] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [loadingMore, setLoadingMore] = useState(false)
  const [clearing, setClearing] = useState(null)

  const load = useCallback(async (showLoader = true) => {
    if (!user) return
    const shouldShowLoader = showLoader !== false
    if (shouldShowLoader) setLoading(true)
    setError('')
    try {
      const [activeResponse, finishedResponse, shops] = await Promise.all([
        listOrders({ customer_id: user.id, group: 'active' }),
        listOrders({
          customer_id: user.id,
          group: 'finished',
          limit: FINISHED_PAGE_SIZE,
          offset: 0,
        }),
        listShops().catch(() => []),
      ])
      const activeOrders = Array.isArray(activeResponse)
        ? activeResponse
        : activeResponse?.orders || []
      const finishedOrders = Array.isArray(finishedResponse)
        ? finishedResponse
        : finishedResponse?.orders || []
      const safeOrders = [...activeOrders, ...finishedOrders]
      setOrders(safeOrders)
      setFinishedHasMore(Boolean(finishedResponse?.has_more))
      setSelectedIds(new Set())
      setShopMap(
        Object.fromEntries((Array.isArray(shops) ? shops : []).map((s) => [s.id, s]))
      )
      setPayments(await loadPaymentMap(safeOrders))
    } catch (err) {
      setError(err.message || 'Could not load your orders')
    } finally {
      if (shouldShowLoader) setLoading(false)
    }
  }, [user])

  useEffect(() => {
    load()
  }, [load])

  const refreshPayments = useCallback(async () => {
    if (!orders.length) return
    setPayments(await loadPaymentMap(orders))
  }, [orders])

  useEffect(() => {
    const onFocus = () => {
      refreshPayments()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshPayments])

  useEffect(() => {
    if (!socket || !user) return undefined

    const join = () => socket.emit('joinCustomer', user.id)
    join()
    socket.on('connect', join)

    const onStatus = (payload) => {
      if (!payload?.order_id) return
      const nextStatus = payload.status
      const orderKey = String(payload.order_id)
      const hasToken = Object.prototype.hasOwnProperty.call(payload, 'token_number')
      setOrders((prev) =>
        prev.map((order) =>
          Number(order.id) === Number(payload.order_id)
            ? {
                ...order,
                status: nextStatus ?? order.status,
                token_number: hasToken ? payload.token_number : order.token_number,
                file_url:
                  nextStatus === 'ready' || nextStatus === 'cancelled'
                    ? null
                    : order.file_url,
              }
            : order
        )
      )
      if (hasToken || payload.payment_status) {
        setPayments((prev) => {
          const existing = prev[orderKey]
          if (!existing && !payload.payment_status) return prev
          return {
            ...prev,
            [orderKey]: {
              ...(existing || {}),
              ...(payload.payment_status
                ? {
                    payment_status: payload.payment_status,
                    updated_at: new Date().toISOString(),
                  }
                : {}),
            },
          }
        })
        setInvoices((prev) => {
          if (!Object.prototype.hasOwnProperty.call(prev, orderKey)) return prev
          const next = { ...prev }
          delete next[orderKey]
          return next
        })
      }
      if (nextStatus === 'ready') toast('Your order is ready for pickup!')
      else if (nextStatus === 'cancelled') {
        toast(
          payload.payment_status === 'paid'
            ? 'Your order was cancelled.'
            : 'Order cancelled: payment was not confirmed'
        )
      } else if (payload.payment_status === 'paid' && payload.token_number != null) {
        toast(`Payment confirmed. Your token is #${payload.token_number}`)
      }

      if (isFinishedStatus(nextStatus)) {
        load(false)
      }
    }

    const onJoinError = (payload) => {
      if (payload?.message) toast(payload.message)
    }

    socket.on('orderStatusUpdated', onStatus)
    socket.on('roomJoinError', onJoinError)

    return () => {
      socket.off('connect', join)
      socket.off('orderStatusUpdated', onStatus)
      socket.off('roomJoinError', onJoinError)
    }
  }, [socket, user, toast, load])

  const shopName = useCallback(
    (id) => shopMap[id]?.name || `Shop #${id}`,
    [shopMap]
  )

  const handleFile = async (order, mode) => {
    if (fileBusy) return
    const key = `${order.id}:${mode}`
    setFileBusy(key)

    let previewWindow = null
    if (mode === 'preview') {
      previewWindow = window.open('', '_blank')
    }

    try {
      const blob = await fetchOrderFile(order.id, mode)
      const url = URL.createObjectURL(blob)

      if (mode === 'preview') {
        if (previewWindow) {
          previewWindow.location.href = url
        } else {
          window.open(url, '_blank', 'noopener,noreferrer')
        }
        window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      } else {
        const link = document.createElement('a')
        link.href = url
        link.download = order.original_name || `order-${order.id}.pdf`
        document.body.appendChild(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 10000)
        toast('Download started')
      }
    } catch (err) {
      if (previewWindow) previewWindow.close()
      toast(err.message || 'Could not open the file')
      if (err.status === 404) {
        setOrders((prev) =>
          prev.map((item) =>
            item.id === order.id ? { ...item, file_url: null } : item
          )
        )
      }
    } finally {
      setFileBusy(null)
    }
  }

  const handleInvoice = async (order, mode) => {
    if (invoiceBusy) return

    const key = `${order.id}:${mode}`
    let previewWindow = null
    if (mode === 'view') previewWindow = window.open('', '_blank')

    setInvoiceBusy(key)
    try {
      let invoice = invoices[String(order.id)]
      if (!invoice) {
        invoice = await getInvoice(order.id)
        setInvoices((prev) => ({ ...prev, [String(order.id)]: invoice }))
      }

      const bytes = await buildInvoicePdf(
        order,
        invoice,
        shopName(order.shop_id)
      )
      const blob = new Blob([bytes], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)

      if (mode === 'view') {
        if (previewWindow) previewWindow.location.href = url
        else window.open(url, '_blank', 'noopener,noreferrer')
        window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      } else {
        const link = document.createElement('a')
        link.href = url
        link.download = `invoice-${order.id}.pdf`
        document.body.appendChild(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 10000)
        toast('Invoice download started')
      }
    } catch (err) {
      if (previewWindow) previewWindow.close()
      toast(err.message || 'Could not load the invoice')
    } finally {
      setInvoiceBusy(null)
    }
  }

  const toggleSelect = (order) => {
    const status = order.status || 'received'
    if (!isFinishedStatus(status)) return
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(order.id)) next.delete(order.id)
      else next.add(order.id)
      return next
    })
  }

  const loadMoreFinished = async () => {
    if (!user || loadingMore || !finishedHasMore) return
    setLoadingMore(true)
    try {
      const finishedLoaded = orders.filter((order) =>
        isFinishedStatus(order.status || 'received')
      ).length
      const response = await listOrders({
        customer_id: user.id,
        group: 'finished',
        limit: FINISHED_PAGE_SIZE,
        offset: finishedLoaded,
      })
      const nextOrders = Array.isArray(response) ? response : response?.orders || []
      setOrders((prev) => [...prev, ...nextOrders])
      if (nextOrders.length) {
        const nextPayments = await loadPaymentMap(nextOrders)
        setPayments((prev) => ({ ...prev, ...nextPayments }))
      }
      setFinishedHasMore(Boolean(response?.has_more))
    } catch (err) {
      toast(err.message || 'Could not load more orders')
    } finally {
      setLoadingMore(false)
    }
  }

  const handleClearSelected = async () => {
    const ids = orders
      .filter(
        (order) =>
          isFinishedStatus(order.status || 'received') && selectedIds.has(order.id)
      )
      .map((order) => order.id)
    if (!ids.length || clearing) return
    setClearing('selected')
    try {
      await hideSelectedOrders(ids)
      setSelectedIds(new Set())
      await load(false)
      toast('Selected orders cleared')
    } catch (err) {
      toast(err.message || 'Could not clear selected orders')
    } finally {
      setClearing(null)
    }
  }

  const handleClearFinished = async () => {
    if (clearing) return
    setClearing('all')
    try {
      await hideFinishedOrders()
      setSelectedIds(new Set())
      await load(false)
      toast('Finished orders cleared')
    } catch (err) {
      toast(err.message || 'Could not clear finished orders')
    } finally {
      setClearing(null)
    }
  }

  const finishedOrders = orders.filter((order) =>
    isFinishedStatus(order.status || 'received')
  )
  const selectedCount = finishedOrders.filter((order) =>
    selectedIds.has(order.id)
  ).length
  const hasFinishedOrders = finishedOrders.length > 0

  return (
    <div className="wrap">
      <div className="head">
        <h1 className="head-title">My orders</h1>
        <p>
          Your token and live status. Files are deleted once an order is ready.
        </p>
      </div>

      <div style={{ padding: '24px 0 var(--s6)' }}>
        {loading && (
          <div style={{ display: 'grid', gap: 'var(--s3)' }} aria-busy="true" aria-label="Loading orders">
            <OrderCardSkeleton />
            <OrderCardSkeleton />
          </div>
        )}

        {!loading && error && (
          <EmptyState
            icon="📡"
            title="Could not load your orders"
            text={error}
            action={
              <Button variant="violet" onClick={() => load()}>
                Try again
              </Button>
            }
          />
        )}

        {!loading && !error && orders.length === 0 && (
          <EmptyState
            icon="🎟"
            title="No orders yet"
            text="Send a file to a nearby shop and your token will show up here with a live status."
            action={
              <Button variant="violet" to="/order">
                Send a file
              </Button>
            }
          />
        )}

        {!loading &&
          !error &&
          orders.map((order, i) => {
            const payment = payments[String(order.id)]
            const paid = payment?.payment_status === 'paid'
            const hasFile = Boolean(order.file_url)
            const status = order.status || 'received'
            const readyish = status === 'ready' || status === 'picked_up'
            const payAgain =
              !paid &&
              status !== 'cancelled' &&
              status !== 'picked_up' &&
              (!payment || payment.payment_status === 'failed')
            const showInvoice = paid && status !== 'cancelled'
            const statusColor =
              status === 'cancelled' ? 'p' : readyish ? 'm' : 'o'
            const shop = shopMap[order.shop_id]
            const previewing = fileBusy === `${order.id}:preview`
            const viewingInvoice = invoiceBusy === `${order.id}:view`
            const downloadingInvoice = invoiceBusy === `${order.id}:download`
            const selectable = isFinishedStatus(status)
            const selected = selectedIds.has(order.id)
            const waitingConfirmation =
              status !== 'cancelled' && order.token_number == null
            const cancelledUnpaid = status === 'cancelled' && !paid

            return (
              <div key={order.id} className="ord-row">
                <div
                  className="card ord stg"
                  style={{ '--d': `${i * 80}ms` }}
                >
                  <div
                    className="tk"
                    aria-label={
                      order.token_number != null
                        ? `Token ${order.token_number}`
                        : status === 'cancelled'
                        ? 'Cancelled'
                        : 'Waiting for payment confirmation'
                    }
                  >
                    {order.token_number != null
                      ? `#${order.token_number}`
                      : status === 'cancelled'
                      ? 'Cancelled'
                      : 'Waiting'}
                  </div>

                  <div className="ord-main">
                    <h3>{order.original_name || 'Document'}</h3>
                    <p className="mut">
                      {shopName(order.shop_id)} · {rupee(order.total_price)}
                    </p>
                    <StatusTrack status={status} />
                    <div className="row ord-chips">
                      <Chip color={statusColor}>{statusLabel(status)}</Chip>
                      <Chip color={paid ? 'm' : cancelledUnpaid ? 'p' : ''}>
                        {paid
                          ? 'Paid'
                          : cancelledUnpaid
                          ? 'Not paid'
                          : 'Payment pending'}
                      </Chip>
                    </div>
                    <div className="ord-note">
                      {waitingConfirmation && (
                        <p className="mut" style={{ fontSize: '0.85rem' }}>
                          Waiting for the shop to confirm your payment. Your token
                          will appear after that.
                        </p>
                      )}
                      {cancelledUnpaid && (
                        <p style={{ fontSize: '0.85rem', fontWeight: 700 }}>
                          Cancelled: payment was not confirmed
                        </p>
                      )}
                      {!selectable && shop && (
                        <div className="row ord-pickup">
                          <p className="mut" style={{ fontSize: '0.85rem' }}>
                            Pick up from{' '}
                            <b style={{ color: 'var(--ink)' }}>{shop.name}</b>
                            {shop.address ? ` · ${shop.address}` : ''}
                          </p>
                          {shop.directions_url && (
                            <Button
                              variant="white"
                              size="small"
                              href={shop.directions_url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Get directions
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="row ord-actions">
                    {hasFile ? (
                      <Button
                        variant="white"
                        size="small"
                        disabled={Boolean(fileBusy)}
                        onClick={() => handleFile(order, 'preview')}
                      >
                        {previewing ? 'Opening…' : 'Preview file'}
                      </Button>
                    ) : (
                      <span className="mut">
                        File deleted — files are removed once an order is ready.
                      </span>
                    )}
                    {showInvoice && (
                      <>
                        <Button
                          variant="violet"
                          size="small"
                          disabled={Boolean(invoiceBusy)}
                          onClick={() => handleInvoice(order, 'view')}
                        >
                          {viewingInvoice ? 'Opening…' : 'View invoice'}
                        </Button>
                        <Button
                          variant="white"
                          size="small"
                          disabled={Boolean(invoiceBusy)}
                          onClick={() => handleInvoice(order, 'download')}
                        >
                          {downloadingInvoice ? 'Downloading…' : 'Download invoice'}
                        </Button>
                      </>
                    )}
                    {payAgain && (
                      <Button
                        variant="mint"
                        size="small"
                        onClick={() => navigate(`/order?pay=${order.id}`)}
                      >
                        Pay again
                      </Button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className={`ord-select${selected ? ' on' : ''}`}
                  aria-label={`Select order ${order.token_number}`}
                  aria-pressed={selected}
                  disabled={!selectable || Boolean(clearing)}
                  title={!selectable ? 'Only finished orders can be cleared' : undefined}
                  onClick={() => toggleSelect(order)}
                >
                  {selected && (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  )}
                </button>
              </div>
            )
          })}

        {!loading && !error && finishedHasMore && (
          <div className="ord-show-more">
            <Button
              variant="white"
              size="small"
              disabled={loadingMore}
              onClick={loadMoreFinished}
            >
              {loadingMore ? 'Loading…' : 'Show more'}
            </Button>
          </div>
        )}

        {!loading && !error && (selectedCount > 0 || hasFinishedOrders) && (
          <div className="ord-clear-bar">
            {selectedCount > 0 && (
              <>
                <span className="mut">{selectedCount} selected</span>
                <Button
                  variant="violet"
                  size="small"
                  disabled={Boolean(clearing)}
                  onClick={handleClearSelected}
                >
                  {clearing === 'selected' ? 'Clearing…' : 'Clear selected'}
                </Button>
              </>
            )}
            {hasFinishedOrders && (
              <Button
                variant="white"
                size="small"
                disabled={Boolean(clearing)}
                onClick={handleClearFinished}
              >
                {clearing === 'all' ? 'Clearing…' : 'Clear all finished'}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
