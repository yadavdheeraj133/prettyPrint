import { useCallback, useEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { fetchOrderFile, getOrderSummary, listOrders, listWaitingOrders, updateOrderStatus } from '../api/orders'
import { getPayment, getPaymentAudit, markPaymentReceived, undoPayment } from '../api/payments'
import { blockCustomer, getMyShop } from '../api/shops'
import Button from '../components/Button'
import Chip from '../components/Chip'
import ConfirmDialog from '../components/ConfirmDialog'
import EmptyState from '../components/EmptyState'
import { JobCardSkeleton, Skeleton } from '../components/Skeleton'
import { useToast } from '../components/Toast'
import OwnerOrders from '../components/owner/OwnerOrders'
import PaymentSetupPanel from '../components/owner/PaymentSetupPanel'
import SetupChecklist from '../components/owner/SetupChecklist'
import ShopSettings from '../components/owner/ShopSettings'
import { useAuth } from '../context/AuthContext'
import { useSocket } from '../hooks/useSocket'
import { rupee } from '../lib/format'
import { prefersReducedMotion } from '../lib/motion'

const COLUMNS = [
  { status: 'received', label: 'Received', chip: 'o', action: 'Start printing', next: 'printing', cancellable: true },
  { status: 'printing', label: 'Printing', chip: 'v', action: 'Mark ready', next: 'ready', cancellable: true },
  { status: 'ready', label: 'Ready', chip: 'm', action: 'Picked up', next: 'picked_up' },
]

const TABS = [
  { id: 'queue', label: 'Live queue' },
  { id: 'orders', label: 'All orders' },
  { id: 'settings', label: 'Shop settings' },
  { id: 'payment', label: 'Payment setup' },
]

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

const normalizeSummary = (value) => ({
  orders_today: Number(value?.orders_today) || 0,
  earnings_today: Number(value?.earnings_today) || 0,
  unpaid_orders: Number(value?.unpaid_orders) || 0,
  confirmed_payments: Number(value?.confirmed_payments) || 0,
  confirmed_amount: Number(value?.confirmed_amount ?? value?.earnings_today) || 0,
})

const mapAudits = (rows) => {
  const map = {}
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = String(row.order_id)
    if (!map[key]) map[key] = row
  }
  return map
}

const formatDateTime = (value) => {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formatUndoTime = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export default function OwnerBoard() {
  const { user } = useAuth()
  const toast = useToast()
  const { socket } = useSocket(Boolean(user))

  const [shop, setShop] = useState(null)
  const [loadingShop, setLoadingShop] = useState(true)
  const [shopError, setShopError] = useState('')
  const [tab, setTab] = useState('queue')

  const [orders, setOrders] = useState([])
  const [payments, setPayments] = useState({})
  const [waitingOrders, setWaitingOrders] = useState([])
  const [audits, setAudits] = useState({})
  const [summary, setSummary] = useState({
    orders_today: 0,
    earnings_today: 0,
    unpaid_orders: 0,
    confirmed_payments: 0,
    confirmed_amount: 0,
  })
  const [loadingBoard, setLoadingBoard] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [advancingId, setAdvancingId] = useState(null)
  const [payingId, setPayingId] = useState(null)
  const [undoingId, setUndoingId] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [dialogBusy, setDialogBusy] = useState(false)
  const [clock, setClock] = useState(() => Date.now())
  const [fileBusy, setFileBusy] = useState(null)
  const [newIds, setNewIds] = useState(() => new Set())
  const [copiedTxnId, setCopiedTxnId] = useState(null)

  const ordersRef = useRef([])
  const jobRefs = useRef({})
  const newTimer = useRef(null)
  const copyTimer = useRef(null)

  const shopId = shop?.id ?? null

  const loadShop = useCallback(async (showLoader = true) => {
    if (!user) return
    if (showLoader) setLoadingShop(true)
    setShopError('')
    try {
      const data = await getMyShop()
      setShop(data)
    } catch (err) {
      setShop(null)
      setShopError(err.message || 'Could not load your shop')
    } finally {
      if (showLoader) setLoadingShop(false)
    }
  }, [user])

  useEffect(() => {
    loadShop()
  }, [loadShop])

  const refreshShop = useCallback(async () => {
    try {
      const data = await getMyShop()
      setShop(data)
    } catch (err) {
      toast(err.message || 'Could not refresh shop')
    }
  }, [toast])

  const refreshSummary = useCallback(async () => {
    if (!shopId) return
    try {
      const value = await getOrderSummary(shopId)
      setSummary(normalizeSummary(value))
    } catch {
      setSummary((prev) => prev)
    }
  }, [shopId])

  const refreshWaiting = useCallback(async () => {
    if (!shopId) return
    try {
      const list = await listWaitingOrders(shopId)
      setWaitingOrders(Array.isArray(list) ? list : [])
    } catch {
    }
  }, [shopId])

  const refreshAudits = useCallback(async () => {
    if (!shopId) return
    try {
      const rows = await getPaymentAudit(shopId)
      setAudits(mapAudits(rows))
    } catch {
    }
  }, [shopId])

  useEffect(() => {
    if (!shopId) {
      setOrders([])
      ordersRef.current = []
      setPayments({})
      setWaitingOrders([])
      setAudits({})
      setSummary({
        orders_today: 0,
        earnings_today: 0,
        unpaid_orders: 0,
        confirmed_payments: 0,
        confirmed_amount: 0,
      })
      return undefined
    }

    let alive = true
    setLoadingBoard(true)
    setError('')
    ;(async () => {
      try {
        const [list, sum, waiting, auditRows] = await Promise.all([
          listOrders({ shop_id: shopId }),
          getOrderSummary(shopId),
          listWaitingOrders(shopId).catch(() => []),
          getPaymentAudit(shopId).catch(() => []),
        ])
        if (!alive) return
        const safe = Array.isArray(list) ? list : []
        ordersRef.current = safe
        setOrders(safe)
        setSummary(normalizeSummary(sum))
        setWaitingOrders(Array.isArray(waiting) ? waiting : [])
        setAudits(mapAudits(auditRows))
        const paymentMap = await loadPaymentMap(safe)
        if (alive) setPayments(paymentMap)
      } catch (err) {
        if (alive) setError(err.message || 'Could not load the queue')
      } finally {
        if (alive) setLoadingBoard(false)
      }
    })()

    return () => {
      alive = false
    }
  }, [shopId, reloadKey])

  useEffect(
    () => () => {
      if (newTimer.current) clearTimeout(newTimer.current)
    },
    []
  )

  const commitOrders = useCallback((updater) => {
    const prev = ordersRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    const prevIds = new Set(prev.map((o) => o.id))
    const added = next.filter((o) => !prevIds.has(o.id)).map((o) => o.id)

    const oldRects = {}
    prev.forEach((order) => {
      const el = jobRefs.current[order.id]
      if (el) oldRects[order.id] = el.getBoundingClientRect()
    })

    ordersRef.current = next
    setOrders(next)

    if (added.length) {
      setNewIds(new Set(added))
      if (newTimer.current) clearTimeout(newTimer.current)
      newTimer.current = setTimeout(() => setNewIds(new Set()), 800)
    }

    if (prefersReducedMotion()) return

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        Object.entries(oldRects).forEach(([id, oldRect]) => {
          const el = jobRefs.current[id]
          if (!el) return
          const newRect = el.getBoundingClientRect()
          const dx = oldRect.left - newRect.left
          const dy = oldRect.top - newRect.top
          if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
          gsap.fromTo(
            el,
            { x: dx, y: dy },
            {
              x: 0,
              y: 0,
              duration: 0.45,
              ease: 'power2.out',
              clearProps: 'transform',
            }
          )
        })
      })
    })
  }, [])

  const refreshOrders = useCallback(async () => {
    if (!shopId) return
    try {
      const list = await listOrders({ shop_id: shopId })
      const safe = Array.isArray(list) ? list : []
      commitOrders(safe)
      setPayments(await loadPaymentMap(safe))
    } catch {
    }
  }, [shopId, commitOrders])

  useEffect(() => {
    const hasPaidReceived = orders.some((order) => {
      const payment = payments[String(order.id)]
      return order.status === 'received' && payment?.payment_status === 'paid'
    })
    if (!hasPaidReceived) return undefined
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [orders, payments])

  useEffect(() => {
    if (!socket || !shopId) return undefined

    const join = () => socket.emit('joinShop', shopId)
    join()
    socket.on('connect', join)

    const onQueue = (payload) => {
      if (Number(payload?.shop_id) !== Number(shopId)) return
      if (!Array.isArray(payload.orders)) return
      commitOrders(payload.orders)
      loadPaymentMap(payload.orders)
        .then((map) => setPayments(map))
        .catch(() => {})
      refreshSummary()
      refreshWaiting()
      refreshAudits()
    }

    const onStatus = (payload) => {
      if (Number(payload?.shop_id) !== Number(shopId)) return
      refreshSummary()
      refreshWaiting()
      refreshAudits()
    }

    const onJoinError = (payload) => {
      if (payload?.message) toast(payload.message)
    }

    socket.on('shopQueueUpdated', onQueue)
    socket.on('orderStatusUpdated', onStatus)
    socket.on('roomJoinError', onJoinError)

    return () => {
      socket.off('connect', join)
      socket.off('shopQueueUpdated', onQueue)
      socket.off('orderStatusUpdated', onStatus)
      socket.off('roomJoinError', onJoinError)
    }
  }, [socket, shopId, commitOrders, refreshSummary, refreshWaiting, refreshAudits, toast])

  const handleShopChange = useCallback((updated) => {
    setShop(updated)
  }, [])

  const handleFile = async (order, mode) => {
    if (fileBusy) return
    const key = `${order.id}:${mode}`
    setFileBusy(key)

    let previewWindow = null
    if (mode === 'preview') previewWindow = window.open('', '_blank')

    try {
      const blob = await fetchOrderFile(order.id, mode)
      const url = URL.createObjectURL(blob)

      if (mode === 'preview') {
        if (previewWindow) previewWindow.location.href = url
        else window.open(url, '_blank', 'noopener,noreferrer')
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
      if (err.status === 404 || err.status === 409) {
        commitOrders((prev) =>
          prev.map((item) =>
            item.id === order.id ? { ...item, file_url: null } : item
          )
        )
      }
    } finally {
      setFileBusy(null)
    }
  }

  const openPaymentConfirm = (order, payment) => {
    if (payingId) return
    setDialog({
      type: 'payment',
      order,
      amount: payment?.amount ?? order.payment_amount ?? order.total_price,
      transactionId: payment?.transaction_id ?? order.transaction_id,
    })
  }

  const handleConfirmPayment = async () => {
    if (!dialog || dialog.type !== 'payment' || dialogBusy || payingId) return
    const order = dialog.order
    setDialogBusy(true)
    setPayingId(order.id)
    setClock(Date.now())
    try {
      const updated = await markPaymentReceived(order.id)
      setPayments((prev) => ({ ...prev, [String(order.id)]: updated }))
      setDialog(null)
      toast('Payment confirmed')
      await Promise.all([
        refreshOrders(),
        refreshWaiting(),
        refreshSummary(),
        refreshAudits(),
      ])
    } catch (err) {
      toast(err.message || 'Could not mark payment received')
      setDialog(null)
      if (err.status === 409) {
        try {
          const current = await getPayment(order.id)
          setPayments((prev) => ({ ...prev, [String(order.id)]: current }))
        } catch {
        }
        await Promise.all([
          refreshOrders(),
          refreshWaiting(),
          refreshSummary(),
          refreshAudits(),
        ])
      }
    } finally {
      setDialogBusy(false)
      setPayingId(null)
    }
  }

  const handleUndo = async (order) => {
    if (undoingId) return
    setUndoingId(order.id)
    try {
      const updated = await undoPayment(order.id)
      setPayments((prev) => ({ ...prev, [String(order.id)]: updated }))
      toast('Payment confirmation undone')
      await Promise.all([
        refreshOrders(),
        refreshWaiting(),
        refreshSummary(),
        refreshAudits(),
      ])
    } catch (err) {
      toast(err.message || 'Could not undo payment')
      if (err.status === 409) {
        await Promise.all([
          refreshOrders(),
          refreshWaiting(),
          refreshSummary(),
          refreshAudits(),
        ])
      }
    } finally {
      setUndoingId(null)
    }
  }

  const handleBlockCustomer = async () => {
    if (!dialog || dialog.type !== 'block' || dialogBusy) return
    const customerId = dialog.customerId
    setDialogBusy(true)
    try {
      await blockCustomer(customerId)
      setWaitingOrders((prev) =>
        prev.map((order) =>
          Number(order.customer_id) === Number(customerId)
            ? { ...order, customer_blocked: true }
            : order
        )
      )
      setDialog(null)
      toast('Customer blocked')
      await refreshWaiting()
    } catch (err) {
      toast(err.message || 'Could not block customer')
      setDialog(null)
    } finally {
      setDialogBusy(false)
    }
  }

  const handleCopyTxn = async (orderId, transactionId) => {
    if (!transactionId) return
    try {
      await copyText(transactionId)
      setCopiedTxnId(orderId)
      if (copyTimer.current) window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => setCopiedTxnId(null), 1500)
    } catch {
      setCopiedTxnId(null)
    }
  }

  const handleAdvance = async (order, nextStatus) => {
    if (advancingId || !nextStatus) return
    setAdvancingId(order.id)
    try {
      await updateOrderStatus(order.id, nextStatus)
      commitOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                status: nextStatus,
                file_url:
                  nextStatus === 'ready' || nextStatus === 'cancelled'
                    ? null
                    : o.file_url,
              }
            : o
        )
      )
      refreshSummary()
      if (nextStatus === 'ready') toast('Customer notified: ready')
      else if (nextStatus === 'cancelled') toast('Order cancelled')
      else if (nextStatus === 'picked_up') toast('Marked picked up')
      else toast('Status updated')
    } catch (err) {
      toast(err.message || 'Could not update the order')
      if (err.status === 409) {
        try {
          const list = await listOrders({ shop_id: shopId })
          const safe = Array.isArray(list) ? list : []
          commitOrders(safe)
          setPayments(await loadPaymentMap(safe))
          refreshSummary()
        } catch {
        }
      }
    } finally {
      setAdvancingId(null)
    }
  }

  if (loadingShop) {
    return (
      <div className="wrap" aria-busy="true" aria-label="Loading shop board">
        <div className="head">
          <Skeleton width={130} height={28} radius={99} />
          <Skeleton width="46%" height={40} style={{ marginTop: 16 }} />
          <Skeleton width="36%" height={16} style={{ marginTop: 12 }} />
        </div>
        <div className="board board-3">
          {COLUMNS.map((col) => (
            <section className="col" key={col.status}>
              <Skeleton width="55%" height={24} style={{ marginBottom: 16 }} />
              <JobCardSkeleton />
              <JobCardSkeleton />
            </section>
          ))}
        </div>
      </div>
    )
  }

  if (!shop) {
    return (
      <div className="wrap">
        <div className="head">
          <Chip color="v">Shop owner view</Chip>
          <h1 className="head-title" style={{ marginTop: 12 }}>
            Owner board
          </h1>
          <p>Live queue for your print shop.</p>
        </div>
        <div style={{ padding: 'var(--s3) 0 var(--s6)' }}>
          <EmptyState
            icon="🏪"
            title="No shop linked to this account"
            text={shopError || 'Sign up as a shop owner to get a shop automatically.'}
            action={
              <Button variant="violet" onClick={() => loadShop()}>
                Refresh
              </Button>
            }
          />
        </div>
      </div>
    )
  }

  const setup = shop.setup || { complete: false, missing: [] }

  return (
    <div className="wrap">
      <div className="head">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <Chip color="v">Shop owner view</Chip>
            <h1 className="head-title" style={{ marginTop: 12 }}>
              {shop.name}
            </h1>
            <p>Live queue. New orders appear here the moment they are placed.</p>
          </div>
          <Chip color={shop.is_open ? 'm' : 'p'}>{shop.is_open ? 'Open' : 'Closed'}</Chip>
        </div>
      </div>

      {!setup.complete && (
        <SetupChecklist shop={shop} onShopChange={handleShopChange} onGoTab={setTab} />
      )}

      <div className="grid3" style={{ marginTop: 'var(--s3)', marginBottom: 'var(--s3)' }}>
        <div className="card summary-card">
          <span className="mut">Orders today</span>
          <div className="num">{summary.orders_today}</div>
        </div>
        <div className="card summary-card">
          <span className="mut">Confirmed payments</span>
          <div className="num">{summary.confirmed_payments}</div>
          <span
            className="mut"
            style={{ display: 'block', marginTop: 'var(--s1)', fontSize: '0.85rem' }}
          >
            Total confirmed amount <b>{rupee(summary.confirmed_amount)}</b>
          </span>
          <span
            className="mut"
            style={{ display: 'block', marginTop: 4, fontSize: '0.78rem' }}
          >
            Compare this total with your UPI statement tonight.
          </span>
        </div>
        <div className="card summary-card">
          <span className="mut">Unpaid orders</span>
          <div className="num">{summary.unpaid_orders}</div>
        </div>
      </div>

      <div className="otabs" role="tablist" aria-label="Owner board sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? 'on' : ''}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'queue' && (
        <>
          {waitingOrders.length > 0 && (
            <section aria-label="Waiting for payment confirmation" style={{ marginBottom: 'var(--s3)' }}>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 'var(--s2)' }}>
                Waiting for payment confirmation
                <Chip color="o">{waitingOrders.length}</Chip>
              </h3>
              {waitingOrders.map((order) => {
                const unpaidCount = Number(order.recent_unpaid_orders) || 0
                const warning = Boolean(order.has_unpaid_warning) || unpaidCount >= 2
                const blocked = Boolean(order.customer_blocked)
                return (
                  <div key={order.id} className="card" style={{ marginBottom: 'var(--s2)' }}>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                      <b>{order.customer_name || 'Customer'}</b>
                      <Chip color="p">Unpaid</Chip>
                    </div>
                    <p style={{ fontWeight: 700, marginTop: 6 }}>
                      {order.original_name || 'Document'}
                    </p>
                    <p className="mut">
                      {order.pages} pages · {order.is_color ? 'Colour' : 'B/W'} ·{' '}
                      {order.copies} {Number(order.copies) === 1 ? 'copy' : 'copies'} ·{' '}
                      {rupee(order.payment_amount ?? order.total_price)} · UPI:{' '}
                      {order.payment_method ? String(order.payment_method).toUpperCase() : '—'}
                    </p>
                    <p className="mut" style={{ fontSize: '0.85rem', marginTop: 6 }}>
                      {order.transaction_id ? (
                        <span className="txn-line">
                          <span>
                            UPI txn: <b>{order.transaction_id}</b>
                          </span>
                          <Button
                            variant="white"
                            size="small"
                            className="txn-copy"
                            aria-label="Copy transaction ID"
                            title={copiedTxnId === order.id ? 'Copied' : 'Copy transaction ID'}
                            onClick={() => handleCopyTxn(order.id, order.transaction_id)}
                          >
                            {copiedTxnId === order.id ? 'Copied' : 'Copy'}
                          </Button>
                        </span>
                      ) : (
                        'No transaction ID submitted'
                      )}
                    </p>
                    <p className="mut" style={{ fontSize: '0.85rem', marginTop: 4 }}>
                      Submitted {formatDateTime(order.submitted_time || order.created_at)}
                    </p>
                    {order.customer_phone && (
                      <p className="mut" style={{ fontSize: '0.85rem', marginTop: 4 }}>
                        Phone: {order.customer_phone}
                      </p>
                    )}
                    {unpaidCount >= 2 && (
                      <p className="mut" style={{ fontSize: '0.85rem', marginTop: 6 }}>
                        Has {unpaidCount} recent unpaid orders
                      </p>
                    )}
                    <div className="row" style={{ marginTop: 'var(--s2)' }}>
                      <Button
                        size="small"
                        variant="mint"
                        disabled={payingId === order.id}
                        onClick={() => openPaymentConfirm(order, null)}
                      >
                        {payingId === order.id ? 'Saving…' : 'Payment received'}
                      </Button>
                      {warning && !blocked && (
                        <Button
                          size="small"
                          variant="pink"
                          onClick={() =>
                            setDialog({
                              type: 'block',
                              customerId: order.customer_id,
                              order,
                              unpaidCount,
                            })
                          }
                        >
                          Block customer
                        </Button>
                      )}
                      {blocked && <Chip color="p">Blocked</Chip>}
                    </div>
                  </div>
                )
              })}
            </section>
          )}

          {error && !loadingBoard && (
            <div style={{ marginBottom: 'var(--s3)' }}>
              <EmptyState
                icon="📡"
                title="Could not load the queue"
                text={error}
                action={
                  <Button variant="violet" onClick={() => setReloadKey((k) => k + 1)}>
                    Try again
                  </Button>
                }
              />
            </div>
          )}

          <div className="board board-3">
            {COLUMNS.map((column) => {
              const jobs = orders.filter((o) => o.status === column.status)
              return (
                <section className="col" key={column.status} aria-label={column.label}>
                  <h3>
                    {column.label}
                    <Chip color={column.chip}>{jobs.length}</Chip>
                  </h3>

                  {loadingBoard && (
                    <>
                      <JobCardSkeleton />
                      <JobCardSkeleton />
                    </>
                  )}

                  {!loadingBoard &&
                    jobs.map((order) => {
                      const payment = payments[String(order.id)]
                      const paid = payment?.payment_status === 'paid'
                      const busyAdvance = advancingId === order.id
                      const busyPay = payingId === order.id
                      const blockedByPayment = !paid && column.next === 'printing'
                      const fileAvailable =
                        Boolean(order.file_url) &&
                        !['ready', 'picked_up', 'cancelled'].includes(order.status)
                      const previewing = fileBusy === `${order.id}:preview`
                      const downloading = fileBusy === `${order.id}:download`
                      const audit = audits[String(order.id)]
                      const confirmedTime = new Date(payment?.updated_at || '').getTime()
                      const undoRemainingMs = Number.isFinite(confirmedTime)
                        ? Math.max(0, confirmedTime + 120000 - clock)
                        : 0
                      const showUndo =
                        paid && order.status === 'received' && undoRemainingMs > 0
                      const busyUndo = undoingId === order.id

                      return (
                        <div
                          key={order.id}
                          ref={(el) => {
                            if (el) jobRefs.current[order.id] = el
                            else delete jobRefs.current[order.id]
                          }}
                          className={`card job ${newIds.has(order.id) ? 'job-enter' : ''}`.trim()}
                        >
                          <div
                            className="row"
                            style={{ justifyContent: 'space-between', alignItems: 'center' }}
                          >
                            <b style={{ fontSize: '1.6rem' }}>#{order.token_number}</b>
                            <Chip color={paid ? 'm' : 'p'}>{paid ? 'Paid' : 'Unpaid'}</Chip>
                          </div>

                          <p style={{ fontWeight: 700, marginTop: 6 }}>
                            {order.original_name || 'Document'}
                          </p>
                          <p className="mut">
                            {order.pages} pages · {order.is_color ? 'Colour' : 'B/W'} ·{' '}
                            {order.copies} {Number(order.copies) === 1 ? 'copy' : 'copies'} ·{' '}
                            {order.paper_size}
                            {order.is_double_sided ? ' · Double side' : ''} ·{' '}
                            {rupee(order.total_price)}
                          </p>

                          {payment?.transaction_id && (
                            <p className="mut txn-line" style={{ fontSize: '0.85rem', marginTop: 6 }}>
                              <span>
                                UPI txn: <b>{payment.transaction_id}</b>
                              </span>
                              <Button
                                variant="white"
                                size="small"
                                className="txn-copy"
                                aria-label="Copy transaction ID"
                                title={copiedTxnId === order.id ? 'Copied' : 'Copy transaction ID'}
                                onClick={() => handleCopyTxn(order.id, payment.transaction_id)}
                              >
                                {copiedTxnId === order.id ? (
                                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M20 6 9 17l-5-5" />
                                  </svg>
                                ) : (
                                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <rect x="8" y="8" width="12" height="12" rx="2" />
                                    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
                                  </svg>
                                )}
                              </Button>
                            </p>
                          )}

                          {audit && (
                            <p
                              className="mut"
                              style={{ fontSize: '0.82rem', marginTop: 6 }}
                            >
                              {audit.action === 'undone'
                                ? 'Payment confirmation undone'
                                : 'Payment confirmed'}
                              {audit.user_name ? ` by ${audit.user_name}` : ''}
                              {audit.created_at ? ` · ${formatDateTime(audit.created_at)}` : ''}
                            </p>
                          )}

                          {blockedByPayment && (
                            <p
                              className="mut"
                              style={{
                                fontSize: '0.85rem',
                                marginTop: 'var(--s2)',
                                padding: '8px 10px',
                                border: '2px dashed var(--line)',
                                borderRadius: 10,
                              }}
                            >
                              Payment pending. Mark payment received before printing starts.
                            </p>
                          )}

                          <div className="row" style={{ marginTop: 'var(--s2)' }}>
                            {fileAvailable ? (
                              <>
                                <Button
                                  size="small"
                                  variant="white"
                                  disabled={Boolean(fileBusy)}
                                  onClick={() => handleFile(order, 'preview')}
                                >
                                  {previewing ? 'Opening…' : 'Preview file'}
                                </Button>
                                <Button
                                  size="small"
                                  variant="white"
                                  disabled={Boolean(fileBusy)}
                                  onClick={() => handleFile(order, 'download')}
                                >
                                  {downloading ? 'Downloading…' : 'Download file'}
                                </Button>
                              </>
                            ) : (
                              <span className="mut" style={{ fontSize: '0.85rem' }}>
                                File deleted
                              </span>
                            )}
                          </div>

                          <div className="row" style={{ marginTop: 'var(--s2)' }}>
                            {!paid && column.next && (
                              <Button
                                size="small"
                                variant="mint"
                                onClick={() => openPaymentConfirm(order, payment)}
                                disabled={busyPay}
                              >
                                {busyPay ? 'Saving…' : 'Payment received'}
                              </Button>
                            )}
                            {showUndo && (
                              <Button
                                size="small"
                                variant="white"
                                onClick={() => handleUndo(order)}
                                disabled={busyUndo || busyAdvance}
                              >
                                {busyUndo
                                  ? 'Undoing…'
                                  : `Undo payment (${formatUndoTime(undoRemainingMs)})`}
                              </Button>
                            )}
                            {column.next && (
                              <Button
                                size="small"
                                variant="violet"
                                onClick={() => handleAdvance(order, column.next)}
                                disabled={busyAdvance || blockedByPayment}
                              >
                                {busyAdvance ? 'Updating…' : column.action}
                              </Button>
                            )}
                            {column.cancellable && (
                              <Button
                                size="small"
                                variant="pink"
                                onClick={() => handleAdvance(order, 'cancelled')}
                                disabled={busyAdvance}
                              >
                                {busyAdvance ? 'Updating…' : 'Cancel order'}
                              </Button>
                            )}
                          </div>
                        </div>
                      )
                    })}

                  {!loadingBoard && jobs.length === 0 && (
                    <p className="mut">Nothing here. New orders will show up on their own.</p>
                  )}
                </section>
              )
            })}
          </div>
        </>
      )}

      {tab === 'orders' && <OwnerOrders shopId={shop.id} />}

      {tab === 'settings' && (
        <ShopSettings shop={shop} onShopChange={handleShopChange} onRefresh={refreshShop} />
      )}

      {tab === 'payment' && (
        <PaymentSetupPanel shop={shop} onShopChange={handleShopChange} />
      )}

      <ConfirmDialog
        open={Boolean(dialog)}
        title={
          dialog?.type === 'payment'
            ? `Did you receive ${rupee(dialog.amount)} in your UPI app?`
            : 'Block this customer?'
        }
        confirmLabel={dialog?.type === 'payment' ? 'Yes, received' : 'Yes, block'}
        cancelLabel="Cancel"
        busy={dialogBusy}
        onConfirm={dialog?.type === 'payment' ? handleConfirmPayment : handleBlockCustomer}
        onCancel={() => {
          if (!dialogBusy) setDialog(null)
        }}
      >
        {dialog?.type === 'payment' ? (
          <>
            <p style={{ wordBreak: 'break-all' }}>
              Transaction ID: <b>{dialog.transactionId || '—'}</b>
            </p>
            {dialog.order?.original_name && (
              <p style={{ marginTop: 'var(--s1)', fontWeight: 700 }}>
                {dialog.order.original_name}
              </p>
            )}
            <p className="mut" style={{ marginTop: 'var(--s1)', fontSize: '0.9rem' }}>
              Confirm only after you can see this payment in your UPI app.
            </p>
          </>
        ) : (
          <>
            <p>
              This customer will not be able to place new orders at{' '}
              <b>{shop?.name || 'your shop'}</b>.
            </p>
            {Number(dialog?.unpaidCount) >= 2 && (
              <p className="mut" style={{ marginTop: 'var(--s1)', fontSize: '0.9rem' }}>
                This customer had {dialog.unpaidCount} unpaid orders recently.
              </p>
            )}
            <p className="mut" style={{ marginTop: 'var(--s1)', fontSize: '0.9rem' }}>
              You can unblock them later from Shop settings.
            </p>
          </>
        )}
      </ConfirmDialog>
    </div>
  )
}
